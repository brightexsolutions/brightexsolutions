"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { PageState, controlClass } from "@/components/team/form";
import { SectionTabs } from "@/components/team/section-tabs";
import { cn } from "@/lib/utils";
import { DocumentsTab } from "./documents-tab";
import { ExpensesTab } from "./expenses-tab";
import { InvoiceRow, InvoicesTab } from "./invoices-tab";
import {
  PERIODS,
  balanceOf,
  daysOverdue,
  downloadCsv,
  fmt,
  fmtDate,
  inRange,
  invoiceState,
  isoDay,
  label,
  periodRange,
  type Expense,
  type IncomeRecord,
  type Invoice,
  type PeriodKey,
} from "./lib";
import { PaymentDialog } from "./payment-dialog";
import { ReportsTab } from "./reports-tab";

type Tab = "overview" | "invoices" | "expenses" | "reports" | "documents";
type LoadState = "loading" | "ready" | "forbidden" | "error";
type Data = { income: IncomeRecord[]; expenses: Expense[]; invoices: Invoice[] };

async function fetchAll(): Promise<{ state: LoadState; data: Data }> {
  const empty: Data = { income: [], expenses: [], invoices: [] };
  try {
    const responses = await Promise.all([
      fetch("/api/admin/finance?type=income"),
      fetch("/api/admin/finance?type=expenses"),
      fetch("/api/admin/invoices"),
    ]);
    if (responses.some((r) => r.status === 401 || r.status === 403)) return { state: "forbidden", data: empty };
    if (responses.some((r) => !r.ok)) return { state: "error", data: empty };
    const [income, expenses, invoices] = await Promise.all(responses.map((r) => r.json()));
    return {
      state: "ready",
      data: { income: income.data ?? [], expenses: expenses.data ?? [], invoices: invoices.data ?? [] },
    };
  } catch {
    return { state: "error", data: empty };
  }
}

function Kpi({ title, value, note, tone }: { title: string; value: number; note: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-sm border border-border bg-card p-4">
      <p className="text-xs font-semibold text-muted-foreground">{title}</p>
      <p className={cn(
        "mt-1 text-base sm:text-xl font-display font-bold tabular-nums whitespace-nowrap",
        tone === "bad" ? "text-red-500" : tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"
      )}>
        {/* Whole shillings: the tiles are a summary, the lists carry the cents. */}
        KES {Math.round(value).toLocaleString("en-KE")}
      </p>
      <p className="text-[11px] text-muted-foreground mt-0.5">{note}</p>
    </div>
  );
}

export default function FinancePage() {
  const [today] = useState(() => isoDay());
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [data, setData] = useState<Data>({ income: [], expenses: [], invoices: [] });
  const [tab, setTab] = useState<Tab>("overview");
  const [period, setPeriod] = useState<PeriodKey>("this_month");
  const [payTarget, setPayTarget] = useState<Invoice | null>(null);

  const reload = useCallback(async () => {
    const result = await fetchAll();
    setData(result.data);
    setLoadState(result.state);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAll().then((result) => {
      if (cancelled) return;
      setData(result.data);
      setLoadState(result.state);
    });
    return () => { cancelled = true; };
  }, []);

  const range = periodRange(period, today);
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? "";
  const income = data.income.filter((r) => inRange(r.date, range));
  const expenses = data.expenses.filter((r) => inRange(r.date, range));
  const moneyIn = income.reduce((sum, r) => sum + Number(r.amount), 0);
  const moneyOut = expenses.reduce((sum, r) => sum + Number(r.amount), 0);

  // What clients still owe is a today figure, not a period one.
  const owed = data.invoices.filter((inv) => ["unpaid", "overdue"].includes(invoiceState(inv, today)));
  const overdue = owed
    .filter((inv) => invoiceState(inv, today) === "overdue")
    .sort((a, b) => daysOverdue(b, today) - daysOverdue(a, today));
  const toCollect = owed.reduce((sum, inv) => sum + balanceOf(inv), 0);
  const overdueTotal = overdue.reduce((sum, inv) => sum + balanceOf(inv), 0);

  const transactions = [
    ...income.map((r) => ({ id: `i-${r.id}`, date: r.date, isIncome: true, title: r.description || label(r.source), sub: r.clients?.name ?? label(r.category), amount: Number(r.amount) })),
    ...expenses.map((r) => ({ id: `e-${r.id}`, date: r.date, isIncome: false, title: r.description, sub: r.vendor ? `${label(r.category)} · ${r.vendor}` : label(r.category), amount: Number(r.amount) })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  function exportCsv() {
    downloadCsv(`brightex-finance-${period.replace(/_/g, "-")}-${today}.csv`, [
      ["Date", "Type", "Description", "Category", "Client or vendor", "Reference", "Tax deductible", "Amount (KES)"],
      ...[
        ...income.map((r) => [r.date, "Income", r.description ?? label(r.source), label(r.category), r.clients?.name ?? "", "", "", String(r.amount)]),
        ...expenses.map((r) => [r.date, "Expense", r.description, label(r.category), r.vendor ?? "", r.reference ?? "", r.tax_deductible ? "Yes" : "No", `-${r.amount}`]),
      ].sort((a, b) => b[0].localeCompare(a[0])),
    ]);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-foreground">Finance</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Record payments and expenses, chase what is owed, and keep the books ready for tax time.
          </p>
        </div>
        {loadState === "ready" && (
          <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} aria-label="Period"
            className={cn(controlClass, "w-auto bg-card")}>
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        )}
      </div>

      {loadState !== "ready" ? (
        <PageState state={loadState} what="the finance records" role="finance"
          onRetry={() => { setLoadState("loading"); void reload(); }} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi title="Money in" value={moneyIn} note={periodLabel} />
            <Kpi title="Money out" value={moneyOut} note={periodLabel} />
            <Kpi title="Net" value={moneyIn - moneyOut} note={periodLabel} tone={moneyIn - moneyOut < 0 ? "bad" : moneyIn - moneyOut > 0 ? "good" : undefined} />
            <Kpi title="Owed by clients" value={toCollect}
              note={overdue.length > 0 ? `${fmt(overdueTotal)} of it overdue` : `${owed.length} open ${owed.length === 1 ? "invoice" : "invoices"}`}
              tone={overdue.length > 0 ? "bad" : undefined} />
          </div>

          <SectionTabs
            label="Finance sections"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "overview", label: "Overview" },
              { value: "invoices", label: "Invoices", count: owed.length },
              { value: "expenses", label: "Expenses" },
              { value: "reports", label: "Reports" },
              { value: "documents", label: "Documents" },
            ]}
          />

          {tab === "overview" && (
            <div className="space-y-5">
              <section className="rounded-sm border border-border bg-card overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-border">
                  <h2 className="text-sm font-semibold text-foreground">
                    {overdue.length > 0 ? `Overdue: ${overdue.length} to chase` : "Nothing overdue"}
                  </h2>
                  <button type="button" onClick={() => setTab("invoices")} className="text-xs font-medium text-foreground underline underline-offset-2">
                    All invoices
                  </button>
                </div>
                {overdue.length === 0 ? (
                  <p className="px-4 sm:px-5 py-6 text-sm text-muted-foreground">
                    {owed.length > 0
                      ? `${owed.length} ${owed.length === 1 ? "invoice is" : "invoices are"} still inside the due date. Record each payment as it comes in.`
                      : "Every invoice is paid."}
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {overdue.slice(0, 5).map((inv) => <InvoiceRow key={inv.id} invoice={inv} today={today} onPay={setPayTarget} />)}
                  </ul>
                )}
              </section>

              <section className="rounded-sm border border-border bg-card overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-border">
                  <h2 className="text-sm font-semibold text-foreground">Money in and out · {periodLabel.toLowerCase()}</h2>
                </div>
                {transactions.length === 0 ? (
                  <p className="px-4 sm:px-5 py-6 text-sm text-muted-foreground">
                    Nothing recorded for {periodLabel.toLowerCase()} yet. Payments show here when you record them on an invoice, and expenses when you add them.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {transactions.slice(0, 25).map((tx) => (
                      <li key={tx.id} className="flex items-center justify-between px-4 sm:px-5 py-3 gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={cn("size-7 rounded-full flex items-center justify-center shrink-0",
                            tx.isIncome ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400")}>
                            {tx.isIncome ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{tx.title}</p>
                            <p className="text-xs text-muted-foreground truncate">{tx.sub}</p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={cn("text-sm font-semibold tabular-nums", tx.isIncome ? "text-emerald-600 dark:text-emerald-400" : "text-foreground")}>
                            {tx.isIncome ? "+" : "-"}{fmt(tx.amount)}
                          </p>
                          <p className="text-xs text-muted-foreground">{fmtDate(tx.date)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {transactions.length > 25 && (
                  <p className="px-4 sm:px-5 py-3 border-t border-border text-xs text-muted-foreground">
                    Showing the latest 25 of {transactions.length}. Export from Reports for the full list.
                  </p>
                )}
              </section>
            </div>
          )}

          {tab === "invoices" && <InvoicesTab invoices={data.invoices} today={today} onPay={setPayTarget} />}
          {tab === "expenses" && (
            <ExpensesTab
              expenses={expenses}
              periodLabel={periodLabel}
              onSaved={(expense) => setData((d) => ({ ...d, expenses: [expense, ...d.expenses] }))}
            />
          )}
          {tab === "reports" && <ReportsTab income={income} expenses={expenses} periodLabel={periodLabel} onExport={exportCsv} />}
          {tab === "documents" && <DocumentsTab />}
        </>
      )}

      <PaymentDialog
        key={payTarget?.id ?? "none"}
        invoice={payTarget}
        onClose={() => setPayTarget(null)}
        onRecorded={() => void reload()}
      />
    </div>
  );
}
