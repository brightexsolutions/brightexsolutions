import { z } from "zod";
import type { createAdminClient } from "@/lib/supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;

export const PLATFORMS = ["instagram", "facebook", "tiktok", "linkedin", "whatsapp"] as const;

export const POST_COLUMNS =
  "id, caption, platforms, hashtags, scheduled_at, status, media_urls, notes, created_at, posted_at, created_by";

// Same limits as the owner's API (/api/admin/social) so a post saved on one
// side always validates on the other.
export const CaptionSchema = z.string().min(1).max(2200).trim();
export const PlatformsSchema = z.array(z.enum(PLATFORMS)).min(1);
export const HashtagsSchema = z.array(z.string().max(100)).max(60);
export const NotesSchema = z.string().max(500).trim();

/** Stored the way the owner's page stores them: "#tag", no blanks, no repeats. */
export function normaliseHashtags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#+/, "").replace(/\s+/g, "");
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`#${tag}`);
  }
  return out;
}

export async function getMarketingMember(supabase: AdminClient, userId: string) {
  const { data } = await supabase
    .from("team_members")
    .select("id, name, role")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data || data.role !== "marketing") return null;
  return data as { id: string; name: string; role: string };
}

/**
 * Keeps the post's calendar event in step with its schedule, exactly as the
 * owner's API does. The Post Schedule page and the owner's calendar both read
 * calendar_events, so without this a marketer's own posts never show there.
 */
export async function syncCalendarEvent(
  supabase: AdminClient,
  post: { id: string; caption: string | null; platforms: string[] | null; scheduled_at: string | null },
) {
  const { data: existing } = await supabase
    .from("calendar_events")
    .select("id")
    .eq("entity_type", "social_post")
    .eq("entity_id", post.id)
    .eq("type", "social_post")
    .maybeSingle();

  if (!post.scheduled_at) {
    if (existing) await supabase.from("calendar_events").delete().eq("id", existing.id);
    return;
  }

  const caption = post.caption ?? "";
  const title = `Post: ${(post.platforms ?? []).join(", ")}: ${caption.slice(0, 60)}${caption.length > 60 ? "…" : ""}`;
  const start_at = new Date(post.scheduled_at).toISOString();

  if (existing) {
    await supabase.from("calendar_events").update({ start_at, title }).eq("id", existing.id);
  } else {
    await supabase.from("calendar_events").insert({
      title,
      type: "social_post",
      start_at,
      all_day: false,
      entity_type: "social_post",
      entity_id: post.id,
    });
  }
}

export async function removeCalendarEvent(supabase: AdminClient, postId: string) {
  await supabase
    .from("calendar_events")
    .delete()
    .eq("entity_type", "social_post")
    .eq("entity_id", postId);
}
