"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, List, Loader2, Plus, Search, Send } from "lucide-react";
import { FirstSteps } from "@/components/team/first-steps";
import { ScheduleCalendar, type ScheduleItem } from "@/components/team/schedule-calendar";
import { StatusFilter, type StatusFilterOption } from "@/components/team/status-filter";
import { cn } from "@/lib/utils";
import {
  PLATFORM,
  PLATFORM_KEYS,
  STATUS,
  formatWhen,
  platformsOf,
  statusOf,
  tagsOf,
  toLocalInput,
  type Member,
  type PlatformKey,
  type Post,
  type StatusKey,
} from "./lib";
import { EMPTY_SEED, PostComposer, type ComposerSeed } from "./post-composer";
import { PostDetail } from "./post-detail";

type Filter = "all" | StatusKey;
type LoadState = "loading" | "ready" | "forbidden" | "error";

const STATUS_ORDER: StatusKey[] = ["draft", "pending_approval", "approved", "posted"];

const EMPTY_FILTER: Record<Filter, string> = {
  all: "No posts match.",
  draft: "No drafts. Everything you have written is already with the reviewer or out.",
  pending_approval: "Nothing is waiting for approval.",
  approved: "Nothing is approved and waiting to go out.",
  posted: "Nothing has been posted yet.",
};

async function fetchPosts(): Promise<{ state: LoadState; posts: Post[]; member: Member | null }> {
  try {
    const res = await fetch("/api/team/social");
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) return { state: "forbidden", posts: [], member: null };
    if (!res.ok) return { state: "error", posts: [], member: null };
    return { state: "ready", posts: json.data ?? [], member: json.member ?? null };
  } catch {
    return { state: "error", posts: [], member: null };
  }
}

export default function MarketingPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [member, setMember] = useState<Member | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [now] = useState(() => Date.now());

  const [filter, setFilter] = useState<Filter>("all");
  const [platform, setPlatform] = useState<PlatformKey | "all">("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "calendar">("list");

  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [composer, setComposer] = useState<{ key: number; open: boolean; seed: ComposerSeed }>({
    key: 0,
    open: false,
    seed: EMPTY_SEED,
  });

  const load = useCallback(async () => {
    const result = await fetchPosts();
    setPosts(result.posts);
    setMember(result.member);
    setLoadState(result.state);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchPosts().then((result) => {
      if (cancelled) return;
      setPosts(result.posts);
      setMember(result.member);
      setLoadState(result.state);
    });
    return () => { cancelled = true; };
  }, []);

  const isOwn = useCallback((post: Post) => !!member && post.created_by === member.id, [member]);

  // Platform and search narrow everything, including the counts on the pills,
  // so the numbers always describe what the list below can show.
  const narrowed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (platform !== "all" && !platformsOf(post).includes(platform)) return false;
      if (!q) return true;
      return (
        post.caption.toLowerCase().includes(q) ||
        tagsOf(post).some((t) => t.toLowerCase().includes(q.replace(/^#/, "")))
      );
    });
  }, [posts, platform, query]);

  const options: StatusFilterOption<Filter>[] = [
    { value: "all", label: "All", count: narrowed.length },
    ...STATUS_ORDER.map((key) => ({
      value: key as Filter,
      label: key === "draft" ? "Drafts" : STATUS[key].label,
      count: narrowed.filter((p) => statusOf(p) === key).length,
      dot: STATUS[key].dot,
    })),
  ];

  const visible = filter === "all" ? narrowed : narrowed.filter((p) => statusOf(p) === filter);
  const detailPost = posts.find((p) => p.id === detailId) ?? null;

  const isOverdue = (post: Post) =>
    statusOf(post) === "approved" && !!post.scheduled_at && new Date(post.scheduled_at).getTime() < now;

  const calendarItems: ScheduleItem[] = visible
    .filter((p) => p.scheduled_at || p.posted_at)
    .map((p) => ({
      id: p.id,
      at: new Date((p.scheduled_at ?? p.posted_at) as string),
      title: p.caption,
      meta: platformsOf(p).map((k) => PLATFORM[k].label).join(", "),
      dot: STATUS[statusOf(p)].dot,
      tag: STATUS[statusOf(p)].label,
    }));
  const undated = visible.filter((p) => !p.scheduled_at && !p.posted_at).length;

  function openComposer(seed: ComposerSeed) {
    setDetailId(null);
    setComposer((c) => ({ key: c.key + 1, open: true, seed }));
  }

  function seedFrom(post: Post, asCopy: boolean): ComposerSeed {
    return {
      id: asCopy ? undefined : post.id,
      caption: post.caption,
      platforms: platformsOf(post),
      tags: tagsOf(post),
      // A copy starts undated: reusing the old slot is rarely what you want.
      scheduledLocal: asCopy ? "" : toLocalInput(post.scheduled_at),
      notes: asCopy ? "" : post.notes ?? "",
    };
  }

  function handleSaved(saved: Post, wasEdit: boolean) {
    setPosts((prev) => (wasEdit ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev]));
    // Make sure the post just saved is on screen, whatever filter was active.
    if (filter !== "all" && filter !== statusOf(saved)) setFilter(statusOf(saved));
  }

  async function changeStatus(post: Post, status: StatusKey) {
    setBusyId(post.id);
    setActionError("");
    try {
      const res = await fetch(`/api/team/social/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) {
        setActionError(json.error ?? "That did not work. Try again.");
        return;
      }
      setPosts((prev) => prev.map((p) => (p.id === post.id ? (json.data as Post) : p)));
    } catch {
      setActionError("Network error. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function deletePost(post: Post) {
    setBusyId(post.id);
    setActionError("");
    try {
      const res = await fetch(`/api/team/social/${post.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setActionError(json.error ?? "Could not delete the draft.");
        return;
      }
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setDetailId(null);
    } catch {
      setActionError("Network error. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  const newPostButton = (label: string) => (
    <button
      type="button"
      onClick={() => openComposer(EMPTY_SEED)}
      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-sm bg-brand-gold text-brand-navy font-semibold text-sm hover:bg-brand-gold-hover transition-colors whitespace-nowrap"
    >
      <Plus size={15} /> {label}
    </button>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-foreground">Content</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Write posts, send them for approval, and keep track of what goes out when.
          </p>
        </div>
        {loadState === "ready" && posts.length > 0 && <div className="shrink-0">{newPostButton("New post")}</div>}
      </div>

      {loadState === "loading" && (
        <div className="rounded-sm border border-border bg-card py-14 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={15} className="animate-spin" /> Loading your posts
        </div>
      )}

      {loadState === "forbidden" && (
        <div className="rounded-sm border border-border bg-card p-6">
          <p className="text-sm font-semibold text-foreground">This account is not set up for marketing.</p>
          <p className="text-sm text-muted-foreground mt-1">
            Sign in with your marketing account, or ask the admin to give this one the marketing role.
          </p>
        </div>
      )}

      {loadState === "error" && (
        <div className="rounded-sm border border-border bg-card p-6">
          <p className="text-sm font-semibold text-foreground">Could not load your posts.</p>
          <button
            type="button"
            onClick={() => { setLoadState("loading"); void load(); }}
            className="mt-3 px-3 py-1.5 rounded-sm border border-border text-sm font-medium hover:bg-muted transition-colors"
          >
            Try again
          </button>
        </div>
      )}

      {loadState === "ready" && posts.length === 0 && (
        <FirstSteps
          title={member?.name ? `Welcome, ${member.name.split(" ")[0]}` : "Welcome"}
          intro="This is where Brightex social posts are written, approved and tracked. Nothing is published from here: you post on each platform yourself once a post is approved."
          steps={[
            { title: "Write a post", body: "Pick the platforms, write the caption and hashtags, and give it a date if you have one." },
            { title: "Submit it for review", body: "It moves to In review until it is approved. You can withdraw it to make changes." },
            { title: "Post it and tick it off", body: "Once it is Ready to post, copy the caption, publish it, then mark it as posted." },
          ]}
          action={newPostButton("Write your first post")}
        />
      )}

      {loadState === "ready" && posts.length > 0 && (
        <>
          <StatusFilter options={options} value={filter} onChange={setFilter} label="Filter posts by status" />

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-40">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search captions and hashtags"
                aria-label="Search captions and hashtags"
                className="w-full h-9 rounded-sm border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-brand-gold/60"
              />
            </div>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as PlatformKey | "all")}
              aria-label="Filter by platform"
              className="h-9 rounded-sm border border-border bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-brand-gold/60"
            >
              <option value="all">All platforms</option>
              {PLATFORM_KEYS.map((p) => (
                <option key={p} value={p}>{PLATFORM[p].label}</option>
              ))}
            </select>
            <div className="inline-flex rounded-sm border border-border p-0.5 bg-card" role="group" aria-label="View">
              {([
                { key: "list", label: "List", icon: List },
                { key: "calendar", label: "Calendar", icon: CalendarDays },
              ] as const).map((v) => (
                <button
                  key={v.key}
                  type="button"
                  aria-pressed={view === v.key}
                  onClick={() => setView(v.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-xs font-medium transition-colors",
                    view === v.key ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <v.icon size={13} /> {v.label}
                </button>
              ))}
            </div>
          </div>

          {actionError && !detailPost && (
            <p role="alert" className="text-sm text-red-500">{actionError}</p>
          )}

          {view === "calendar" ? (
            <div className="space-y-2">
              <ScheduleCalendar
                items={calendarItems}
                onSelect={(id) => { setActionError(""); setDetailId(id); }}
                onCreateOn={(day) => {
                  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0);
                  openComposer({ ...EMPTY_SEED, scheduledLocal: toLocalInput(at.toISOString()) });
                }}
                createLabel="Add post"
              />
              {undated > 0 && (
                <p className="text-xs text-muted-foreground">
                  {undated} {undated === 1 ? "post has" : "posts have"} no date and {undated === 1 ? "is" : "are"} not
                  on the calendar.{" "}
                  <button type="button" onClick={() => setView("list")} className="font-medium text-foreground underline underline-offset-2">
                    See the list
                  </button>
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-sm border border-border bg-card overflow-hidden">
              {visible.length === 0 ? (
                <div className="py-12 px-6 text-center">
                  <p className="text-sm text-muted-foreground">
                    {query || platform !== "all" ? "No posts match your search and filters." : EMPTY_FILTER[filter]}
                  </p>
                  {(query || platform !== "all" || filter !== "all") && (
                    <button
                      type="button"
                      onClick={() => { setQuery(""); setPlatform("all"); setFilter("all"); }}
                      className="mt-3 text-sm font-medium text-foreground underline underline-offset-2"
                    >
                      Show all posts
                    </button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {visible.map((post) => {
                    const status = statusOf(post);
                    const own = isOwn(post);
                    const busy = busyId === post.id;
                    const overdue = isOverdue(post);
                    return (
                      <li key={post.id} className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-muted/30 transition-colors">
                        <button
                          type="button"
                          onClick={() => { setActionError(""); setDetailId(post.id); }}
                          className="flex-1 min-w-0 text-left"
                        >
                          <span className="flex items-center gap-2 flex-wrap">
                            <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold", STATUS[status].badge)}>
                              {STATUS[status].label}
                            </span>
                            {overdue && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                                Overdue
                              </span>
                            )}
                            <span className="flex items-center gap-1 text-muted-foreground">
                              {platformsOf(post).map((p) => {
                                const Icon = PLATFORM[p].icon;
                                return <Icon key={p} size={13} aria-label={PLATFORM[p].label} />;
                              })}
                            </span>
                          </span>
                          <span className="mt-1.5 text-sm text-foreground line-clamp-2 sm:line-clamp-1">{post.caption}</span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            {status === "posted" && post.posted_at
                              ? `Posted ${formatWhen(post.posted_at)}`
                              : post.scheduled_at
                                ? `Goes out ${formatWhen(post.scheduled_at)}`
                                : "No date set"}
                            {!own && " · by a teammate"}
                          </span>
                        </button>

                        {own && status === "draft" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void changeStatus(post, "pending_approval")}
                            aria-label="Submit for review"
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-border text-xs font-medium text-foreground hover:border-brand-gold/50 hover:bg-brand-gold/5 transition-colors disabled:opacity-50"
                          >
                            {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            <span className="hidden sm:inline">Submit</span>
                          </button>
                        )}
                        {status === "approved" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void changeStatus(post, "posted")}
                            aria-label="Mark as posted"
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-border text-xs font-medium text-foreground hover:border-emerald-500/50 hover:bg-emerald-500/5 transition-colors disabled:opacity-50"
                          >
                            {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                            <span className="hidden sm:inline">Mark posted</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </>
      )}

      <PostDetail
        key={detailId ?? "none"}
        post={detailPost}
        isOwn={detailPost ? isOwn(detailPost) : false}
        busy={!!detailPost && busyId === detailPost.id}
        error={actionError}
        onClose={() => { setDetailId(null); setActionError(""); }}
        onEdit={(post) => openComposer(seedFrom(post, false))}
        onDuplicate={(post) => openComposer(seedFrom(post, true))}
        onDelete={(post) => void deletePost(post)}
        onStatus={(post, status) => void changeStatus(post, status)}
      />

      <PostComposer
        key={composer.key}
        open={composer.open}
        onOpenChange={(open) => setComposer((c) => ({ ...c, open }))}
        seed={composer.seed}
        onSaved={handleSaved}
      />
    </div>
  );
}
