"use client";

import { cn } from "@/lib/utils";

/**
 * Tabs for switching between the sections of one team page. Use this when the
 * sections hold different things (invoices, expenses, reports). For filtering
 * one list by state, use StatusFilter instead.
 *
 * The rule sits on the wrapper and the scroller overlaps it by 1px, so no tab
 * needs a negative margin: that margin is what made the old strips overflow
 * vertically and show a scrollbar. Sideways scroll only, bar hidden.
 */
export function SectionTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="border-b border-border">
      <div
        role="tablist"
        aria-label={label}
        className="-mb-px flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={value === tab.value}
            onClick={() => onChange(tab.value)}
            className={cn(
              "shrink-0 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors border-b-2",
              value === tab.value
                ? "border-brand-gold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-muted text-[10px] font-semibold text-muted-foreground tabular-nums">
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
