/**
 * Retainers and client-billed subscriptions: the period arithmetic, and the
 * one place a recurring invoice is raised.
 *
 * Both the cron and the dashboard's "bill now" buttons go through
 * raiseRetainerInvoice / raiseSubscriptionInvoice, so there is exactly one
 * definition of what a period's invoice looks like, and the database's unique
 * indexes (migration 043) are what stop the same period being billed twice.
 *
 * Invoices are raised as DRAFTS. Nothing here emails a client: a person looks
 * at the invoice and sends it from the dashboard, which is the rule every
 * other automated invoice in this app already follows.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { RENEWAL_ALERT_DAYS } from "@/lib/constants";
import { insertNumberedInvoice, isInvoiceNumberClash } from "@/lib/invoice-number";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;

export type RetainerCycle = "monthly" | "quarterly" | "yearly";
export type RetainerStatus = "active" | "paused" | "ended";

export const CYCLE_MONTHS: Record<RetainerCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 };
export const CYCLE_LABEL: Record<RetainerCycle, string> = { monthly: "month", quarterly: "quarter", yearly: "year" };
export const CYCLE_ADJECTIVE: Record<RetainerCycle, string> = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

// ─── Dates ───────────────────────────────────────────────────────────────────
// Everything is a YYYY-MM-DD string handled in UTC. A billing period is a
// calendar fact, not a moment, and letting a timezone near midnight move it by
// a day is how a client gets invoiced for "30 Nov to 30 Dec".

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function parse(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

export function addDays(iso: string, days: number): string {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * `months` after `anchor`, clamped to the end of a shorter month. Always
 * computed from the anchor rather than by stepping, so a retainer that starts
 * on the 31st bills 31 Jan, 28 Feb, 31 Mar and not 31 Jan, 28 Feb, 28 Mar.
 */
export function addMonths(anchor: string, months: number): string {
  const a = parse(anchor);
  const day = a.getUTCDate();
  const target = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

/** The period that starts on `periodStart`, for a retainer anchored at `anchor`. */
export function periodFor(anchor: string, periodStart: string, cycle: RetainerCycle): { start: string; end: string; next: string } {
  const step = CYCLE_MONTHS[cycle];
  // Find which period of the anchor's sequence this is. A start date that was
  // edited by hand and no longer sits on the sequence still gets a full-length
  // period, measured from itself.
  let k = 0;
  while (addMonths(anchor, k * step) < periodStart && k < 1200) k++;
  const onSequence = addMonths(anchor, k * step) === periodStart;
  const next = onSequence ? addMonths(anchor, (k + 1) * step) : addMonths(periodStart, step);
  return { start: periodStart, end: addDays(next, -1), next };
}

export function formatDate(iso: string): string {
  return parse(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "December 2026" for a calendar month, otherwise "15 Dec 2026 to 14 Jan 2027". */
export function periodLabel(start: string, end: string): string {
  const s = parse(start);
  const isWholeMonth = s.getUTCDate() === 1 && addDays(addMonths(start, 1), -1) === end;
  if (isWholeMonth) return s.toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "UTC" });
  return `${formatDate(start)} to ${formatDate(end)}`;
}

/** The amount billed per period, from the per-month rate. */
export function periodAmount(monthlyRate: number, cycle: RetainerCycle): number {
  return Math.round(monthlyRate * CYCLE_MONTHS[cycle] * 100) / 100;
}

type Raised = { id: string; invoice_number: string; total: number; due_date: string | null };

/** A unique violation that the number retry did not resolve is the period (or renewal) index: it is already billed. */
const DUPLICATE = "23505";

// ─── Retainer invoices ───────────────────────────────────────────────────────

export type RetainerProject = {
  id: string;
  name: string;
  client_id: string | null;
  is_retainer: boolean;
  retainer_cycle: RetainerCycle | null;
  retainer_status: RetainerStatus | null;
  retainer_started_on: string | null;
  /** Last day of service. May be in the future: the retainer runs, and bills, until then. */
  retainer_ended_on?: string | null;
  retainer_next_billing_date: string | null;
  retainer_amount: number | null;
  retainer_due_days: number | null;
  retainer_scope: string | null;
  monthly_rate: number | null;
};

export const RETAINER_PROJECT_COLUMNS =
  "id, name, client_id, is_retainer, retainer_cycle, retainer_status, retainer_started_on, retainer_ended_on, retainer_next_billing_date, retainer_amount, retainer_due_days, retainer_scope, monthly_rate";

export type RaiseResult =
  | { ok: true; invoice: { id: string; invoice_number: string; total: number; due_date: string | null }; period?: { start: string; end: string }; nextBillingDate?: string }
  | { ok: false; reason: "not_billable" | "already_billed" | "error"; message: string };

/**
 * Raises the draft invoice for a retainer's next unbilled period and moves the
 * retainer on to the period after it.
 *
 * Safe to call twice: the second call finds the period already invoiced,
 * reports "already_billed", and still advances the date so a retainer can
 * never get stuck re-attempting a period that exists.
 */
export async function raiseRetainerInvoice(supabase: Db, project: RetainerProject): Promise<RaiseResult> {
  const cycle = project.retainer_cycle ?? "monthly";
  const amount = Number(project.retainer_amount ?? (project.monthly_rate ? periodAmount(Number(project.monthly_rate), cycle) : 0));
  const start = project.retainer_next_billing_date;

  if (!project.is_retainer || !project.client_id) {
    return { ok: false, reason: "not_billable", message: "This retainer is not linked to a client." };
  }
  if (!start) return { ok: false, reason: "not_billable", message: "No next billing date is set." };
  if (!(amount > 0)) return { ok: false, reason: "not_billable", message: "No retainer fee is set." };

  const anchor = project.retainer_started_on ?? start;
  const period = periodFor(anchor, start, cycle);
  const label = periodLabel(period.start, period.end);

  // A retainer ended with notice keeps billing up to its last day and not a
  // period beyond it.
  if (project.retainer_ended_on && period.start > project.retainer_ended_on) {
    // Closed only once the last day has actually passed: drafting early must
    // not cut short a retainer that still has days to run.
    if (project.retainer_ended_on < todayIso()) {
      await supabase.from("projects").update({ retainer_status: "ended", status: "completed" }).eq("id", project.id);
    }
    return { ok: false, reason: "not_billable", message: `This retainer's last day is ${formatDate(project.retainer_ended_on)}, so there is nothing further to invoice.` };
  }

  const dueDate = addDays(todayIso() > period.start ? todayIso() : period.start, project.retainer_due_days ?? 7);

  const { data: invoice, error } = await insertNumberedInvoice<Raised>(supabase, {
      client_id: project.client_id,
      project_id: project.id,
      items: [{ description: `${project.name}: ${label}`, qty: 1, unit_price: amount, total: amount }],
      subtotal: amount,
      tax: 0,
      total: amount,
      status: "draft",
      due_date: dueDate,
      notes: project.retainer_scope ? `Covers: ${project.retainer_scope}` : null,
      retainer_period_start: period.start,
      retainer_period_end: period.end,
    }, "id, invoice_number, total, due_date");

  const alreadyBilled = error?.code === DUPLICATE && !isInvoiceNumberClash(error);
  if (error && !alreadyBilled) return { ok: false, reason: "error", message: error.message };

  await supabase.from("projects").update({ retainer_next_billing_date: period.next }).eq("id", project.id);

  if (alreadyBilled || !invoice) {
    return { ok: false, reason: "already_billed", message: `${label} has already been invoiced.` };
  }
  return { ok: true, invoice, period: { start: period.start, end: period.end }, nextBillingDate: period.next };
}

// ─── Subscription renewal invoices ───────────────────────────────────────────

export type BillableSubscription = {
  id: string;
  name: string;
  client_id: string | null;
  amount: number | null;
  currency: string | null;
  billing_cycle: string;
  next_renewal_date: string;
  ownership: string | null;
};

export const BILLABLE_SUBSCRIPTION_COLUMNS =
  "id, name, client_id, amount, currency, billing_cycle, next_renewal_date, ownership";

/** How far ahead of a renewal its invoice is drafted, so the client can pay before we do. */
export const SUBSCRIPTION_INVOICE_LEAD_DAYS = RENEWAL_ALERT_DAYS;

/**
 * Raises the draft invoice that recovers a renewal we pay on a client's
 * behalf. One invoice per renewal date, enforced by the database.
 */
export async function raiseSubscriptionInvoice(supabase: Db, sub: BillableSubscription): Promise<RaiseResult> {
  if (!sub.client_id) return { ok: false, reason: "not_billable", message: "This subscription is not linked to a client." };
  if (sub.ownership === "client_managed") {
    return { ok: false, reason: "not_billable", message: "The client pays this provider directly, so there is nothing for us to invoice." };
  }
  const amount = Number(sub.amount ?? 0);
  if (!(amount > 0)) return { ok: false, reason: "not_billable", message: "No amount is set on this subscription." };
  if (sub.currency && sub.currency !== "KES") {
    // Invoices are in KES. Converting silently would put a made-up rate on a client's bill.
    return { ok: false, reason: "not_billable", message: `This subscription is priced in ${sub.currency}. Raise its invoice by hand with the KES amount you are charging.` };
  }

  const renewal = sub.next_renewal_date.slice(0, 10);
  const cycleNote = sub.billing_cycle === "monthly" ? "1 month" : sub.billing_cycle === "yearly" ? "1 year" : "one-off";

  const { data: invoice, error } = await insertNumberedInvoice<Raised>(supabase, {
      client_id: sub.client_id,
      items: [{ description: `${sub.name}: renewal from ${formatDate(renewal)} (${cycleNote})`, qty: 1, unit_price: amount, total: amount }],
      subtotal: amount,
      tax: 0,
      total: amount,
      status: "draft",
      // Due on the renewal date: the point of invoicing ahead is to be paid before we pay.
      due_date: renewal < todayIso() ? todayIso() : renewal,
      subscription_id: sub.id,
      subscription_renewal_date: renewal,
    }, "id, invoice_number, total, due_date");

  if (error?.code === DUPLICATE && !isInvoiceNumberClash(error)) {
    return { ok: false, reason: "already_billed", message: `The ${formatDate(renewal)} renewal has already been invoiced.` };
  }
  if (error || !invoice) return { ok: false, reason: "error", message: error?.message ?? "Could not raise the invoice." };
  return { ok: true, invoice };
}
