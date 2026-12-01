/**
 * GET /api/admin/clients/[id]/ledger
 *
 * Everything true about one client, read from the rows themselves in a single
 * pass: their projects and retainers, every invoice and payment, the
 * subscriptions that belong to them, their documents and the correspondence.
 *
 * Nothing here is stored. The totals are sums over the same invoices and
 * payments the Invoices and Payments pages list, so the client record cannot
 * drift out of step with them: record a payment anywhere and this agrees on
 * the next read. That is the whole design, and the reason there is no
 * "client balance" column to keep in sync.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { todayIso } from "@/lib/retainer";
import { forbidUnlessRole } from "@/lib/role-guard";

type PaymentRow = { id: string; amount: number; method: string | null; reference: string | null; date: string; confirmation_sent: boolean | null; deleted_at?: string | null };
type InvoiceRow = {
  id: string; invoice_number: string | null; total: number; status: string; due_date: string | null;
  sent_at: string | null; created_at: string; project_id: string | null; items: { description: string }[] | null;
  retainer_period_start: string | null; retainer_period_end: string | null;
  subscription_id: string | null; subscription_renewal_date: string | null;
  schedule_stage: number | null; schedule_total: number | null;
  payments: PaymentRow[] | null;
};

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidUnlessRole(user); if (blocked) return blocked;

  const { id } = await params;
  const today = todayIso();

  const [clientRes, projectsRes, invoicesRes, subsRes, docsRes, commsRes] = await Promise.all([
    supabase.from("clients").select("*").eq("id", id).is("deleted_at", null).single(),
    supabase.from("projects")
      .select("id, name, type, status, budget, start_date, end_date, created_at, is_retainer, retainer_cycle, monthly_rate, retainer_status, retainer_started_on, retainer_ended_on, retainer_end_reason, retainer_next_billing_date, retainer_amount, retainer_due_days, retainer_scope, converted_from_project_id, source_document_id, consultancy_rate_history(id, monthly_rate, effective_from, notes)")
      .eq("client_id", id).is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("invoices")
      .select("id, invoice_number, total, status, due_date, sent_at, created_at, project_id, items, retainer_period_start, retainer_period_end, subscription_id, subscription_renewal_date, schedule_stage, schedule_total, payments(id, amount, method, reference, date, confirmation_sent, deleted_at)")
      .eq("client_id", id).is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("subscriptions")
      .select("id, name, provider, category, ownership, amount, currency, billing_cycle, next_renewal_date, last_paid_date, auto_renew, active, bill_client")
      .eq("client_id", id).is("deleted_at", null).order("next_renewal_date"),
    supabase.from("generated_documents")
      .select("id, type, title, reference_code, status, gated, accepted_at, accepted_by_name, sent_at, first_viewed_at, created_at, project_id")
      .eq("client_id", id).order("created_at", { ascending: false }),
    supabase.from("communications")
      .select("id, type, subject, direction, status, sent_at, invoice_id")
      .eq("client_id", id).is("deleted_at", null).order("sent_at", { ascending: false }).limit(200),
  ]);

  if (clientRes.error || !clientRes.data) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  // The retainer and subscription columns arrive with migration 043. Saying so
  // beats a blank page and a 500 nobody can read.
  const schemaError = projectsRes.error ?? invoicesRes.error ?? subsRes.error;
  if (schemaError) {
    return NextResponse.json({
      error: /column .* does not exist|retainer_|bill_client|subscription_/.test(schemaError.message)
        ? "The client record needs migration 043_retainers.sql, which has not been applied to this database yet."
        : schemaError.message,
    }, { status: 500 });
  }

  const projects = projectsRes.data ?? [];
  const projectName = new Map(projects.map((p) => [p.id as string, p.name as string]));

  // ── Invoices, each with what was paid against it ───────────────────────────
  const invoices = ((invoicesRes.data ?? []) as unknown as InvoiceRow[]).map((inv) => {
    const payments = (inv.payments ?? []).filter((p) => !p.deleted_at);
    const paid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const total = Number(inv.total);
    const live = inv.status !== "draft" && inv.status !== "cancelled";
    const balance = live ? Math.max(0, total - paid) : 0;
    const overdue = balance > 0 && (inv.status === "overdue" || (!!inv.due_date && inv.due_date < today));
    const kind: "retainer" | "subscription" | "project" | "other" =
      inv.retainer_period_start ? "retainer" : inv.subscription_id ? "subscription" : inv.project_id ? "project" : "other";
    return {
      id: inv.id, invoice_number: inv.invoice_number, total, status: inv.status, due_date: inv.due_date,
      sent_at: inv.sent_at, created_at: inv.created_at, project_id: inv.project_id,
      project_name: inv.project_id ? projectName.get(inv.project_id) ?? null : null,
      description: inv.items?.[0]?.description ?? null,
      kind, retainer_period_start: inv.retainer_period_start, retainer_period_end: inv.retainer_period_end,
      subscription_id: inv.subscription_id, subscription_renewal_date: inv.subscription_renewal_date,
      schedule_stage: inv.schedule_stage, schedule_total: inv.schedule_total,
      paid, balance, overdue, payments,
    };
  });

  const payments = invoices
    .flatMap((inv) => inv.payments.map((p) => ({
      id: p.id, amount: Number(p.amount), method: p.method, reference: p.reference, date: p.date,
      confirmation_sent: !!p.confirmation_sent, invoice_id: inv.id, invoice_number: inv.invoice_number, kind: inv.kind,
    })))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  // ── Money summary ──────────────────────────────────────────────────────────
  // "Billed" is what the client has actually been asked for: drafts are not
  // yet a claim on anyone, and cancelled invoices never were.
  const billed = invoices.filter((i) => i.status !== "draft" && i.status !== "cancelled");
  const sumBy = (rows: typeof invoices, pick: (i: (typeof invoices)[number]) => number) => rows.reduce((s, i) => s + pick(i), 0);
  const byKind = (kind: string) => {
    const rows = billed.filter((i) => i.kind === kind || (kind === "project" && i.kind === "other"));
    return { billed: sumBy(rows, (i) => i.total), paid: sumBy(rows, (i) => i.paid), outstanding: sumBy(rows, (i) => i.balance) };
  };
  const summary = {
    billed: sumBy(billed, (i) => i.total),
    paid: sumBy(invoices, (i) => i.paid),
    outstanding: sumBy(billed, (i) => i.balance),
    overdue: sumBy(billed.filter((i) => i.overdue), (i) => i.balance),
    overdue_count: billed.filter((i) => i.overdue).length,
    drafts_to_send: invoices.filter((i) => i.status === "draft").length,
    drafts_value: sumBy(invoices.filter((i) => i.status === "draft"), (i) => i.total),
    last_payment: payments[0] ?? null,
    by_kind: { project: byKind("project"), retainer: byKind("retainer"), subscription: byKind("subscription") },
  };

  // ── Retainers, each with its periods ───────────────────────────────────────
  const retainers = projects.filter((p) => p.is_retainer).map((p) => {
    const periods = invoices
      .filter((i) => i.project_id === p.id && i.retainer_period_start)
      .sort((a, b) => ((a.retainer_period_start as string) < (b.retainer_period_start as string) ? 1 : -1));
    const livePeriods = periods.filter((i) => i.status !== "draft" && i.status !== "cancelled");
    return {
      ...p,
      continues_from: p.converted_from_project_id ? projectName.get(p.converted_from_project_id as string) ?? null : null,
      periods,
      totals: {
        periods_billed: livePeriods.length,
        billed: sumBy(livePeriods, (i) => i.total),
        paid: sumBy(periods, (i) => i.paid),
        outstanding: sumBy(livePeriods, (i) => i.balance),
      },
    };
  });

  // ── Subscriptions, each with the invoice for its upcoming renewal ──────────
  const subscriptions = (subsRes.data ?? []).map((s) => {
    const renewal = String(s.next_renewal_date).slice(0, 10);
    const renewalInvoice = invoices.find((i) => i.subscription_id === s.id && i.subscription_renewal_date === renewal && i.status !== "cancelled") ?? null;
    return {
      ...s,
      days_to_renewal: Math.round((Date.parse(`${renewal}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000),
      renewal_invoice: renewalInvoice
        ? { id: renewalInvoice.id, invoice_number: renewalInvoice.invoice_number, status: renewalInvoice.status, balance: renewalInvoice.balance }
        : null,
    };
  });

  return NextResponse.json({
    data: {
      client: clientRes.data,
      summary,
      projects: projects.filter((p) => !p.is_retainer),
      retainers,
      subscriptions,
      invoices,
      payments,
      documents: docsRes.data ?? [],
      communications: commsRes.data ?? [],
    },
  });
}
