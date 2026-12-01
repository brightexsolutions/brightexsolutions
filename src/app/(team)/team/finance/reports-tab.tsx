"use client";

import { Download } from "lucide-react";
import { quietButton } from "@/components/team/form";
import { fmt, label, type Expense, type IncomeRecord } from "./lib";

function Breakdown({ title, rows, empty, bar }: { title: string; rows: [string, number][]; empty: string; bar: string }) {
  const total = rows.reduce((sum, [, v]) => sum + v, 0);
  return (
    <div className="rounded-sm border border-border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-sm font-semibold text-foreground tabular-nums">{fmt(total)}</p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map(([key, value]) => {
            const share = total > 0 ? (value / total) * 100 : 0;
            return (
              <li key={key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-foreground">{label(key)}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {fmt(value)} <span className="text-[11px]">· {share.toFixed(0)}%</span>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(share, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function byCategory(rows: { category: string; amount: number }[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.category, (totals.get(r.category) ?? 0) + Number(r.amount));
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

export function ReportsTab({
  income,
  expenses,
  periodLabel,
  onExport,
}: {
  /** Both already narrowed to the chosen period. */
  income: IncomeRecord[];
  expenses: Expense[];
  periodLabel: string;
  onExport: () => void;
}) {
  const deductible = expenses.filter((e) => e.tax_deductible).reduce((sum, e) => sum + Number(e.amount), 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Breakdown title="Money in, by type" rows={byCategory(income)} empty={`No income recorded for ${periodLabel.toLowerCase()}.`} bar="bg-emerald-500" />
        <Breakdown title="Money out, by category" rows={byCategory(expenses)} empty={`No expenses recorded for ${periodLabel.toLowerCase()}.`} bar="bg-red-500" />
      </div>
      <div className="rounded-sm border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-foreground">Export for the accountant or KRA</p>
          <p className="text-sm text-muted-foreground mt-0.5">
            Every income and expense line for {periodLabel.toLowerCase()}, as a spreadsheet file.
            Tax deductible expenses in this period: <span className="tabular-nums">{fmt(deductible)}</span>.
          </p>
        </div>
        <button type="button" onClick={onExport} className={quietButton}>
          <Download size={14} /> Export CSV
        </button>
      </div>
    </div>
  );
}
