"use client";

import { useState } from "react";
import { CheckCircle2, Search } from "lucide-react";
import { StatusFilter, type StatusFilterOption } from "@/components/team/status-filter";
import { controlClass } from "@/components/team/form";
import { cn } from "@/lib/utils";
import {
  INVOICE_STATE,
  balanceOf,
  daysOverdue,
  fmt,
  fmtDate,
  invoiceState,
  paidOf,
  type Invoice,
  type InvoiceState,
} from "./lib";

type Filter = "all" | InvoiceState;

export function InvoiceRow({ invoice, today, onPay }: { invoice: Invoice; today: string; onPay: (inv: Invoice) => void }) {
  const state = invoiceState(invoice, today);
  const paid = paidOf(invoice);
  const owed = state === "unpaid" || state === "overdue";
  const late = state === "overdue" ? daysOverdue(invoice, today) : 0;
  return (
    <li className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-3.5">
      <div className="sm:flex-1 min-w-0">
        <p className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold text-foreground">{invoice.invoice_number}</span>
          <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold", INVOICE_STATE[state].badge)}>
            {INVOICE_STATE[state].label}
          </span>
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {invoice.clients?.name ?? "No client"}
          {invoice.due_date && state !== "paid" && state !== "cancelled"
            ? late > 0
              ? ` · was due ${fmtDate(invoice.due_date)}, ${late} ${late === 1 ? "day" : "days"} late`
              : ` · due ${fmtDate(invoice.due_date)}`
            : ""}
        </p>
      </div>
      <div className="sm:text-right shrink-0">
        <p className="text-sm font-semibold text-foreground tabular-nums">{fmt(owed ? balanceOf(invoice) : invoice.total)}</p>
        {owed && paid > 0 && (
          <p className="text-[11px] text-muted-foreground tabular-nums">{fmt(paid)} paid of {fmt(invoice.total)}</p>
        )}
      </div>
      <div className="sm:w-36 flex sm:justify-end shrink-0">
        {owed ? (
          <button
            type="button"
            onClick={() => onPay(invoice)}
            className="w-full sm:w-auto px-3 py-1.5 rounded-sm bg-brand-gold text-brand-navy text-xs font-semibold hover:bg-brand-gold-hover transition-colors"
          >
            Record payment
          </button>
        ) : state === "paid" ? (
          <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 size={12} /> Paid in full
          </span>
        ) : null}
      </div>
    </li>
  );
}

export function InvoicesTab({ invoices, today, onPay }: { invoices: Invoice[]; today: string; onPay: (inv: Invoice) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const narrowed = invoices.filter(
    (inv) =>
      !q ||
      inv.invoice_number.toLowerCase().includes(q) ||
      (inv.clients?.name ?? "").toLowerCase().includes(q) ||
      (inv.clients?.company ?? "").toLowerCase().includes(q)
  );
  const count = (s: InvoiceState) => narrowed.filter((inv) => invoiceState(inv, today) === s).length;

  const options: StatusFilterOption<Filter>[] = [
    { value: "all", label: "All", count: narrowed.length },
    ...(["overdue", "unpaid", "paid", "draft"] as const).map((s) => ({
      value: s as Filter,
      label: INVOICE_STATE[s].label,
      count: count(s),
      dot: INVOICE_STATE[s].dot,
    })),
  ];

  const visible = (filter === "all" ? narrowed : narrowed.filter((inv) => invoiceState(inv, today) === filter))
    // Whatever needs chasing first: overdue, then awaiting payment, then the rest.
    .slice()
    .sort((a, b) => {
      const rank = (inv: Invoice) => ({ overdue: 0, unpaid: 1, draft: 2, paid: 3, cancelled: 4 })[invoiceState(inv, today)];
      return rank(a) - rank(b);
    });

  return (
    <div className="space-y-4">
      <StatusFilter options={options} value={filter} onChange={setFilter} label="Filter invoices by status" />
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by invoice number or client"
          aria-label="Search invoices"
          className={cn(controlClass, "pl-9 bg-card")}
        />
      </div>
      <div className="rounded-sm border border-border bg-card overflow-hidden">
        {visible.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-muted-foreground">
            {invoices.length === 0
              ? "No invoices yet. They appear here once the admin raises them."
              : "No invoices match."}
            {(q || filter !== "all") && (
              <button
                type="button"
                onClick={() => { setQuery(""); setFilter("all"); }}
                className="block mx-auto mt-3 font-medium text-foreground underline underline-offset-2"
              >
                Show all invoices
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((inv) => <InvoiceRow key={inv.id} invoice={inv} today={today} onPay={onPay} />)}
          </ul>
        )}
      </div>
    </div>
  );
}
