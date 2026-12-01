"use client";

import { useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, controlClass, primaryButton, quietButton } from "@/components/team/form";
import { cn } from "@/lib/utils";
import { EXPENSE_CATEGORIES, fmt, fmtDate, isoDay, label, type Expense } from "./lib";

function ExpenseDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (expense: Expense) => void }) {
  const [form, setForm] = useState({
    description: "", amount: "", category: "other", date: isoDay(),
    vendor: "", reference: "", tax_deductible: true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/finance?type=expense", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: form.description.trim(),
          amount: parseFloat(form.amount),
          category: form.category,
          date: form.date,
          vendor: form.vendor.trim() || undefined,
          reference: form.reference.trim() || undefined,
          tax_deductible: form.tax_deductible,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) {
        setError(json.error ?? "Could not save the expense. Try again.");
        return;
      }
      onSaved(json.data as Expense);
      onClose();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add expense</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="What was it for?">
            <input required maxLength={300} value={form.description} onChange={(e) => set("description", e.target.value)}
              placeholder="e.g. Hosting renewal" className={controlClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (KES)">
              <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount}
                onChange={(e) => set("amount", e.target.value)} placeholder="0.00" className={controlClass} />
            </Field>
            <Field label="Date">
              <input required type="date" value={form.date} onChange={(e) => set("date", e.target.value)} className={controlClass} />
            </Field>
            <Field label="Category">
              <select value={form.category} onChange={(e) => set("category", e.target.value)} className={controlClass}>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
              </select>
            </Field>
            <Field label="Paid to">
              <input maxLength={200} value={form.vendor} onChange={(e) => set("vendor", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
          </div>
          <Field label="Receipt or reference number">
            <input maxLength={200} value={form.reference} onChange={(e) => set("reference", e.target.value)} placeholder="Optional" className={controlClass} />
          </Field>
          <label className="flex items-center gap-2.5 text-sm text-foreground">
            <input type="checkbox" checked={form.tax_deductible} onChange={(e) => set("tax_deductible", e.target.checked)} className="rounded" />
            Tax deductible
          </label>
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              Save expense
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ExpensesTab({
  expenses,
  periodLabel,
  onSaved,
}: {
  /** Already narrowed to the chosen period. */
  expenses: Expense[];
  periodLabel: string;
  onSaved: (expense: Expense) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const visible = expenses.filter(
    (e) =>
      (category === "all" || e.category === category) &&
      (!q || e.description.toLowerCase().includes(q) || (e.vendor ?? "").toLowerCase().includes(q) || (e.reference ?? "").toLowerCase().includes(q))
  );
  const total = visible.reduce((sum, e) => sum + Number(e.amount), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-40">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search expenses" aria-label="Search expenses" className={cn(controlClass, "pl-9 bg-card")} />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category"
          className={cn(controlClass, "w-auto bg-card")}>
          <option value="all">All categories</option>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
        </select>
        <button type="button" onClick={() => setAdding(true)} className={cn(primaryButton, "py-2")}>
          <Plus size={15} /> Add expense
        </button>
      </div>

      <div className="rounded-sm border border-border bg-card overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-border">
          <p className="text-sm font-semibold text-foreground">
            {visible.length} {visible.length === 1 ? "expense" : "expenses"} · {periodLabel.toLowerCase()}
          </p>
          <p className="text-sm font-semibold text-foreground tabular-nums">{fmt(total)}</p>
        </div>
        {visible.length === 0 ? (
          <p className="py-12 px-6 text-center text-sm text-muted-foreground">
            {expenses.length === 0
              ? `No expenses recorded for ${periodLabel.toLowerCase()}. Add each one as it is paid so the reports stay right.`
              : "No expenses match."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((exp) => (
              <li key={exp.id} className="flex items-center justify-between px-4 sm:px-5 py-3 gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{exp.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {label(exp.category)}
                    {exp.vendor ? ` · ${exp.vendor}` : ""}
                    {exp.reference ? ` · ref ${exp.reference}` : ""}
                    {!exp.tax_deductible && " · not deductible"}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-foreground tabular-nums">{fmt(exp.amount)}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(exp.date)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {adding && <ExpenseDialog onClose={() => setAdding(false)} onSaved={onSaved} />}
    </div>
  );
}
