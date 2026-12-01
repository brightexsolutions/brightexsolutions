"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export type ScheduleItem = {
  id: string;
  at: Date;
  title: string;
  /** Short secondary line, e.g. "Instagram, LinkedIn". */
  meta?: string;
  /** Tailwind background class for the status dot. */
  dot: string;
  /** Short status word shown beside the time, e.g. "In review". */
  tag?: string;
};

type Mode = "week" | "month";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function startOfWeek(d: Date) {
  return addDays(startOfDay(d), -((d.getDay() + 6) % 7));
}
function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function time(d: Date) {
  return d.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" });
}

function ItemButton({ item, onSelect }: { item: ScheduleItem; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      className="w-full text-left rounded-sm border border-border bg-background px-2.5 py-2 hover:border-brand-gold/40 transition-colors"
    >
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className={cn("size-1.5 rounded-full shrink-0", item.dot)} aria-hidden />
        <span className="tabular-nums">{time(item.at)}</span>
        {item.tag && <span className="truncate">· {item.tag}</span>}
      </span>
      <span className="mt-1 text-xs text-foreground leading-snug line-clamp-2">{item.title}</span>
      {item.meta && <span className="mt-0.5 block text-[11px] text-muted-foreground truncate">{item.meta}</span>}
    </button>
  );
}

/**
 * Week and month views of dated items for the team portals. Week is the
 * working view (seven columns, or a day-by-day list on a phone); month is the
 * overview, with the chosen day's items listed underneath. It knows nothing
 * about social posts: pass it items and handlers.
 */
export function ScheduleCalendar({
  items,
  onSelect,
  onCreateOn,
  createLabel = "Add",
}: {
  items: ScheduleItem[];
  onSelect: (id: string) => void;
  /** When given, each day offers an add button that calls this with the day. */
  onCreateOn?: (day: Date) => void;
  createLabel?: string;
}) {
  const [today] = useState(() => startOfDay(new Date()));
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState(today);

  const byDay = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const item of [...items].sort((a, b) => a.at.getTime() - b.at.getTime())) {
      const key = dayKey(item.at);
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return map;
  }, [items]);

  const weekStart = startOfWeek(anchor);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeek(monthStart);
  const monthCells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  function step(direction: 1 | -1) {
    setAnchor((a) =>
      mode === "week"
        ? addDays(a, 7 * direction)
        : new Date(a.getFullYear(), a.getMonth() + direction, 1)
    );
  }

  const rangeLabel =
    mode === "week"
      ? `${weekDays[0].toLocaleDateString("en-KE", { day: "numeric", month: "short" })} to ${weekDays[6].toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}`
      : anchor.toLocaleDateString("en-KE", { month: "long", year: "numeric" });

  const selectedItems = byDay.get(dayKey(selected)) ?? [];

  return (
    <div className="rounded-sm border border-border bg-card">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-border">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={mode === "week" ? "Previous week" : "Previous month"}
            className="p-1.5 rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => { setAnchor(today); setSelected(today); }}
            className="px-2.5 py-1 rounded-sm border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={mode === "week" ? "Next week" : "Next month"}
            className="p-1.5 rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <p className="text-sm font-semibold text-foreground">{rangeLabel}</p>
        <div className="ml-auto inline-flex rounded-sm border border-border p-0.5" role="group" aria-label="Calendar range">
          {(["week", "month"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "px-2.5 py-1 rounded-[3px] text-xs font-medium capitalize transition-colors",
                mode === m ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {mode === "week" ? (
        <div className="grid grid-cols-1 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {weekDays.map((day, i) => {
            const dayItems = byDay.get(dayKey(day)) ?? [];
            const isToday = day.getTime() === today.getTime();
            return (
              <div key={dayKey(day)} className="group/day min-w-0 p-2.5 sm:min-h-56 flex sm:flex-col gap-3 sm:gap-2">
                <div className="w-12 shrink-0 sm:w-auto flex sm:items-baseline sm:justify-between flex-col sm:flex-row">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{DOW[i]}</span>
                  <span
                    className={cn(
                      "text-sm font-display font-bold tabular-nums",
                      isToday
                        ? "inline-flex size-6 items-center justify-center rounded-full bg-brand-gold text-brand-navy"
                        : "text-foreground"
                    )}
                  >
                    {day.getDate()}
                  </span>
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  {dayItems.map((item) => (
                    <ItemButton key={item.id} item={item} onSelect={onSelect} />
                  ))}
                  {dayItems.length === 0 && !onCreateOn && (
                    <p className="text-xs text-muted-foreground/60 py-1">Nothing planned</p>
                  )}
                  {onCreateOn && (
                    <button
                      type="button"
                      onClick={() => onCreateOn(day)}
                      aria-label={`${createLabel} on ${day.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" })}`}
                      className={cn(
                        "w-full inline-flex items-center justify-center gap-1 rounded-sm border border-dashed border-border px-2 py-1.5 text-[11px] text-muted-foreground hover:text-foreground hover:border-brand-gold/40 transition-colors",
                        dayItems.length > 0 && "sm:opacity-0 sm:group-hover/day:opacity-100 sm:focus-visible:opacity-100"
                      )}
                    >
                      <Plus size={11} /> {createLabel}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 border-b border-border">
            {DOW.map((d) => (
              <div key={d} className="py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="sm:hidden">{d.slice(0, 2)}</span>
                <span className="hidden sm:inline">{d}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthCells.map((day, idx) => {
              const dayItems = byDay.get(dayKey(day)) ?? [];
              const inMonth = day.getMonth() === anchor.getMonth();
              const isToday = day.getTime() === today.getTime();
              const isSelected = day.getTime() === selected.getTime();
              return (
                <button
                  key={dayKey(day)}
                  type="button"
                  onClick={() => setSelected(day)}
                  aria-pressed={isSelected}
                  aria-label={`${day.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" })}, ${dayItems.length} planned`}
                  className={cn(
                    "min-w-0 min-h-14 sm:min-h-24 p-1.5 text-left align-top border-border transition-colors flex flex-col gap-1",
                    idx % 7 !== 6 && "border-r",
                    idx < 35 && "border-b",
                    isSelected ? "bg-brand-gold/10" : "hover:bg-muted/40"
                  )}
                >
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      isToday
                        ? "inline-flex size-5 items-center justify-center rounded-full bg-brand-gold text-brand-navy font-bold"
                        : inMonth ? "text-foreground" : "text-muted-foreground/40"
                    )}
                  >
                    {day.getDate()}
                  </span>
                  {/* Phone: dots. Wider: the first two titles. */}
                  <span className="flex flex-wrap gap-0.5 sm:hidden">
                    {dayItems.slice(0, 4).map((item) => (
                      <span key={item.id} className={cn("size-1.5 rounded-full", item.dot)} />
                    ))}
                  </span>
                  <span className="hidden sm:flex flex-col gap-0.5 min-w-0">
                    {dayItems.slice(0, 2).map((item) => (
                      <span key={item.id} className="flex items-center gap-1 text-[11px] text-foreground min-w-0">
                        <span className={cn("size-1.5 rounded-full shrink-0", item.dot)} />
                        <span className="truncate">{item.title}</span>
                      </span>
                    ))}
                    {dayItems.length > 2 && (
                      <span className="text-[11px] text-muted-foreground">+{dayItems.length - 2} more</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="border-t border-border p-4">
            <div className="flex items-center justify-between gap-3 mb-2.5">
              <p className="text-sm font-semibold text-foreground">
                {selected.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" })}
              </p>
              {onCreateOn && (
                <button
                  type="button"
                  onClick={() => onCreateOn(selected)}
                  className="inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <Plus size={12} /> {createLabel}
                </button>
              )}
            </div>
            {selectedItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing planned for this day.</p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {selectedItems.map((item) => (
                  <ItemButton key={item.id} item={item} onSelect={onSelect} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
