import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidUnlessRole } from "@/lib/role-guard";

const FaqSchema = z.object({
  question: z.string().min(1).max(300).trim(),
  answer: z.string().min(1).max(2000).trim(),
  keywords: z.array(z.string().max(80).trim()).default([]),
  category: z.enum(["services", "products", "pricing", "process", "general"]).default("general"),
  order_index: z.number().int().min(0).default(0),
  active: z.boolean().default(true),
});

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidUnlessRole(user); if (blocked) return blocked;

  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");

  let query = supabase.from("chat_faqs").select("*").is("deleted_at", null).order("order_index").order("created_at");
  if (category && category !== "all") query = query.eq("category", category);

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
  const result = FaqSchema.safeParse(body);
  if (!result.success) return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });

  const { data, error } = await supabase.from("chat_faqs").insert(result.data).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ data }, { status: 201 });
}
