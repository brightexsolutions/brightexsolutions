import { Camera, Globe, MessageCircle, Users, Video, type LucideIcon } from "lucide-react";

export type Post = {
  id: string;
  caption: string;
  platforms: string[] | null;
  hashtags: string[] | null;
  scheduled_at: string | null;
  status: string;
  media_urls: string[] | null;
  notes: string | null;
  created_at: string;
  posted_at: string | null;
  created_by: string | null;
};

export type Member = { id: string; name: string; role: string };

export type StatusKey = "draft" | "pending_approval" | "approved" | "posted";

export const STATUS: Record<StatusKey, { label: string; dot: string; badge: string; hint: string }> = {
  draft: {
    label: "Draft",
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    hint: "Only you can see this. Submit it when it is ready for review.",
  },
  pending_approval: {
    label: "In review",
    dot: "bg-amber-500",
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
    hint: "Waiting for approval. Withdraw it if you need to change something.",
  },
  approved: {
    label: "Ready to post",
    dot: "bg-emerald-500",
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
    hint: "Approved. Copy the caption, publish it on each platform, then mark it as posted.",
  },
  posted: {
    label: "Posted",
    dot: "bg-purple-500",
    badge: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
    hint: "Published.",
  },
};

export function statusOf(post: Post): StatusKey {
  return post.status in STATUS ? (post.status as StatusKey) : "draft";
}

export type PlatformKey = "instagram" | "facebook" | "linkedin" | "tiktok" | "whatsapp";

/**
 * limit: the most text a post can carry. The app saves at most 2,200
 * characters of caption, so longer platform limits are capped to that.
 * fold: roughly where the platform cuts the caption behind "more". These move
 * around between app versions, so the preview calls itself approximate.
 */
export const PLATFORM: Record<
  PlatformKey,
  { label: string; icon: LucideIcon; limit: number; fold: number; maxTags?: number; visual: boolean }
> = {
  instagram: { label: "Instagram", icon: Camera, limit: 2200, fold: 125, maxTags: 30, visual: true },
  facebook: { label: "Facebook", icon: Globe, limit: 2200, fold: 480, visual: false },
  linkedin: { label: "LinkedIn", icon: Users, limit: 2200, fold: 210, visual: false },
  tiktok: { label: "TikTok", icon: Video, limit: 2200, fold: 100, visual: true },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, limit: 700, fold: 700, visual: false },
};

export const PLATFORM_KEYS = Object.keys(PLATFORM) as PlatformKey[];

export function platformsOf(post: Pick<Post, "platforms">): PlatformKey[] {
  return (post.platforms ?? []).filter((p): p is PlatformKey => p in PLATFORM);
}

/** Tags without the leading #, whichever way they were stored. */
export function tagsOf(post: Pick<Post, "hashtags">): string[] {
  return (post.hashtags ?? []).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean);
}

/** The text exactly as it would be pasted into a platform. */
export function fullText(caption: string, tags: string[]): string {
  const tagLine = tags.map((t) => `#${t}`).join(" ");
  return [caption.trim(), tagLine].filter(Boolean).join("\n\n");
}

/** ISO timestamp to the value a datetime-local input expects, in local time. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Same rule of thumb as the owner's page: the next Tuesday, Thursday or
 * Saturday at 9am or 6pm, whichever comes first. A starting point only.
 */
export function suggestNextPostTime(): string {
  const now = new Date();
  for (let i = 0; i < 14; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (![2, 4, 6].includes(day.getDay())) continue;
    for (const hour of [9, 18]) {
      day.setHours(hour, 0, 0, 0);
      if (day.getTime() > now.getTime()) return toLocalInput(day.toISOString());
    }
  }
  return "";
}

export function formatWhen(iso: string, withYear = false): string {
  return new Date(iso).toLocaleString("en-KE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}
