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
  removeCalendarEvent,
  syncCalendarEvent,
} from "../shared";

const UpdateSchema = z.object({
  caption: CaptionSchema.optional(),
  platforms: PlatformsSchema.optional(),
  hashtags: HashtagsSchema.optional(),
  scheduled_at: z.string().datetime().nullable().optional(),
  notes: NotesSchema.optional(),
  status: z.enum(["draft", "pending_approval", "approved", "posted"]).optional(),
});

/**
 * Status moves a marketer may make. Approval itself belongs to the owner, so
 * nothing here leads from draft or pending_approval to approved or posted.
 *   draft -> pending_approval   submit (author only)
 *   pending_approval -> draft   withdraw (author only)
 *   approved -> posted          mark as posted (any marketer)
 *   posted -> approved          undo a mistaken "posted" (any marketer)
 */
const TRANSITIONS: Record<string, { to: string; authorOnly: boolean }[]> = {
  draft: [{ to: "pending_approval", authorOnly: true }],
  pending_approval: [{ to: "draft", authorOnly: true }],
  approved: [{ to: "posted", authorOnly: false }],
  posted: [{ to: "approved", authorOnly: false }],
};

async function authorise(request: NextRequest) {
  const limited = await rateLimit(request, "team");
  if (limited) return { response: limited } as const;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return { response: NextResponse.json({ error: "Unauthorised" }, { status: 401 }) } as const;

  const member = await getMarketingMember(supabase, user.id);
  if (!member) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) } as const;

  return { supabase, member } as const;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authorise(request);
  if ("response" in auth) return auth.response;
  const { supabase, member } = auth;

  const { id } = await params;

  const { data: post } = await supabase
    .from("social_posts")
    .select("id, created_by, status")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const result = UpdateSchema.safeParse(body);
  if (!result.success) {
    return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });
  }

  const input = result.data;
  const isAuthor = post.created_by === member.id;
  const current = (post.status as string | null) ?? "draft";
  const update: Record<string, unknown> = {};

  // Caption, platforms and hashtags: the author, while it is still a draft.
  // Once it is with the owner or approved, the wording is what was reviewed.
  const editsContent =
    input.caption !== undefined || input.platforms !== undefined || input.hashtags !== undefined;
  if (editsContent) {
    if (!isAuthor) return NextResponse.json({ error: "You can only edit your own posts." }, { status: 403 });
    if (current !== "draft") {
      return NextResponse.json(
        { error: "Only drafts can be edited. Withdraw the post to change it." },
        { status: 409 }
      );
    }
    if (input.caption !== undefined) update.caption = input.caption;
    if (input.platforms !== undefined) update.platforms = input.platforms;
    if (input.hashtags !== undefined) update.hashtags = normaliseHashtags(input.hashtags);
  }

  // The date: the author, on a draft or an approved post.
  if (input.scheduled_at !== undefined) {
    if (!isAuthor) return NextResponse.json({ error: "You can only reschedule your own posts." }, { status: 403 });
    if (current !== "draft" && current !== "approved") {
      return NextResponse.json({ error: "This post cannot be rescheduled right now." }, { status: 409 });
    }
    update.scheduled_at = input.scheduled_at;
  }

  if (input.notes !== undefined) {
    if (!isAuthor) return NextResponse.json({ error: "You can only edit your own posts." }, { status: 403 });
    update.notes = input.notes || null;
  }

  if (input.status !== undefined && input.status !== current) {
    const move = (TRANSITIONS[current] ?? []).find((t) => t.to === input.status);
    if (!move) {
      return NextResponse.json({ error: "That status change is not allowed." }, { status: 409 });
    }
    if (move.authorOnly && !isAuthor) {
      return NextResponse.json({ error: "You can only submit or withdraw your own posts." }, { status: 403 });
    }
    update.status = input.status;
    if (input.status === "posted") update.posted_at = new Date().toISOString();
    if (current === "posted") update.posted_at = null;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("social_posts")
    .update(update)
    .eq("id", id)
    .select(POST_COLUMNS)
    .single();

  if (error || !data) return NextResponse.json({ error: "Failed to update post." }, { status: 500 });

  if ("scheduled_at" in update || "caption" in update || "platforms" in update) {
    await syncCalendarEvent(supabase, data);
  }

  return NextResponse.json({ data });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authorise(request);
  if ("response" in auth) return auth.response;
  const { supabase, member } = auth;

  const { id } = await params;

  const { data: post } = await supabase
    .from("social_posts")
    .select("id, created_by, status")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
  if (post.created_by !== member.id || ((post.status as string | null) ?? "draft") !== "draft") {
    return NextResponse.json({ error: "You can only delete your own drafts." }, { status: 403 });
  }

  // Soft delete, the same as the owner's API: the row stays recoverable.
  const { error } = await supabase
    .from("social_posts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);

  if (error) return NextResponse.json({ error: "Failed to delete post." }, { status: 500 });

  await removeCalendarEvent(supabase, id);

  return NextResponse.json({ ok: true });
}
