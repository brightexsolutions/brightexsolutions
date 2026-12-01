import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidUnlessRole } from "@/lib/role-guard";

const PostSchema = z.object({
  platforms: z.array(z.enum(["instagram", "facebook", "tiktok", "linkedin", "whatsapp"])).min(1),
  caption: z.string().min(1).max(2200).trim(),
  media_urls: z.array(z.string().url()).default([]),
  hashtags: z.array(z.string().max(100)).default([]),
  scheduled_at: z.string().datetime().optional(),
  status: z.enum(["draft", "pending_approval", "approved", "posted", "archived"]).default("draft"),
  notes: z.string().max(500).trim().optional(),
});

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidUnlessRole(user); if (blocked) return blocked;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");

  let query = supabase
    .from("social_posts")
    .select("*")
    .is("deleted_at", null)
    .order("scheduled_at", { ascending: false, nullsFirst: false });

  if (status && status !== "all") query = query.eq("status", status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidUnlessRole(user); if (blocked) return blocked;

  const body = await request.json().catch(() => ({}));
  const result = PostSchema.safeParse(body);
  if (!result.success) return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });

  // social_posts.created_by references team_members(id), not auth.users(id)
  // directly: resolve it, but the primary admin/owner has no team_members
  // row, so fall back to null rather than violating the foreign key.
  const { data: member } = await supabase
    .from("team_members")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data, error } = await supabase
    .from("social_posts")
    .insert({ ...result.data, created_by: member?.id ?? null })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Auto-create calendar event for scheduled date
  if (result.data.scheduled_at) {
    const platformList = result.data.platforms.join(", ");
    await supabase.from("calendar_events").insert({
      title: `Post: ${platformList}: ${(result.data.caption ?? "").slice(0, 60)}${(result.data.caption?.length ?? 0) > 60 ? "…" : ""}`,
      type: "social_post",
      start_at: new Date(result.data.scheduled_at).toISOString(),
      all_day: false,
      entity_type: "social_post",
      entity_id: data.id as string,
    });
  }

  return NextResponse.json({ data }, { status: 201 });
}
