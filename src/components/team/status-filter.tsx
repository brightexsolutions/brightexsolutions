"use client";

import { cn } from "@/lib/utils";

export type StatusFilterOption<T extends string> = {
  value: T;
  label: string;
  count: number;
  /** Tailwind background class for the dot, e.g. "bg-amber-500". */
  dot?: string;
};

/**
 * One row that is both the summary and the filter: each pill shows how many
 * items are in that state and selects it. Replaces a row of stat cards sitting
 * above a row of tabs that say the same thing. Scrolls sideways on a narrow
 * screen, never vertically, and shows no scrollbar.
 */
export function StatusFilter<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: StatusFilterOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group, e.g. "Filter posts by status". */
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-2 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "shrink-0 inline-flex items-center gap-2 rounded-sm border px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "border-brand-gold/60 bg-brand-gold/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-brand-gold/30"
            )}
          >
            {option.dot && <span className={cn("size-2 rounded-full", option.dot)} aria-hidden />}
            {option.label}
            <span
              className={cn(
                "font-display font-bold tabular-nums",
                option.count > 0 ? "text-foreground" : "text-muted-foreground/60"
              )}
            >
              {option.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
