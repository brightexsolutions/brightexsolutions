/**
 * GET /api/cron/recurring-billing
 *
 * Drafts the invoices that recur: each active retainer's next period once its
 * billing date arrives, and each client-billed subscription's renewal a
 * fortnight before it falls due.
 *
 * Drafted, not sent. A system alert and a push say what is waiting, and a
 * person sends each one from the dashboard after looking at it. That keeps the
 * reminder and overdue machinery from chasing a client for an invoice no human
 * has seen, and it is where a month with nothing to bill gets caught.
 *
 * Running it twice in a day, or after a missed day, is safe: the unique
 * indexes in migration 043 allow one invoice per period and per renewal, and a
 * retainer that is several periods behind is caught up one period per run so a
 * backlog never lands on a client as a single burst.
 *
 * Registered on cron-job.org like every other cron here. Suggested: daily.
 */
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { sendAdminPush } from "@/lib/push";
import { logSystemAction } from "@/lib/audit";
import {
  BILLABLE_SUBSCRIPTION_COLUMNS, RETAINER_PROJECT_COLUMNS, SUBSCRIPTION_INVOICE_LEAD_DAYS,
  addDays, formatDate, periodLabel, raiseRetainerInvoice, raiseSubscriptionInvoice, todayIso,
  type BillableSubscription, type RetainerProject,
} from "@/lib/retainer";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const unauthorised = verifyCronSecret(request);
  if (unauthorised) return unauthorised;

  const supabase = createAdminClient();
  const today = todayIso();
  const raised: string[] = [];
  const skipped: string[] = [];

  async function announce(invoice: { id: string; invoice_number: string; total: number }, what: string, entityLabel: string) {
    const amount = `KES ${Number(invoice.total).toLocaleString("en-KE")}`;
    raised.push(`${invoice.invoice_number}: ${what}`);
    await logSystemAction({
      action: "drafted_recurring_invoice",
      entity_type: "invoice",
      entity_id: invoice.id,
      entity_label: invoice.invoice_number,
      notes: `${entityLabel}, ${amount}. Drafted, waiting to be sent.`,
    });
    await supabase.from("system_alerts").insert({
      type: "scheduled_invoice_due",
      severity: "info",
      message: `${invoice.invoice_number} (${what}, ${amount}) is drafted and ready to send.`,
      entity_id: invoice.id,
      entity_type: "invoice",
    });
  }

  // ── Retainers ──────────────────────────────────────────────────────────────
  const { data: retainers, error: retainerError } = await supabase
    .from("projects")
    .select(RETAINER_PROJECT_COLUMNS)
    .eq("is_retainer", true)
    .eq("retainer_status", "active")
    .lte("retainer_next_billing_date", today)
    .is("deleted_at", null);
  if (retainerError) return NextResponse.json({ error: retainerError.message }, { status: 500 });

  for (const row of retainers ?? []) {
    const project = row as unknown as RetainerProject;
    const result = await raiseRetainerInvoice(supabase, project);
    if (result.ok) {
      const label = result.period ? periodLabel(result.period.start, result.period.end) : "next period";
      await announce(result.invoice, `${project.name}, ${label}`, `Retainer period ${label} for ${project.name}`);
    } else if (result.reason !== "already_billed") {
      skipped.push(`${project.name}: ${result.message}`);
    }
  }

  // Retainers ended with notice whose last day has now passed.
  const { data: closed } = await supabase
    .from("projects")
    .update({ retainer_status: "ended", status: "completed" })
    .eq("is_retainer", true)
    .eq("retainer_status", "active")
    .lt("retainer_ended_on", today)
    .select("id, name");
  for (const p of closed ?? []) {
    await logSystemAction({
      action: "updated",
      entity_type: "project",
      entity_id: p.id as string,
      entity_label: p.name as string,
      notes: "Retainer ended: its last day has passed.",
    });
  }

  // ── Subscriptions billed on to a client ────────────────────────────────────
  const { data: subs, error: subError } = await supabase
    .from("subscriptions")
    .select(BILLABLE_SUBSCRIPTION_COLUMNS)
    .eq("active", true)
    .eq("bill_client", true)
    .not("client_id", "is", null)
    .neq("billing_cycle", "one_time")
    .lte("next_renewal_date", addDays(today, SUBSCRIPTION_INVOICE_LEAD_DAYS))
    .is("deleted_at", null);
  if (subError) return NextResponse.json({ error: subError.message }, { status: 500 });

  for (const row of subs ?? []) {
    const sub = row as unknown as BillableSubscription;
    const result = await raiseSubscriptionInvoice(supabase, sub);
    if (result.ok) {
      const what = `${sub.name} renewal, ${formatDate(sub.next_renewal_date)}`;
      await announce(result.invoice, what, `Renewal of ${sub.name} due ${formatDate(sub.next_renewal_date)}`);
    } else if (result.reason !== "already_billed") {
      skipped.push(`${sub.name}: ${result.message}`);
    }
  }

  if (raised.length > 0) {
    await sendAdminPush({
      title: raised.length === 1 ? "A recurring invoice is ready to send" : `${raised.length} recurring invoices are ready to send`,
      body: raised.join(". "),
      url: "/admin/invoices",
      tag: "recurring-billing",
    });
  }

  return NextResponse.json({
    retainers_checked: retainers?.length ?? 0,
    subscriptions_checked: subs?.length ?? 0,
    raised: raised.length,
    retainers_closed: closed?.length ?? 0,
    details: raised,
    skipped,
  });
}
