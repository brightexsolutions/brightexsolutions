"use client";

import { useState } from "react";
import { Clock, Loader2, Send, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  PLATFORM,
  PLATFORM_KEYS,
  fromLocalInput,
  fullText,
  suggestNextPostTime,
  type PlatformKey,
  type Post,
} from "./lib";
import { PostPreview } from "./post-preview";

const CAPTION_MAX = 2200;
const NOTES_MAX = 500;

export type ComposerSeed = {
  /** Set when editing an existing draft; absent for a new post or a copy. */
  id?: string;
  caption: string;
  platforms: PlatformKey[];
  tags: string[];
  /** datetime-local value, local time. */
  scheduledLocal: string;
  notes: string;
};

export const EMPTY_SEED: ComposerSeed = {
  caption: "",
  platforms: [],
  tags: [],
  scheduledLocal: "",
  notes: "",
};

function splitTags(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").trim())
    .filter(Boolean);
}

/**
 * Write or edit a post, with a live preview beside the form. The parent
 * remounts it with a new `key` each time it opens, so the fields always start
 * from `seed`.
 */
export function PostComposer({
  open,
  onOpenChange,
  seed,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seed: ComposerSeed;
  onSaved: (post: Post, wasEdit: boolean) => void;
}) {
  const [caption, setCaption] = useState(seed.caption);
  const [platforms, setPlatforms] = useState<PlatformKey[]>(seed.platforms);
  const [tags, setTags] = useState<string[]>(seed.tags);
  const [tagInput, setTagInput] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState(seed.scheduledLocal);
  const [notes, setNotes] = useState(seed.notes);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [error, setError] = useState("");

  const isEdit = Boolean(seed.id);
  const allTags = [...tags, ...splitTags(tagInput).filter((t) => !tags.includes(t))];
  const length = fullText(caption, allTags).length;
  const scheduledIso = fromLocalInput(scheduledLocal);
  const overLimit = platforms.filter((p) => length > PLATFORM[p].limit);
  const tooManyTags = platforms.filter((p) => {
    const max = PLATFORM[p].maxTags;
    return max !== undefined && allTags.length > max;
  });
  const canSave = caption.trim().length > 0 && platforms.length > 0 && saving === null;

  function togglePlatform(p: PlatformKey) {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function commitTags() {
    const next = splitTags(tagInput);
    if (next.length) setTags((prev) => [...prev, ...next.filter((t) => !prev.includes(t))]);
    setTagInput("");
  }

  async function save(mode: "draft" | "submit") {
    if (!canSave) return;
    setSaving(mode);
    setError("");
    try {
      const body = {
        caption: caption.trim(),
        platforms,
        hashtags: allTags,
        scheduled_at: scheduledIso,
        notes: notes.trim(),
        ...(mode === "submit" ? { status: "pending_approval" } : {}),
      };
      const res = await fetch(isEdit ? `/api/team/social/${seed.id}` : "/api/team/social", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) {
        setError(json.error ?? "Could not save the post. Try again.");
        return;
      }
      onSaved(json.data as Post, isEdit);
      onOpenChange(false);
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit draft" : "New post"}</DialogTitle>
        </DialogHeader>

        <form
          onSubmit={(e) => { e.preventDefault(); void save("draft"); }}
          className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]"
        >
          <div className="space-y-4 min-w-0">
            <div className="space-y-1.5">
              <Label>Where will it go?</Label>
              <div className="flex gap-2 flex-wrap">
                {PLATFORM_KEYS.map((p) => {
                  const Icon = PLATFORM[p].icon;
                  const selected = platforms.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => togglePlatform(p)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors",
                        selected
                          ? "border-brand-gold bg-brand-gold/10 text-foreground"
                          : "border-border text-muted-foreground hover:border-brand-gold/40"
                      )}
                    >
                      <Icon size={12} /> {PLATFORM[p].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="post-caption">Caption</Label>
              <Textarea
                id="post-caption"
                placeholder="Open with the line you want people to read. The rest gets cut behind “more”."
                rows={7}
                maxLength={CAPTION_MAX}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                required
              />
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums">
                {platforms.length === 0 ? (
                  <span className="text-muted-foreground">
                    {length.toLocaleString("en-KE")} characters with hashtags
                  </span>
                ) : (
                  platforms.map((p) => (
                    <span
                      key={p}
                      className={length > PLATFORM[p].limit ? "text-red-500 font-semibold" : "text-muted-foreground"}
                    >
                      {PLATFORM[p].label} {length.toLocaleString("en-KE")} / {PLATFORM[p].limit.toLocaleString("en-KE")}
                    </span>
                  ))
                )}
              </div>
              {overLimit.length > 0 && (
                <p className="text-xs text-red-500">
                  Too long for {overLimit.map((p) => PLATFORM[p].label).join(" and ")} once the hashtags are added.
                  Trim it, or save a shorter copy for that platform.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="post-tags">Hashtags</Label>
              <Input
                id="post-tags"
                placeholder="Type a tag and press space or Enter"
                value={tagInput}
                onChange={(e) => {
                  const v = e.target.value;
                  // A space or comma finishes the tag, so pasting a list works too.
                  if (/[\s,]$/.test(v)) {
                    const next = splitTags(v);
                    if (next.length) setTags((prev) => [...prev, ...next.filter((t) => !prev.includes(t))]);
                    setTagInput("");
                  } else {
                    setTagInput(v);
                  }
                }}
                onBlur={commitTags}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); commitTags(); }
                  if (e.key === "Backspace" && tagInput === "" && tags.length > 0) {
                    setTags((prev) => prev.slice(0, -1));
                  }
                }}
              />
              {tags.length > 0 && (
                <div className="flex gap-1.5 flex-wrap pt-0.5">
                  {tags.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 text-xs pl-2 pr-1 py-0.5 rounded-full bg-brand-gold/10 text-foreground border border-brand-gold/20">
                      #{t}
                      <button
                        type="button"
                        aria-label={`Remove #${t}`}
                        onClick={() => setTags((prev) => prev.filter((x) => x !== t))}
                        className="p-0.5 rounded-full hover:bg-brand-gold/20"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {tooManyTags.length > 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {tooManyTags.map((p) => PLATFORM[p].label).join(" and ")} allows at most{" "}
                  {PLATFORM[tooManyTags[0]].maxTags} hashtags. You have {allTags.length}.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="post-when">When should it go out?</Label>
                <button
                  type="button"
                  onClick={() => setScheduledLocal(suggestNextPostTime())}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-gold hover:text-brand-gold-hover transition-colors"
                >
                  <Clock size={12} /> Suggest a time
                </button>
              </div>
              <Input
                id="post-when"
                type="datetime-local"
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Optional. A dated post shows on the calendar. Nothing is published automatically: you post it
                yourself once it is approved.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="post-notes">Notes for the reviewer</Label>
              <Textarea
                id="post-notes"
                placeholder="Which picture or video goes with it, the campaign it belongs to, anything to check."
                rows={2}
                maxLength={NOTES_MAX}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Preview</p>
            <PostPreview caption={caption} tags={allTags} platforms={platforms} />
          </div>

          <div className="md:col-span-2 space-y-3">
            {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
            {platforms.length === 0 && caption.trim().length > 0 && (
              <p className="text-xs text-muted-foreground">Choose at least one platform to save.</p>
            )}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="px-4 py-2 rounded-sm border border-border text-sm font-medium hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-sm border border-border text-sm font-semibold hover:bg-muted transition-colors disabled:opacity-50"
              >
                {saving === "draft" && <Loader2 size={13} className="animate-spin" />}
                {isEdit ? "Save changes" : "Save draft"}
              </button>
              <button
                type="button"
                onClick={() => void save("submit")}
                disabled={!canSave || overLimit.length > 0}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-sm bg-brand-gold text-brand-navy font-semibold text-sm hover:bg-brand-gold-hover transition-colors disabled:opacity-50"
              >
                {saving === "submit" ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Save and submit for review
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
