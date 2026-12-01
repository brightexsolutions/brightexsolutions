import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import {
  CaptionSchema,
  HashtagsSchema,
  NotesSchema,
  PlatformsSchema,
  POST_COLUMNS,
  getMarketingMember,
  normaliseHashtags,
  syncCalendarEvent,
} from "./shared";

const CreateSchema = z.object({
  caption: CaptionSchema,
  platforms: PlatformsSchema,
  hashtags: HashtagsSchema.optional().default([]),
  scheduled_at: z.string().datetime().nullable().optional(),
  notes: NotesSchema.optional(),
  // A marketer can save a draft or send it straight to the owner. Approving
  // and everything after it is never settable here.
  status: z.enum(["draft", "pending_approval"]).optional().default("draft"),
});

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, "team");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });

  const member = await getMarketingMember(supabase, user.id);
  if (!member) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // A marketer sees every post of their own, plus other people's posts once
  // they have left draft. Other people's drafts, archived posts and deleted
  // posts stay out.
  const { data, error } = await supabase
    .from("social_posts")
    .select(POST_COLUMNS)
    .is("deleted_at", null)
    .neq("status", "archived")
    .or(`created_by.eq.${member.id},status.in.(pending_approval,approved,posted)`)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: "Failed to load posts." }, { status: 500 });
  return NextResponse.json({ data, member });
}

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, "team");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });

  const member = await getMarketingMember(supabase, user.id);
  if (!member) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const result = CreateSchema.safeParse(body);
  if (!result.success) {
    return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("social_posts")
    .insert({
      caption: result.data.caption,
      platforms: result.data.platforms,
      hashtags: normaliseHashtags(result.data.hashtags),
      scheduled_at: result.data.scheduled_at ?? null,
      notes: result.data.notes || null,
      status: result.data.status,
      created_by: member.id,
    })
    .select(POST_COLUMNS)
    .single();

  if (error || !data) return NextResponse.json({ error: "Failed to create post." }, { status: 500 });

  if (data.scheduled_at) await syncCalendarEvent(supabase, data);

  return NextResponse.json({ data }, { status: 201 });
}
