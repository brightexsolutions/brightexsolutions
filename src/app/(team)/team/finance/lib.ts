export type IncomeRecord = {
  id: string;
  source: string;
  description?: string | null;
  amount: number;
  currency: string;
  date: string;
  category: string;
  clients?: { name: string } | null;
};

export type Expense = {
  id: string;
  description: string;
  category: string;
  amount: number;
  currency: string;
  date: string;
  vendor?: string | null;
  reference?: string | null;
  tax_deductible: boolean;
};

export type Invoice = {
  id: string;
  invoice_number: string;
  total: number;
  status: string;
  due_date?: string | null;
  created_at: string;
  clients?: { name: string; company?: string | null; email?: string | null } | null;
  payments?: { amount: number; date?: string | null }[] | null;
};

export const EXPENSE_CATEGORIES = [
  "subcontractor", "subscription", "software", "equipment",
  "transport", "marketing", "office", "tax", "professional_fees",
  "salary", "team_payment", "other",
] as const;

export const PAYMENT_METHODS = [
  { value: "mpesa", label: "M-Pesa" },
  { value: "bank", label: "Bank transfer" },
  { value: "paypal", label: "PayPal" },
  { value: "cash", label: "Cash" },
] as const;

export function fmt(n: number) {
  return `KES ${Number(n).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtDate(d: string) {
  return new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
}

export function label(key: string) {
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Today as YYYY-MM-DD in local time, the same shape the API stores dates in. */
export function isoDay(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── Period ───────────────────────────────────────────────────────────────────

export type PeriodKey = "this_month" | "last_month" | "this_year" | "all";

export const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "this_year", label: "This year" },
  { value: "all", label: "All time" },
];

/** Inclusive YYYY-MM-DD bounds, or null for no bound. */
export function periodRange(key: PeriodKey, today: string): { from: string | null; to: string | null } {
  const [y, m] = today.split("-").map(Number);
  if (key === "this_month") return { from: isoDay(new Date(y, m - 1, 1)), to: isoDay(new Date(y, m, 0)) };
  if (key === "last_month") return { from: isoDay(new Date(y, m - 2, 1)), to: isoDay(new Date(y, m - 1, 0)) };
  if (key === "this_year") return { from: `${y}-01-01`, to: `${y}-12-31` };
  return { from: null, to: null };
}

export function inRange(date: string, range: { from: string | null; to: string | null }) {
  const day = date.slice(0, 10);
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

// ── Invoices ─────────────────────────────────────────────────────────────────

export function paidOf(inv: Invoice) {
  return (inv.payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);
}

export function balanceOf(inv: Invoice) {
  return Math.max(0, Number(inv.total) - paidOf(inv));
}

export type InvoiceState = "draft" | "unpaid" | "overdue" | "paid" | "cancelled";

/**
 * One state per invoice, worked out from what was billed, what has come in and
 * the due date, so an invoice past its date reads as overdue even if nobody
 * has flipped its status, and a part-paid one still counts as owed.
 */
export function invoiceState(inv: Invoice, today: string): InvoiceState {
  if (inv.status === "cancelled") return "cancelled";
  if (inv.status === "draft") return "draft";
  if (inv.status === "paid" || balanceOf(inv) === 0) return "paid";
  if (inv.status === "overdue" || (inv.due_date && inv.due_date.slice(0, 10) < today)) return "overdue";
  return "unpaid";
}

export const INVOICE_STATE: Record<InvoiceState, { label: string; dot: string; badge: string }> = {
  draft: { label: "Draft", dot: "bg-slate-400", badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  unpaid: { label: "Awaiting payment", dot: "bg-amber-500", badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" },
  overdue: { label: "Overdue", dot: "bg-red-500", badge: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  paid: { label: "Paid", dot: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
  cancelled: { label: "Cancelled", dot: "bg-slate-300", badge: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" },
};

export function daysOverdue(inv: Invoice, today: string) {
  if (!inv.due_date) return 0;
  const ms = new Date(today).getTime() - new Date(inv.due_date.slice(0, 10)).getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

// ── CSV ──────────────────────────────────────────────────────────────────────

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
