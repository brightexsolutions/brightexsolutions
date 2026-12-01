"use client";

/**
 * The full client record: one page that answers "where do we stand with this
 * client?" without visiting four others.
 *
 * It renders a single read of /api/admin/clients/[id]/ledger and reloads that
 * read after every action taken here, so the money summary, the retainer
 * periods, the subscriptions and the statement are always the same rows seen
 * from different angles, never separately maintained figures.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, Mail, Phone, RefreshCw, Send, Loader2, FileText, Wallet, AlertCircle, CheckCircle2,
  Pause, Play, CircleStop, TrendingUp, Receipt, Eye, Plus, CalendarClock, Briefcase, Globe,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatCard } from "@/components/admin/stat-card";
import { useConfirm } from "@/components/admin/confirm-dialog";
import { EmailComposer } from "@/components/admin/email-composer";
import { cn } from "@/lib/utils";

// ─── Shapes returned by the ledger ───────────────────────────────────────────

type Cycle = "monthly" | "quarterly" | "yearly";
type Money = { billed: number; paid: number; outstanding: number };

type LedgerInvoice = {
  id: string; invoice_number: string | null; total: number; status: string; due_date: string | null;
  sent_at: string | null; created_at: string; project_id: string | null; project_name: string | null;
  description: string | null; kind: "retainer" | "subscription" | "project" | "other";
  retainer_period_start: string | null; retainer_period_end: string | null;
  schedule_stage: number | null; schedule_total: number | null;
  paid: number; balance: number; overdue: boolean;
};
type LedgerPayment = {
  id: string; amount: number; method: string | null; reference: string | null; date: string;
  confirmation_sent: boolean; invoice_number: string | null; kind: string;
};
type LedgerProject = { id: string; name: string; type: string | null; status: string; budget: number | null; start_date: string | null; end_date: string | null };
type LedgerRetainer = LedgerProject & {
  retainer_cycle: Cycle | null; monthly_rate: number | null; retainer_status: "active" | "paused" | "ended" | null;
  retainer_started_on: string | null; retainer_ended_on: string | null; retainer_end_reason?: string | null; retainer_next_billing_date: string | null;
  retainer_amount: number | null; retainer_due_days: number | null; retainer_scope: string | null;
  continues_from: string | null; periods: LedgerInvoice[];
  consultancy_rate_history?: { id: string; monthly_rate: number; effective_from: string; notes: string | null }[];
  totals: Money & { periods_billed: number };
};
type LedgerSubscription = {
  id: string; name: string; provider: string | null; category: string; ownership: "internal" | "on_behalf" | "client_managed" | null;
  amount: number | null; currency: string | null; billing_cycle: string; next_renewal_date: string; active: boolean;
  bill_client: boolean | null; days_to_renewal: number;
  renewal_invoice: { id: string; invoice_number: string | null; status: string; balance: number } | null;
};
type LedgerDocument = { id: string; type: string; title: string; reference_code: string | null; status: string; accepted_at: string | null; sent_at: string | null; created_at: string; project_id: string | null };
type LedgerComm = { id: string; type: string; subject: string | null; direction: string; status: string | null; sent_at: string };
type Ledger = {
  client: { id: string; name: string; company: string | null; email: string | null; phone: string | null; classification: string; notes: string | null; last_contacted_at: string | null };
  summary: {
    billed: number; paid: number; outstanding: number; overdue: number; overdue_count: number;
    drafts_to_send: number; drafts_value: number; last_payment: LedgerPayment | null;
    by_kind: { project: Money; retainer: Money; subscription: Money };
  };
  projects: LedgerProject[]; retainers: LedgerRetainer[]; subscriptions: LedgerSubscription[];
  invoices: LedgerInvoice[]; payments: LedgerPayment[]; documents: LedgerDocument[]; communications: LedgerComm[];
};

// ─── Formatting ──────────────────────────────────────────────────────────────

const kes = (n: number | null | undefined) => `KES ${Number(n ?? 0).toLocaleString("en-KE")}`;
const day = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "-";
const todayIso = () => new Date().toISOString().slice(0, 10);

function periodLabel(start: string | null, end: string | null): string {
  if (!start || !end) return "-";
  const s = new Date(`${start}T00:00:00Z`);
  const next = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  if (s.getUTCDate() === 1 && next === end) return s.toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "UTC" });
  return `${day(start)} to ${day(end)}`;
}

const CYCLE_UNIT: Record<Cycle, string> = { monthly: "month", quarterly: "quarter", yearly: "year" };
const CYCLE_CHOICE: Record<Cycle, string> = { monthly: "Every month", quarterly: "Every quarter", yearly: "Every year" };
const CYCLE_MONTHS: Record<Cycle, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** An invoice's state in plain words. A draft is called out as not sent, because that is the one state that needs us. */
function invoiceState(inv: Pick<LedgerInvoice, "status" | "overdue" | "balance" | "paid">): { label: string; cls: string } {
  if (inv.status === "cancelled") return { label: "Cancelled", cls: "bg-muted text-muted-foreground" };
  if (inv.status === "draft") return { label: "Draft, not sent", cls: "bg-amber-400/10 text-amber-700 dark:text-amber-400" };
  if (inv.status === "paid" || (inv.balance === 0 && inv.paid > 0)) return { label: "Paid", cls: "bg-emerald-400/10 text-emerald-700 dark:text-emerald-400" };
  if (inv.overdue) return { label: "Overdue", cls: "bg-red-400/10 text-red-600 dark:text-red-400" };
  if (inv.paid > 0) return { label: "Part paid", cls: "bg-blue-400/10 text-blue-600 dark:text-blue-400" };
  return { label: "Sent, unpaid", cls: "bg-blue-400/10 text-blue-600 dark:text-blue-400" };
}

const KIND_LABEL: Record<LedgerInvoice["kind"], string> = { retainer: "Retainer", subscription: "Subscription", project: "Project", other: "Other" };
const OWNERSHIP_LABEL: Record<string, string> = { internal: "Ours", on_behalf: "We pay for the client", client_managed: "Client pays provider" };

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap", className)}>{children}</span>;
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

const TABS = ["overview", "retainer", "billing", "subscriptions", "documents", "communications"] as const;
type Tab = (typeof TABS)[number];

// ─── Page ────────────────────────────────────────────────────────────────────

export function ClientRecord({ clientId }: { clientId: string }) {
  const confirm = useConfirm();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [rateTarget, setRateTarget] = useState<LedgerRetainer | null>(null);
  const [endTarget, setEndTarget] = useState<LedgerRetainer | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/clients/${clientId}/ledger`);
    const json = await res.json().catch(() => ({}));
    if (res.ok) { setLedger(json.data); setLoadError(""); }
    else setLoadError(json.error ?? "Could not load this client.");
    setLoading(false);
  }, [clientId]);

  useEffect(() => { load(); }, [load]);

  /** Runs one action, reports how it went, and re-reads the ledger so every panel agrees. */
  async function act(key: string, url: string, init: RequestInit, okText: string) {
    setBusy(key);
    setNotice(null);
    try {
      const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setNotice({ tone: "error", text: json.error ?? "That did not work." }); return false; }
      setNotice({ tone: "ok", text: okText });
      await load();
      return true;
    } catch {
      setNotice({ tone: "error", text: "Network error." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function sendInvoice(inv: LedgerInvoice) {
    if (!ledger?.client.email) { setNotice({ tone: "error", text: "This client has no email address." }); return; }
    const resend = inv.status !== "draft";
    if (!await confirm({ message: `${resend ? "Resend" : "Send"} ${inv.invoice_number} (${kes(inv.total)}) to ${ledger.client.email}?` })) return;
    await act(`send-${inv.id}`, `/api/admin/invoices/${inv.id}/send`, { method: "POST" }, `${inv.invoice_number} sent to ${ledger.client.email}.`);
  }

  async function retainerAction(r: LedgerRetainer, action: "pause" | "resume") {
    const reopening = r.retainer_status === "ended";
    const withdrawing = r.retainer_status === "active" && !!r.retainer_ended_on;
    const prompt = action === "pause"
      ? `Pause billing for ${r.name}? No further invoices are drafted until you resume it. Invoices already raised are unaffected.`
      : reopening
        ? `Reopen ${r.name}? It becomes active again and its next period starts today unless you set another date. The client is not emailed.`
        : withdrawing
          ? `Keep ${r.name} running? Its end date of ${day(r.retainer_ended_on)} is removed and billing carries on as before.`
          : `Resume billing for ${r.name}? The next period starts today unless you set another date.`;
    if (!await confirm({ message: prompt })) return;
    await act(`${action}-${r.id}`, `/api/admin/retainers/${r.id}`, { method: "PATCH", body: JSON.stringify({ action }) },
      action === "pause" ? "Billing paused." : reopening ? "Retainer reopened." : withdrawing ? "End date removed. The retainer carries on." : "Billing resumed.");
  }

  if (loading) {
    return <div className="flex items-center justify-center py-32"><Loader2 size={24} className="animate-spin text-muted-foreground" /></div>;
  }
  if (!ledger) {
    return (
      <div className="space-y-4">
        <Link href="/admin/clients" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={14} />Clients</Link>
        <Card className="p-6"><p className="text-sm text-red-500 flex items-start gap-2"><AlertCircle size={15} className="mt-0.5 shrink-0" />{loadError}</p></Card>
      </div>
    );
  }

  const { client, summary, retainers, projects, subscriptions, invoices, payments, documents, communications } = ledger;
  const liveRetainers = retainers.filter((r) => r.retainer_status !== "ended");
  const drafts = invoices.filter((i) => i.status === "draft");
  const tabLabel: Record<Tab, string> = {
    overview: "Overview",
    retainer: `Retainer${retainers.length ? ` (${retainers.length})` : ""}`,
    billing: `Invoices & payments (${invoices.length})`,
    subscriptions: `Subscriptions (${subscriptions.length})`,
    documents: `Documents (${documents.length})`,
    communications: `Communications (${communications.length})`,
  };

  const invoiceRow = (inv: LedgerInvoice, showKind = true) => {
    const state = invoiceState(inv);
    return (
      <tr key={inv.id} className="border-t border-border/60">
        <td className="py-2.5 pr-3 align-top">
          <p className="text-sm font-medium text-foreground whitespace-nowrap">{inv.invoice_number}</p>
          <p className="text-[11px] text-muted-foreground">{day(inv.created_at)}</p>
        </td>
        <td className="py-2.5 pr-3 align-top">
          <p className="text-sm text-foreground">
            {inv.kind === "retainer" ? periodLabel(inv.retainer_period_start, inv.retainer_period_end) : inv.description ?? "-"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {showKind && `${KIND_LABEL[inv.kind]}${inv.project_name ? ` · ${inv.project_name}` : ""}`}
            {inv.schedule_stage ? ` · stage ${inv.schedule_stage} of ${inv.schedule_total}` : ""}
            {inv.due_date ? `${showKind ? " · " : ""}due ${day(inv.due_date)}` : ""}
          </p>
        </td>
        <td className="py-2.5 pr-3 align-top text-right text-sm tabular-nums whitespace-nowrap">{kes(inv.total)}</td>
        <td className="py-2.5 pr-3 align-top text-right text-sm tabular-nums whitespace-nowrap text-muted-foreground">{inv.paid ? kes(inv.paid) : "-"}</td>
        <td className="py-2.5 pr-3 align-top text-right text-sm tabular-nums whitespace-nowrap font-medium">{inv.balance ? kes(inv.balance) : "-"}</td>
        <td className="py-2.5 pr-3 align-top"><Pill className={state.cls}>{state.label}</Pill></td>
        <td className="py-2.5 align-top text-right">
          {inv.status !== "paid" && inv.status !== "cancelled" && (
            <button
              onClick={() => sendInvoice(inv)}
              disabled={busy === `send-${inv.id}`}
              className={cn("inline-flex items-center gap-1 text-xs font-medium disabled:opacity-50 whitespace-nowrap",
                inv.status === "draft" ? "text-brand-navy dark:text-brand-gold hover:underline" : "text-muted-foreground hover:text-foreground")}
            >
              {busy === `send-${inv.id}` ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
              {inv.status === "draft" ? "Send" : "Resend"}
            </button>
          )}
        </td>
      </tr>
    );
  };

  const invoiceTable = (rows: LedgerInvoice[], showKind = true) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
            <th className="pb-2 pr-3 font-medium">Invoice</th>
            <th className="pb-2 pr-3 font-medium">{showKind ? "For" : "Period"}</th>
            <th className="pb-2 pr-3 font-medium text-right">Amount</th>
            <th className="pb-2 pr-3 font-medium text-right">Paid</th>
            <th className="pb-2 pr-3 font-medium text-right">Balance</th>
            <th className="pb-2 pr-3 font-medium">Status</th>
            <th className="pb-2" />
          </tr>
        </thead>
        <tbody>{rows.map((inv) => invoiceRow(inv, showKind))}</tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Link href="/admin/clients" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={14} />Clients
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-foreground">{client.company?.trim() || client.name}</h1>
              <Pill className="bg-brand-gold/10 text-amber-800 dark:text-brand-gold capitalize">{client.classification}</Pill>
              {liveRetainers.some((r) => r.retainer_status === "active") && (
                <Pill className="bg-emerald-400/10 text-emerald-700 dark:text-emerald-400"><RefreshCw size={10} />On retainer</Pill>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {client.company?.trim() && client.company.trim() !== client.name && <span>{client.name}</span>}
              {client.email && <span className="inline-flex items-center gap-1.5"><Mail size={12} />{client.email}</span>}
              {client.phone && <span className="inline-flex items-center gap-1.5"><Phone size={12} />{client.phone}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {client.email && (
              <Button variant="outline" onClick={() => setComposerOpen(true)}><Mail size={14} />Email client</Button>
            )}
            <Button onClick={() => setStartOpen(true)} className="bg-brand-gold text-brand-navy hover:bg-brand-gold-hover">
              <RefreshCw size={14} />{retainers.length ? "Add a retainer" : "Move to retainer"}
            </Button>
          </div>
        </div>
      </div>

      {notice && (
        <div className={cn("flex items-start gap-2 rounded-lg border px-4 py-3 text-sm",
          notice.tone === "ok" ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400" : "border-red-500/30 bg-red-500/5 text-red-600 dark:text-red-400")}>
          {notice.tone === "ok" ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <AlertCircle size={15} className="mt-0.5 shrink-0" />}
          {notice.text}
        </div>
      )}

      {/* Money summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Billed" value={kes(summary.billed)} icon={FileText} sub={`${invoices.length - drafts.length} invoice${invoices.length - drafts.length === 1 ? "" : "s"} sent`} accent={{ bg: "bg-blue-400/10", text: "text-blue-400" }} />
        <StatCard title="Paid" value={kes(summary.paid)} icon={Wallet} sub={summary.last_payment ? `Last on ${day(summary.last_payment.date)}` : "No payments yet"} accent={{ bg: "bg-emerald-400/10", text: "text-emerald-400" }} />
        <StatCard title="Outstanding" value={kes(summary.outstanding)} icon={Receipt} featured={summary.outstanding > 0} sub={summary.overdue > 0 ? `${kes(summary.overdue)} overdue` : "Nothing overdue"} />
        <StatCard title="Drafts to send" value={summary.drafts_to_send} icon={Send} sub={summary.drafts_to_send ? kes(summary.drafts_value) : "All invoices sent"} accent={{ bg: "bg-amber-400/10", text: "text-amber-400" }} />
      </div>

      {/* Tabs */}
      <div className="flex gap-5 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={cn("py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors",
              tab === t ? "border-brand-gold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {tabLabel[t]}
          </button>
        ))}
      </div>

      {/* ── Overview ─────────────────────────────────────────────────────── */}
      {tab === "overview" && drafts.length > 0 && (
        <Card className="p-5">
          <SectionTitle>Waiting on us: drafted, not sent</SectionTitle>
          {invoiceTable(drafts)}
        </Card>
      )}
      {tab === "overview" && (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">

            <Card className="p-5">
              <SectionTitle action={<button onClick={() => setTab("retainer")} className="text-xs text-muted-foreground hover:text-brand-gold">Open</button>}>Retainer</SectionTitle>
              {liveRetainers.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    {projects.length
                      ? "Not on a retainer. If they are staying on after the build, move them to one and each period is invoiced for you."
                      : "Not on a retainer."}
                  </p>
                  <Button variant="outline" onClick={() => setStartOpen(true)}><RefreshCw size={14} />Move to retainer</Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {liveRetainers.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-foreground">{r.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {kes(r.retainer_amount)} per {CYCLE_UNIT[r.retainer_cycle ?? "monthly"]}
                          {r.retainer_status === "paused" ? " · billing paused" : r.retainer_next_billing_date ? ` · next invoice ${day(r.retainer_next_billing_date)}` : " · no next billing date set"}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {r.totals.periods_billed} period{r.totals.periods_billed === 1 ? "" : "s"} billed · {kes(r.totals.outstanding)} outstanding
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle>Where the money has come from</SectionTitle>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="pb-2 font-medium" /><th className="pb-2 font-medium text-right">Billed</th>
                      <th className="pb-2 font-medium text-right">Paid</th><th className="pb-2 font-medium text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {([["One-time projects", summary.by_kind.project], ["Retainer", summary.by_kind.retainer], ["Subscriptions", summary.by_kind.subscription]] as const).map(([label, m]) => (
                      <tr key={label} className="border-t border-border/60">
                        <td className="py-2 text-foreground">{label}</td>
                        <td className="py-2 text-right tabular-nums">{kes(m.billed)}</td>
                        <td className="py-2 text-right tabular-nums text-muted-foreground">{kes(m.paid)}</td>
                        <td className="py-2 text-right tabular-nums font-medium">{kes(m.outstanding)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="p-5">
              <SectionTitle>Projects</SectionTitle>
              {projects.length === 0 ? <p className="text-sm text-muted-foreground">No one-time projects.</p> : (
                <div className="divide-y divide-border/60">
                  {projects.map((p) => (
                    <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Briefcase size={13} className="text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
                          <p className="text-[11px] text-muted-foreground">{p.type ?? "Project"}{p.end_date ? ` · ${day(p.end_date)}` : ""}{p.budget ? ` · ${kes(p.budget)}` : ""}</p>
                        </div>
                      </div>
                      <Pill className="bg-muted text-muted-foreground capitalize">{p.status}</Pill>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="p-5">
              <SectionTitle action={<button onClick={() => setTab("subscriptions")} className="text-xs text-muted-foreground hover:text-brand-gold">Open</button>}>Renewals</SectionTitle>
              {subscriptions.filter((s) => s.active).length === 0 ? <p className="text-sm text-muted-foreground">No subscriptions linked to this client.</p> : (
                <div className="space-y-2.5">
                  {subscriptions.filter((s) => s.active).slice(0, 5).map((s) => (
                    <div key={s.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm text-foreground truncate">{s.name}</p>
                        <p className="text-[11px] text-muted-foreground">{s.currency ?? "KES"} {Number(s.amount ?? 0).toLocaleString("en-KE")} · {s.billing_cycle.replace("_", " ")}</p>
                      </div>
                      <span className={cn("text-xs whitespace-nowrap", s.days_to_renewal < 0 ? "text-red-500" : s.days_to_renewal <= 14 ? "text-amber-600" : "text-muted-foreground")}>
                        {s.days_to_renewal < 0 ? `${-s.days_to_renewal}d overdue` : `in ${s.days_to_renewal}d`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle action={<button onClick={() => setTab("communications")} className="text-xs text-muted-foreground hover:text-brand-gold">All</button>}>Recent communications</SectionTitle>
              {communications.length === 0 ? <p className="text-sm text-muted-foreground">Nothing on record yet.</p> : (
                <div className="space-y-2.5">
                  {communications.slice(0, 6).map((c) => (
                    <div key={c.id} className="flex items-start gap-2">
                      <span className={cn("w-1.5 h-1.5 rounded-full mt-1.5 shrink-0", c.direction === "out" ? "bg-brand-gold" : "bg-emerald-500")} />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">{c.subject ?? c.type}</p>
                        <p className="text-[11px] text-muted-foreground">{day(c.sent_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {client.notes && (
              <Card className="p-5"><SectionTitle>Notes</SectionTitle><p className="text-sm text-muted-foreground whitespace-pre-wrap">{client.notes}</p></Card>
            )}
          </div>
        </div>
      )}

      {/* ── Retainer ─────────────────────────────────────────────────────── */}
      {tab === "retainer" && (
        <div className="space-y-6">
          {retainers.length === 0 && (
            <Card className="p-8 text-center">
              <RefreshCw size={22} className="mx-auto text-muted-foreground" />
              <p className="mt-3 text-sm font-medium text-foreground">This client is not on a retainer</p>
              <p className="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
                Moving them to one records the fee, the cycle and what it covers, then drafts an invoice for you at the start of every period.
              </p>
              <Button onClick={() => setStartOpen(true)} className="mt-4 bg-brand-gold text-brand-navy hover:bg-brand-gold-hover"><RefreshCw size={14} />Move to retainer</Button>
            </Card>
          )}

          {retainers.map((r) => {
            const cycle = r.retainer_cycle ?? "monthly";
            const status = r.retainer_status ?? "active";
            const ending = status !== "ended" && !!r.retainer_ended_on;
            return (
              <Card key={r.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-foreground">{r.name}</h2>
                      <Pill className={status === "ended" ? "bg-muted text-muted-foreground" : ending || status === "paused" ? "bg-amber-400/10 text-amber-700 dark:text-amber-400" : "bg-emerald-400/10 text-emerald-700 dark:text-emerald-400"}>
                        {status === "ended" ? `Ended ${day(r.retainer_ended_on)}` : ending ? `Ending ${day(r.retainer_ended_on)}` : status === "paused" ? "Billing paused" : "Active"}
                      </Pill>
                    </div>
                    {r.continues_from && <p className="mt-1 text-xs text-muted-foreground">Continues from the one-time project “{r.continues_from}”.</p>}
                  </div>
                  {status !== "ended" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" disabled={busy === `bill-${r.id}` || status === "paused"}
                        title={status === "paused" ? "Resume billing first" : "Draft the next period's invoice now instead of waiting for its billing date"}
                        onClick={() => act(`bill-${r.id}`, `/api/admin/retainers/${r.id}/bill`, { method: "POST" }, "Next period drafted. Review it below and send it when ready.")}>
                        {busy === `bill-${r.id}` ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}Draft next invoice
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setRateTarget(r)}><TrendingUp size={13} />Change terms</Button>
                      {status === "active"
                        ? <Button variant="outline" size="sm" onClick={() => retainerAction(r, "pause")} title="Stop drafting invoices for a while without ending the retainer"><Pause size={13} />Pause billing</Button>
                        : <Button variant="outline" size="sm" onClick={() => retainerAction(r, "resume")}><Play size={13} />Resume billing</Button>}
                      {!ending && (
                        <Button variant="outline" size="sm" onClick={() => setEndTarget(r)}
                          className="border-red-500/40 text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400">
                          <CircleStop size={13} />End retainer
                        </Button>
                      )}
                    </div>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => retainerAction(r, "resume")}><Play size={13} />Reopen retainer</Button>
                  )}
                </div>

                {ending && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3">
                    <p className="text-sm text-amber-800 dark:text-amber-300">
                      This retainer ends on <strong>{day(r.retainer_ended_on)}</strong>. It bills as normal until then, and no period starting after that date is invoiced.
                      {r.retainer_end_reason ? ` Reason: ${r.retainer_end_reason}` : ""}
                    </p>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => setEndTarget(r)}>Change end date</Button>
                      <Button variant="outline" size="sm" onClick={() => retainerAction(r, "resume")}>Keep it running</Button>
                    </div>
                  </div>
                )}
                {status === "ended" && (
                  <p className="mt-4 rounded-lg bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
                    Ended with {day(r.retainer_ended_on)} as its last day. No further invoices are drafted. Invoices already sent stay payable.
                    {r.retainer_end_reason ? ` Reason: ${r.retainer_end_reason}` : ""}
                  </p>
                )}

                <dl className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4">
                  {[
                    ["Fee", `${kes(r.retainer_amount)} per ${CYCLE_UNIT[cycle]}`],
                    ["Started", day(r.retainer_started_on)],
                    ["Next invoice", status !== "active" ? "-" : !r.retainer_next_billing_date ? "Not set" : r.retainer_ended_on && r.retainer_next_billing_date > r.retainer_ended_on ? "None, ends first" : day(r.retainer_next_billing_date)],
                    ["Payment terms", `${r.retainer_due_days ?? 7} days`],
                    ["Periods billed", String(r.totals.periods_billed)],
                    ["Billed", kes(r.totals.billed)],
                    ["Paid", kes(r.totals.paid)],
                    ["Outstanding", kes(r.totals.outstanding)],
                  ].map(([k, v]) => (
                    <div key={k}><dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm font-medium text-foreground">{v}</dd></div>
                  ))}
                </dl>

                {status === "active" && !r.retainer_next_billing_date && (
                  <p className="mt-4 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    No next billing date is set, so nothing will be invoiced. Set one under Change terms.
                  </p>
                )}

                {r.retainer_scope && (
                  <div className="mt-5">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">What it covers</p>
                    <p className="mt-1 text-sm text-foreground whitespace-pre-wrap">{r.retainer_scope}</p>
                  </div>
                )}

                <div className="mt-6">
                  <SectionTitle>Billing periods</SectionTitle>
                  {r.periods.length === 0
                    ? <p className="text-sm text-muted-foreground">No period has been invoiced yet.</p>
                    : invoiceTable(r.periods, false)}
                </div>

                {(r.consultancy_rate_history?.length ?? 0) > 1 && (
                  <div className="mt-6">
                    <SectionTitle>Rate history</SectionTitle>
                    <div className="space-y-1.5">
                      {[...(r.consultancy_rate_history ?? [])].sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1)).map((h) => (
                        <p key={h.id} className="text-sm text-muted-foreground">
                          <span className="text-foreground font-medium">{kes(h.monthly_rate)} a month</span> from {day(h.effective_from)}{h.notes ? ` · ${h.notes}` : ""}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Invoices & payments ──────────────────────────────────────────── */}
      {tab === "billing" && (
        <div className="space-y-6">
          <Card className="p-5">
            <SectionTitle action={<Link href={`/admin/invoices?client_id=${client.id}`} className="text-xs text-muted-foreground hover:text-brand-gold">Open in Invoices</Link>}>Statement</SectionTitle>
            {invoices.length === 0 ? <p className="text-sm text-muted-foreground">No invoices yet.</p> : invoiceTable(invoices)}
          </Card>
          <Card className="p-5">
            <SectionTitle action={<Link href="/admin/payments" className="text-xs text-muted-foreground hover:text-brand-gold">Record a payment</Link>}>Payment history</SectionTitle>
            {payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded yet.</p> : (
              <div className="divide-y divide-border/60">
                {payments.map((p) => (
                  <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-foreground tabular-nums">{kes(p.amount)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {day(p.date)} · {(p.method ?? "other").toUpperCase()}{p.reference ? ` · ${p.reference}` : ""} · against {p.invoice_number}
                      </p>
                    </div>
                    <Pill className={p.confirmation_sent ? "bg-emerald-400/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}>
                      {p.confirmation_sent ? "Receipt sent" : "No receipt sent"}
                    </Pill>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ── Subscriptions ────────────────────────────────────────────────── */}
      {tab === "subscriptions" && (
        <Card className="p-5">
          <SectionTitle action={<Link href="/admin/subscriptions" className="text-xs text-muted-foreground hover:text-brand-gold">Manage subscriptions</Link>}>Subscriptions that belong to this client</SectionTitle>
          {subscriptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">None linked. Link a domain or hosting plan to this client from Subscriptions and it appears here with its renewals.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {subscriptions.map((s) => {
                const canBill = s.ownership !== "client_managed" && s.active;
                return (
                  <div key={s.id} className="py-4 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Globe size={13} className="text-muted-foreground" />
                        <p className="text-sm font-medium text-foreground">{s.name}</p>
                        <Pill className="bg-muted text-muted-foreground">{OWNERSHIP_LABEL[s.ownership ?? "internal"]}</Pill>
                        {!s.active && <Pill className="bg-muted text-muted-foreground">Inactive</Pill>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {s.provider ? `${s.provider} · ` : ""}{s.currency ?? "KES"} {Number(s.amount ?? 0).toLocaleString("en-KE")} {s.billing_cycle.replace("_", " ")}
                      </p>
                      <p className={cn("mt-1 text-xs inline-flex items-center gap-1.5", s.days_to_renewal < 0 ? "text-red-500" : s.days_to_renewal <= 14 ? "text-amber-600" : "text-muted-foreground")}>
                        <CalendarClock size={12} />Renews {day(s.next_renewal_date)} ({s.days_to_renewal < 0 ? `${-s.days_to_renewal} days overdue` : `in ${s.days_to_renewal} days`})
                      </p>
                      {canBill && (
                        <label className="mt-2.5 flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                          <input type="checkbox" className="mt-0.5 accent-brand-gold" checked={!!s.bill_client} disabled={busy === `auto-${s.id}`}
                            onChange={(e) => act(`auto-${s.id}`, `/api/admin/subscriptions/${s.id}`, { method: "PATCH", body: JSON.stringify({ bill_client: e.target.checked }) },
                              e.target.checked ? `A renewal invoice for ${s.name} will be drafted 14 days before each renewal.` : `${s.name} will no longer be invoiced automatically.`)} />
                          <span>Draft an invoice to the client 14 days before each renewal. Leave off if their retainer already covers it.</span>
                        </label>
                      )}
                    </div>
                    <div className="text-right">
                      {s.renewal_invoice ? (
                        <>
                          <p className="text-xs text-muted-foreground">This renewal</p>
                          <p className="text-sm font-medium text-foreground">{s.renewal_invoice.invoice_number}</p>
                          <Pill className={invoiceState({ status: s.renewal_invoice.status, balance: s.renewal_invoice.balance, overdue: false, paid: s.renewal_invoice.status === "paid" ? 1 : 0 }).cls}>
                            {invoiceState({ status: s.renewal_invoice.status, balance: s.renewal_invoice.balance, overdue: false, paid: s.renewal_invoice.status === "paid" ? 1 : 0 }).label}
                          </Pill>
                        </>
                      ) : canBill ? (
                        <Button variant="outline" size="sm" disabled={busy === `subinv-${s.id}`}
                          onClick={() => act(`subinv-${s.id}`, `/api/admin/subscriptions/${s.id}/invoice`, { method: "POST" }, `Renewal invoice for ${s.name} drafted. Send it from Invoices & payments.`)}>
                          {busy === `subinv-${s.id}` ? <Loader2 size={13} className="animate-spin" /> : <Receipt size={13} />}Invoice this renewal
                        </Button>
                      ) : (
                        <p className="text-xs text-muted-foreground max-w-[14rem]">The client pays the provider directly, so there is nothing for us to invoice.</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* ── Documents ────────────────────────────────────────────────────── */}
      {tab === "documents" && (
        <Card className="p-5">
          <SectionTitle action={<Link href="/admin/documents" className="text-xs text-muted-foreground hover:text-brand-gold">Open Documents</Link>}>Proposals, agreements and other documents</SectionTitle>
          {documents.length === 0 ? <p className="text-sm text-muted-foreground">No documents for this client yet.</p> : (
            <div className="divide-y divide-border/60">
              {documents.map((d) => (
                <div key={d.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{d.title}</p>
                    <p className="text-[11px] text-muted-foreground capitalize">{d.type} · {d.reference_code ?? "no reference"} · {day(d.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Pill className={d.accepted_at ? "bg-emerald-400/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}>
                      {d.accepted_at ? `${d.type === "agreement" ? "Signed" : "Accepted"} ${day(d.accepted_at)}` : d.sent_at ? `Sent ${day(d.sent_at)}` : "Draft, not sent"}
                    </Pill>
                    <a href={`/api/admin/documents/${d.id}/view`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"><Eye size={12} />View</a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ── Communications ───────────────────────────────────────────────── */}
      {tab === "communications" && (
        <Card className="p-5">
          <SectionTitle action={client.email ? <button onClick={() => setComposerOpen(true)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-brand-gold"><Send size={11} />Compose</button> : undefined}>
            Everything sent to and received from this client
          </SectionTitle>
          {communications.length === 0 ? <p className="text-sm text-muted-foreground">Nothing on record yet.</p> : (
            <div className="divide-y divide-border/60">
              {communications.map((c) => (
                <div key={c.id} className="py-2.5 flex items-start gap-3">
                  <span className={cn("w-2 h-2 rounded-full mt-1.5 shrink-0", c.direction === "out" ? "bg-brand-gold" : "bg-emerald-500")} />
                  <div className="min-w-0">
                    <p className="text-sm text-foreground">{c.subject ?? c.type}</p>
                    <p className="text-[11px] text-muted-foreground capitalize">{c.type} · {c.direction === "out" ? "from us" : "from client"}{c.status ? ` · ${c.status}` : ""} · {day(c.sent_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <StartRetainerDialog
        key={startOpen ? "open" : "closed"}
        open={startOpen}
        onClose={() => setStartOpen(false)}
        ledger={ledger}
        onStarted={async (text) => { setStartOpen(false); setNotice({ tone: "ok", text }); setTab("retainer"); await load(); }}
      />

      <RetainerTermsDialog
        key={rateTarget?.id ?? "none"}
        retainer={rateTarget}
        onClose={() => setRateTarget(null)}
        onSaved={async () => { setRateTarget(null); setNotice({ tone: "ok", text: "Retainer terms updated. They apply from the next invoice drafted." }); await load(); }}
      />

      <EndRetainerDialog
        key={endTarget?.id ?? "no-end"}
        retainer={endTarget}
        clientEmail={client.email}
        onClose={() => setEndTarget(null)}
        onEnded={async (text) => { setEndTarget(null); setNotice({ tone: "ok", text }); await load(); }}
      />

      <EmailComposer
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        recipient={client.email ? { clientId: client.id, name: client.name, email: client.email } : null}
        onSent={() => { load(); }}
      />
    </div>
  );
}

// ─── Move to retainer ────────────────────────────────────────────────────────

function StartRetainerDialog({ open, onClose, ledger, onStarted }: {
  open: boolean; onClose: () => void; ledger: Ledger; onStarted: (message: string) => void;
}) {
  const { client, projects, documents } = ledger;
  const agreements = documents.filter((d) => d.type === "agreement");
  // The project they are most likely carrying on from: the latest one finished.
  const suggested = projects.find((p) => p.status === "completed" || p.status === "live") ?? projects[0];

  const blank = useCallback(() => ({
    from_project_id: suggested?.id ?? "none",
    name: suggested ? `${suggested.name}: support and maintenance` : `${client.company?.trim() || client.name}: retainer`,
    monthly_rate: "",
    cycle: "monthly" as Cycle,
    start_date: todayIso(),
    due_days: "7",
    scope: "",
    source_document_id: "none",
    raise_first_invoice: true,
    notify_client: false,
  }), [suggested, client.company, client.name]);

  // Remounted each time it opens (see the key at the call site), so the form
  // always starts from the current suggestion rather than the last attempt.
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => setForm((f) => ({ ...f, [k]: v }));
  const rate = Number(form.monthly_rate) || 0;
  const perPeriod = rate * CYCLE_MONTHS[form.cycle];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/clients/${client.id}/retainer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          monthly_rate: rate,
          cycle: form.cycle,
          start_date: form.start_date,
          due_days: Number(form.due_days) || 0,
          scope: form.scope || undefined,
          from_project_id: form.from_project_id === "none" ? undefined : form.from_project_id,
          source_document_id: form.source_document_id === "none" ? undefined : form.source_document_id,
          raise_first_invoice: form.raise_first_invoice,
          notify_client: form.notify_client,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Could not start the retainer."); return; }
      const d = json.data as { first_invoice: { invoice_number: string } | null; invoice_note: string | null; emailed: boolean };
      onStarted([
        `${form.name} is now running.`,
        d.first_invoice ? `${d.first_invoice.invoice_number} is drafted for the first period: review and send it below.` : d.invoice_note ?? "",
        form.notify_client ? (d.emailed ? "The client has been emailed a confirmation." : "The confirmation email could not be sent.") : "",
      ].filter(Boolean).join(" "));
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Move {client.company?.trim() || client.name} to a retainer</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4 mt-2">
          {projects.length > 0 && (
            <div className="space-y-1.5">
              <Label>Continuing from</Label>
              <Select value={form.from_project_id} onValueChange={(v) => v && set("from_project_id", v)}>
                <SelectTrigger><SelectValue>{projects.find((p) => p.id === form.from_project_id)?.name ?? "Not tied to an earlier project"}</SelectValue></SelectTrigger>
                <SelectContent>
                  {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.status})</SelectItem>)}
                  <SelectItem value="none">Not tied to an earlier project</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">The one-time project stays as it is. The retainer is recorded as carrying on from it.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Retainer name *</Label>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} required />
            <p className="text-[11px] text-muted-foreground">Appears on every invoice, followed by the period it bills.</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Fee per month (KES) *</Label>
              <Input type="number" min="1" step="any" value={form.monthly_rate} onChange={(e) => set("monthly_rate", e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Invoiced</Label>
              <Select value={form.cycle} onValueChange={(v) => v && set("cycle", v as Cycle)}>
                <SelectTrigger><SelectValue>{CYCLE_CHOICE[form.cycle]}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{CYCLE_CHOICE.monthly}</SelectItem>
                  <SelectItem value="quarterly">{CYCLE_CHOICE.quarterly}</SelectItem>
                  <SelectItem value="yearly">{CYCLE_CHOICE.yearly}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>First period starts *</Label>
              <Input type="date" value={form.start_date} onChange={(e) => set("start_date", e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Days to pay</Label>
              <Input type="number" min="0" max="90" value={form.due_days} onChange={(e) => set("due_days", e.target.value)} />
            </div>
          </div>
          {rate > 0 && (
            <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              Each invoice will be for <strong className="text-foreground">{kes(perPeriod)}</strong>, drafted at the start of every {CYCLE_UNIT[form.cycle]} beginning {day(form.start_date)}.
            </p>
          )}
          <div className="space-y-1.5">
            <Label>What the fee covers</Label>
            <Textarea rows={3} value={form.scope} onChange={(e) => set("scope", e.target.value)} placeholder="e.g. Hosting, security updates, backups and up to 4 hours of content changes a month" />
            <p className="text-[11px] text-muted-foreground">Shown on the client record and in the notes of each invoice.</p>
          </div>
          {agreements.length > 0 && (
            <div className="space-y-1.5">
              <Label>Agreement it is under</Label>
              <Select value={form.source_document_id} onValueChange={(v) => v && set("source_document_id", v)}>
                <SelectTrigger><SelectValue>{agreements.find((d) => d.id === form.source_document_id)?.title ?? "None linked"}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None linked</SelectItem>
                  {agreements.map((d) => <SelectItem key={d.id} value={d.id}>{d.title}{d.reference_code ? ` (${d.reference_code})` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2.5 rounded-lg border border-border p-3">
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1 accent-brand-gold" checked={form.raise_first_invoice} onChange={(e) => set("raise_first_invoice", e.target.checked)} />
              <span>Draft the first period&apos;s invoice now<span className="block text-[11px] text-muted-foreground">It is created as a draft. Nothing reaches the client until you send it.</span></span>
            </label>
            <label className={cn("flex items-start gap-2 text-sm", client.email ? "cursor-pointer" : "opacity-60")}>
              <input type="checkbox" className="mt-1 accent-brand-gold" disabled={!client.email} checked={form.notify_client} onChange={(e) => set("notify_client", e.target.checked)} />
              <span>Email the client a confirmation of these terms
                <span className="block text-[11px] text-muted-foreground">{client.email ? `Sends now to ${client.email}: the fee, start date, cycle and what it covers.` : "This client has no email address."}</span>
              </span>
            </label>
          </div>
          {error && <p className="text-sm text-red-500">{error}</p>}
          <div className="flex justify-end gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || !form.name || !(rate > 0)} className="bg-brand-gold text-brand-navy hover:bg-brand-gold-hover">
              {saving ? "Starting…" : form.notify_client ? "Start retainer and email client" : "Start retainer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Change terms ────────────────────────────────────────────────────────────

function RetainerTermsDialog({ retainer, onClose, onSaved }: { retainer: LedgerRetainer | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    monthly_rate: retainer?.monthly_rate != null ? String(retainer.monthly_rate) : "",
    cycle: (retainer?.retainer_cycle ?? "monthly") as Cycle,
    next_billing_date: retainer?.retainer_next_billing_date ?? "",
    due_days: String(retainer?.retainer_due_days ?? 7),
    scope: retainer?.retainer_scope ?? "",
    rate_notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!retainer) return null;
  const rate = Number(form.monthly_rate) || 0;
  const rateChanged = rate > 0 && rate !== Number(retainer.monthly_rate ?? 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!retainer) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/retainers/${retainer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthly_rate: rateChanged ? rate : undefined,
          rate_notes: rateChanged && form.rate_notes ? form.rate_notes : undefined,
          cycle: form.cycle !== (retainer.retainer_cycle ?? "monthly") ? form.cycle : undefined,
          next_billing_date: form.next_billing_date && form.next_billing_date !== retainer.retainer_next_billing_date ? form.next_billing_date : undefined,
          due_days: Number(form.due_days) || 0,
          scope: form.scope,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Could not save."); return; }
      onSaved();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open={!!retainer} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Change terms: {retainer.name}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4 mt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Fee per month (KES)</Label>
              <Input type="number" min="1" step="any" value={form.monthly_rate} onChange={(e) => setForm((f) => ({ ...f, monthly_rate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Invoiced</Label>
              <Select value={form.cycle} onValueChange={(v) => v && setForm((f) => ({ ...f, cycle: v as Cycle }))}>
                <SelectTrigger><SelectValue>{CYCLE_CHOICE[form.cycle]}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{CYCLE_CHOICE.monthly}</SelectItem>
                  <SelectItem value="quarterly">{CYCLE_CHOICE.quarterly}</SelectItem>
                  <SelectItem value="yearly">{CYCLE_CHOICE.yearly}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {rateChanged && (
            <div className="space-y-1.5">
              <Label>Reason for the new rate</Label>
              <Input value={form.rate_notes} onChange={(e) => setForm((f) => ({ ...f, rate_notes: e.target.value }))} placeholder="e.g. Annual review, scope extended to the mobile app" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Next invoice date</Label>
              <Input type="date" value={form.next_billing_date} onChange={(e) => setForm((f) => ({ ...f, next_billing_date: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Days to pay</Label>
              <Input type="number" min="0" max="90" value={form.due_days} onChange={(e) => setForm((f) => ({ ...f, due_days: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>What the fee covers</Label>
            <Textarea rows={3} value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))} />
          </div>
          <p className="text-[11px] text-muted-foreground">Changes apply from the next invoice drafted. Invoices that already exist are not altered, and the client is not emailed.</p>
          {error && <p className="text-sm text-red-500">{error}</p>}
          <div className="flex justify-end gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving} className="bg-brand-gold text-brand-navy hover:bg-brand-gold-hover">{saving ? "Saving…" : "Save terms"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── End retainer ────────────────────────────────────────────────────────────

/**
 * Ending is the one retainer action with consequences in three places at once
 * (future billing, invoices already drafted, and what the client is told), so
 * it gets a dialog that states each of them instead of a yes/no prompt.
 */
function EndRetainerDialog({ retainer, clientEmail, onClose, onEnded }: {
  retainer: LedgerRetainer | null; clientEmail: string | null; onClose: () => void; onEnded: (message: string) => void;
}) {
  const today = todayIso();
  // The end of the period most recently invoiced: the natural last day when a
  // client gives notice, because it is what they have already been billed to.
  const paidThrough = (retainer?.periods ?? [])
    .filter((p) => p.status !== "cancelled" && p.retainer_period_end)
    .map((p) => p.retainer_period_end as string)
    .sort()
    .pop() ?? null;
  const canEndAtPeriod = !!paidThrough && paidThrough > today;

  const [when, setWhen] = useState<"today" | "period" | "date">(retainer?.retainer_ended_on && retainer.retainer_ended_on > today ? "date" : "today");
  const [date, setDate] = useState(retainer?.retainer_ended_on ?? today);
  const [reason, setReason] = useState(retainer?.retainer_end_reason ?? "");
  const [cancelDrafts, setCancelDrafts] = useState(true);
  const [notify, setNotify] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!retainer) return null;

  const endDate = when === "today" ? today : when === "period" ? (paidThrough as string) : date;
  const endsLater = endDate > today;
  const drafts = retainer.periods.filter((p) => p.status === "draft");
  const draftsValue = drafts.reduce((sum, p) => sum + p.total, 0);
  const owed = retainer.totals.outstanding;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!retainer) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/retainers/${retainer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "end",
          end_date: endDate,
          end_reason: reason || undefined,
          cancel_drafts: drafts.length > 0 && cancelDrafts,
          notify_client: notify,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Could not end the retainer."); return; }
      onEnded([
        endsLater ? `${retainer.name} will end on ${day(endDate)} and bills as normal until then.` : `${retainer.name} has ended.`,
        json.cancelled_drafts ? `${json.cancelled_drafts} unsent draft invoice${json.cancelled_drafts === 1 ? "" : "s"} cancelled.` : "",
        notify ? (json.emailed ? "The client has been emailed." : "The email to the client could not be sent.") : "The client was not emailed.",
      ].filter(Boolean).join(" "));
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  }

  const choice = (value: "today" | "period" | "date", title: string, detail: string) => (
    <label className={cn("flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm cursor-pointer transition-colors",
      when === value ? "border-brand-gold bg-brand-gold/5" : "border-border hover:bg-muted/40")}>
      <input type="radio" name="end-when" className="mt-1 accent-brand-gold" checked={when === value} onChange={() => setWhen(value)} />
      <span><span className="font-medium text-foreground">{title}</span><span className="block text-[11px] text-muted-foreground">{detail}</span></span>
    </label>
  );

  return (
    <Dialog open={!!retainer} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>End retainer: {retainer.name}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-5 mt-2">
          <div className="space-y-2">
            <Label>When is the last day?</Label>
            {choice("today", "Today", "Ends now. Nothing further is invoiced.")}
            {canEndAtPeriod && choice("period", `End of the period already invoiced (${day(paidThrough)})`, "The client keeps what they have been billed for, and nothing after it is invoiced.")}
            {choice("date", "On a date I choose", "For a notice period. It keeps running and billing until that day.")}
            {when === "date" && (
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="mt-1" />
            )}
          </div>

          <div className="rounded-lg bg-muted/50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">What happens</p>
            <ul className="space-y-1.5 text-sm text-foreground list-disc pl-4">
              <li>{endsLater
                ? <>It stays active until <strong>{day(endDate)}</strong>, then closes on its own. No period starting after that date is invoiced.</>
                : <>It ends with <strong>{day(endDate)}</strong> as its last day, and no further invoices are drafted.</>}</li>
              <li>{owed > 0
                ? <>Invoices already sent stay payable: <strong>{kes(owed)}</strong> is still outstanding and will keep being chased.</>
                : <>There are no unpaid sent invoices on this retainer.</>}</li>
              <li>The retainer, its invoices and its payment history stay on the client record. You can reopen it later.</li>
              <li>The client&apos;s projects, subscriptions and other invoices are not touched.</li>
            </ul>
          </div>

          {drafts.length > 0 && (
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1 accent-brand-gold" checked={cancelDrafts} onChange={(e) => setCancelDrafts(e.target.checked)} />
              <span>Cancel the {drafts.length} unsent draft invoice{drafts.length === 1 ? "" : "s"} ({kes(draftsValue)})
                <span className="block text-[11px] text-muted-foreground">
                  {drafts.map((d) => `${d.invoice_number} for ${periodLabel(d.retainer_period_start, d.retainer_period_end)}`).join(", ")}. Untick to keep them and send them yourself.
                </span>
              </span>
            </label>
          )}

          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client is taking maintenance in-house" />
            <p className="text-[11px] text-muted-foreground">Kept on the record and in the activity log. Not shown to the client.</p>
          </div>

          <label className={cn("flex items-start gap-2 text-sm", clientEmail ? "cursor-pointer" : "opacity-60")}>
            <input type="checkbox" className="mt-1 accent-brand-gold" disabled={!clientEmail} checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>Email the client a confirmation that it is ending
              <span className="block text-[11px] text-muted-foreground">
                {clientEmail ? `Sends now to ${clientEmail}: the last day, and that invoices already sent remain payable.` : "This client has no email address."}
              </span>
            </span>
          </label>

          {error && <p className="text-sm text-red-500">{error}</p>}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Keep the retainer</Button>
            <Button type="submit" disabled={saving || (when === "date" && !date)} className="bg-red-600 text-white hover:bg-red-700">
              {saving ? "Ending…" : endsLater ? `End on ${day(endDate)}` : "End retainer now"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
