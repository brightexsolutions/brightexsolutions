"use client";

import { useState } from "react";
import { Check, CheckCircle2, Copy, CopyPlus, Loader2, Pencil, Send, Trash2, Undo2 } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { STATUS, formatWhen, fullText, platformsOf, statusOf, tagsOf, type Post, type StatusKey } from "./lib";
import { PostPreview } from "./post-preview";

const primary =
  "w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-brand-gold text-brand-navy font-semibold text-sm hover:bg-brand-gold-hover transition-colors disabled:opacity-50";
const secondary =
  "flex-1 inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-sm border border-border text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50";

export function PostDetail({
  post,
  isOwn,
  busy,
  error,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onStatus,
}: {
  post: Post | null;
  isOwn: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onEdit: (post: Post) => void;
  onDuplicate: (post: Post) => void;
  onDelete: (post: Post) => void;
  onStatus: (post: Post, status: StatusKey) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Sheet
      open={!!post}
      onOpenChange={(open) => {
        if (!open) { setConfirmDelete(false); setCopied(false); onClose(); }
      }}
    >
      <SheetContent className="w-full sm:max-w-xl gap-0">
        {post && (() => {
          const status = statusOf(post);
          const meta = STATUS[status];
          const tags = tagsOf(post);
          const text = fullText(post.caption, tags);
          return (
            <>
              <div className="px-6 pt-6 pb-4 pr-14 border-b border-border shrink-0">
                <SheetTitle className="font-display text-base">Post</SheetTitle>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className={cn("text-[11px] px-2 py-0.5 rounded-full font-semibold", meta.badge)}>
                    {meta.label}
                  </span>
                  {!isOwn && <span className="text-xs text-muted-foreground">Written by a teammate</span>}
                </div>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{meta.hint}</p>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                <PostPreview caption={post.caption} tags={tags} platforms={platformsOf(post)} />

                <dl className="text-sm space-y-2">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Goes out</dt>
                    <dd className="text-foreground text-right">
                      {post.scheduled_at ? formatWhen(post.scheduled_at, true) : "No date set"}
                    </dd>
                  </div>
                  {post.posted_at && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Posted</dt>
                      <dd className="text-foreground text-right">{formatWhen(post.posted_at, true)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Created</dt>
                    <dd className="text-foreground text-right">{formatWhen(post.created_at, true)}</dd>
                  </div>
                </dl>

                {post.notes && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Notes</p>
                    <p className="text-sm text-foreground bg-muted/40 rounded-sm p-3 border border-border leading-relaxed whitespace-pre-wrap">
                      {post.notes}
                    </p>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-border shrink-0 space-y-2">
                {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

                {isOwn && status === "draft" && (
                  <button type="button" disabled={busy} onClick={() => onStatus(post, "pending_approval")} className={primary}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Submit for review
                  </button>
                )}
                {status === "approved" && (
                  <button type="button" disabled={busy} onClick={() => onStatus(post, "posted")} className={primary}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    Mark as posted
                  </button>
                )}

                <div className="flex gap-2 flex-wrap">
                  <button type="button" onClick={() => void copy(text)} className={secondary}>
                    {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    {copied ? "Copied" : "Copy caption"}
                  </button>
                  {isOwn && status === "draft" && (
                    <button type="button" disabled={busy} onClick={() => onEdit(post)} className={secondary}>
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => onDuplicate(post)} className={secondary}>
                    <CopyPlus size={14} /> Duplicate
                  </button>
                </div>

                {isOwn && status === "pending_approval" && (
                  <button type="button" disabled={busy} onClick={() => onStatus(post, "draft")} className={cn(secondary, "w-full")}>
                    <Undo2 size={14} /> Withdraw to edit
                  </button>
                )}
                {status === "posted" && (
                  <button type="button" disabled={busy} onClick={() => onStatus(post, "approved")} className={cn(secondary, "w-full")}>
                    <Undo2 size={14} /> Not posted yet, undo
                  </button>
                )}

                {isOwn && status === "draft" && (
                  confirmDelete ? (
                    <div className="flex items-center gap-2 rounded-sm border border-red-200 dark:border-red-800/40 p-2">
                      <p className="flex-1 text-sm text-foreground pl-1">Delete this draft?</p>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 py-1.5 rounded-sm border border-border text-sm font-medium hover:bg-muted transition-colors"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setConfirmDelete(false); onDelete(post); }}
                        className="px-3 py-1.5 rounded-sm bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(true)}
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-sm text-sm font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={14} /> Delete draft
                    </button>
                  )
                )}
              </div>
            </>
          );
        })()}
      </SheetContent>
    </Sheet>
  );
}
