"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PLATFORM, type PlatformKey } from "./lib";

/**
 * A plain mock of how the post reads on each chosen platform: where the
 * caption gets cut and whether it needs a picture. It is a reading aid, not a
 * copy of any app's design.
 */
export function PostPreview({
  caption,
  tags,
  platforms,
}: {
  caption: string;
  tags: string[];
  platforms: PlatformKey[];
}) {
  const [picked, setPicked] = useState<PlatformKey | null>(null);
  const [expanded, setExpanded] = useState(false);

  if (platforms.length === 0) {
    return (
      <div className="rounded-sm border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
        Choose a platform to see how the post will read there.
      </div>
    );
  }

  const active = picked && platforms.includes(picked) ? picked : platforms[0];
  const spec = PLATFORM[active];
  const text = caption.trim();
  const cut = !expanded && text.length > spec.fold;
  const shown = cut ? text.slice(0, spec.fold).trimEnd() : text;

  return (
    <div className="space-y-2.5">
      {platforms.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Preview platform">
          {platforms.map((p) => {
            const Icon = PLATFORM[p].icon;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={p === active}
                onClick={() => { setPicked(p); setExpanded(false); }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium transition-colors",
                  p === active ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon size={12} /> {PLATFORM[p].label}
              </button>
            );
          })}
        </div>
      )}

      <div className="rounded-sm border border-border bg-background overflow-hidden">
        <div className="flex items-center gap-2.5 px-3.5 py-3">
          <span className="size-8 rounded-full bg-brand-gold flex items-center justify-center text-brand-navy font-display font-bold text-xs">
            B
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground leading-tight">Brightex Solutions</p>
            <p className="text-[11px] text-muted-foreground leading-tight">{spec.label}</p>
          </div>
        </div>

        {spec.visual && (
          <div className="h-28 bg-muted/50 flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
            <ImageIcon size={22} className="opacity-50" />
            <p className="text-xs">{spec.label} needs a picture or video</p>
          </div>
        )}

        <div className="px-3.5 py-3 text-sm text-foreground leading-relaxed whitespace-pre-wrap break-words">
          {text ? (
            <>
              {shown}
              {cut && (
                <>
                  {"… "}
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="text-muted-foreground hover:text-foreground font-medium"
                  >
                    more
                  </button>
                </>
              )}
              {!cut && tags.length > 0 && (
                <span className="block mt-2 text-blue-600 dark:text-blue-400">
                  {tags.map((t) => `#${t}`).join(" ")}
                </span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">Your caption will show here.</span>
          )}
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Approximate. {spec.label} hides the caption after about {spec.fold.toLocaleString("en-KE")} characters,
        so lead with the line that matters.
      </p>
    </div>
  );
}
