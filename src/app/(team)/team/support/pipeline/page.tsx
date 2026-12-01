"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { FirstSteps } from "@/components/team/first-steps";
import { Field, PageState, controlClass, primaryButton, quietButton, textareaClass } from "@/components/team/form";
import { StatusFilter, type StatusFilterOption } from "@/components/team/status-filter";
import { cn } from "@/lib/utils";
import { STAGE, STAGES, fetchList, kes, stageOf, type Client, type LoadState, type Sale, type Stage } from "../lib";

type Filter = "open" | "all" | Stage;
const OPEN: Stage[] = ["lead", "qualified", "proposal", "negotiation"];

function AddDealDialog({ clients, onClose, onAdded }: { clients: Client[]; onClose: () => void; onAdded: (sale: Sale) => void }) {
  const [form, setForm] = useState({ client_id: "", service: "", value: "", status: "lead" as Stage, notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: form.client_id,
          service: form.service.trim() || undefined,
          estimated_value: form.value ? parseFloat(form.value) : undefined,
          status: form.status,
          notes: form.notes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) { setError(json.error ?? "Could not add the deal. Try again."); return; }
      const client = clients.find((c) => c.id === form.client_id);
      onAdded({
        ...(json.data as Sale),
        clients: client ? { id: client.id, name: client.name, company: client.company ?? null, email: client.email ?? null } : null,
      });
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
          <DialogTitle>Add a deal</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Client" hint="Not in the list? Add them on the Clients page first.">
            <select required value={form.client_id} onChange={(e) => set("client_id", e.target.value)} className={controlClass}>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` (${c.company})` : ""}</option>)}
            </select>
          </Field>
          <Field label="What do they want?">
            <input maxLength={200} value={form.service} onChange={(e) => set("service", e.target.value)} placeholder="e.g. Online shop with M-Pesa checkout" className={controlClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Estimated value (KES)">
              <input type="number" min="0" step="1" inputMode="numeric" value={form.value} onChange={(e) => set("value", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
            <Field label="Stage">
              <select value={form.status} onChange={(e) => set("status", e.target.value as Stage)} className={controlClass}>
                {OPEN.map((s) => <option key={s} value={s}>{STAGE[s].label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" className={textareaClass} />
          </Field>
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              Add deal
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DealSheet({ sale, onClose, onUpdated }: { sale: Sale; onClose: () => void; onUpdated: (sale: Sale) => void }) {
  const current = stageOf(sale);
  const [stage, setStage] = useState<Stage>(current);
  const [notes, setNotes] = useState(sale.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const changed = stage !== current || notes.trim() !== (sale.notes ?? "").trim();
  const winning = stage === "won" && current !== "won";

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/sales/${sale.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(stage !== current ? { status: stage } : {}),
          ...(notes.trim() !== (sale.notes ?? "").trim() ? { notes: notes.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) { setError(json.error ?? "Could not save. Try again."); return; }
      onUpdated({ ...sale, ...(json.data as Sale), clients: sale.clients });
      onClose();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full sm:max-w-md gap-0">
        <div className="px-6 pt-6 pb-4 pr-14 border-b border-border shrink-0">
          <SheetTitle className="font-display text-base">{sale.clients?.name ?? "Deal"}</SheetTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {[sale.clients?.company, sale.service ?? "No service noted"].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <dl className="text-sm space-y-2">
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Estimated value</dt><dd className="text-foreground tabular-nums">{kes(sale.estimated_value)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Added</dt><dd className="text-foreground">{new Date(sale.created_at).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}</dd></div>
            {sale.clients?.email && (
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Email</dt>
                <dd><a href={`mailto:${sale.clients.email}`} className="text-foreground underline underline-offset-2">{sale.clients.email}</a></dd></div>
            )}
          </dl>

          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-2">Stage</p>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Stage">
              {STAGES.map((s) => (
                <button key={s} type="button" aria-pressed={stage === s} onClick={() => setStage(s)}
                  className={cn("inline-flex items-center gap-2 px-3 py-2 rounded-sm border text-sm font-medium transition-colors",
                    stage === s ? "border-brand-gold bg-brand-gold/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                  <span className={cn("size-2 rounded-full", STAGE[s].dot)} aria-hidden /> {STAGE[s].label}
                </button>
              ))}
            </div>
            {winning && (
              <p className="mt-3 text-sm text-foreground bg-emerald-500/10 border border-emerald-500/30 rounded-sm p-3 leading-relaxed">
                Saving this as won also starts a project for {sale.clients?.name ?? "the client"} and marks them as an active client.
              </p>
            )}
          </div>

          <Field label="Notes">
            <textarea rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder="Where things stand and what happens next." className={textareaClass} />
          </Field>
        </div>
        <div className="px-6 py-4 border-t border-border shrink-0 space-y-2">
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={cn(quietButton, "flex-1")}>Close</button>
            <button type="button" onClick={() => void save()} disabled={!changed || saving} className={cn(primaryButton, "flex-1")}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              {winning ? "Save as won" : "Save changes"}
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default function SupportPipelinePage() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [filter, setFilter] = useState<Filter>("open");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const fetchBoth = useCallback(async () => {
    const [s, c] = await Promise.all([fetchList<Sale>("/api/admin/sales"), fetchList<Client>("/api/admin/clients")]);
    return { state: s.state, sales: s.rows, clients: c.rows };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchBoth().then((result) => {
      if (cancelled) return;
      setSales(result.sales);
      setClients(result.clients);
      setLoadState(result.state);
    });
    return () => { cancelled = true; };
  }, [fetchBoth]);

  async function reload() {
    const result = await fetchBoth();
    setSales(result.sales);
    setClients(result.clients);
    setLoadState(result.state);
  }

  const open = sales.filter((s) => OPEN.includes(stageOf(s)));
  const sum = (rows: Sale[]) => rows.reduce((total, s) => total + (s.estimated_value ?? 0), 0);
  const won = sales.filter((s) => stageOf(s) === "won");

  const options: StatusFilterOption<Filter>[] = [
    { value: "open", label: "Open", count: open.length },
    ...STAGES.map((s) => ({ value: s as Filter, label: STAGE[s].label, count: sales.filter((x) => stageOf(x) === s).length, dot: STAGE[s].dot })),
    { value: "all", label: "All", count: sales.length },
  ];

  const visible = filter === "all" ? sales : filter === "open" ? open : sales.filter((s) => stageOf(s) === filter);
  const detail = sales.find((s) => s.id === detailId) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-foreground">Pipeline</h1>
          <p className="text-sm text-muted-foreground mt-1">Every deal in progress, and the stage it has reached.</p>
        </div>
        {loadState === "ready" && sales.length > 0 && (
          <button type="button" onClick={() => setAdding(true)} className={cn(primaryButton, "shrink-0")}>
            <Plus size={15} /> <span className="hidden sm:inline">Add deal</span><span className="sm:hidden">Add</span>
          </button>
        )}
      </div>

      {loadState !== "ready" ? (
        <PageState state={loadState} what="the pipeline" role="support" onRetry={() => { setLoadState("loading"); void reload(); }} />
      ) : sales.length === 0 ? (
        <FirstSteps
          title="No deals yet"
          intro="A deal is a piece of work a client is thinking about buying. Tracking them here shows what is coming and what needs a nudge."
          steps={[
            { title: "Add the deal", body: "Pick the client, say what they want and roughly what it is worth." },
            { title: "Move it along", body: "Open a deal and change its stage as it goes from lead to proposal to negotiation." },
            { title: "Close it", body: "Mark it won or lost. A won deal starts a project for the client automatically." },
          ]}
          action={<button type="button" onClick={() => setAdding(true)} className={primaryButton}><Plus size={15} /> Add the first deal</button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-sm border border-border bg-card p-4">
              <p className="text-xs font-semibold text-muted-foreground">Open deals are worth</p>
              <p className="mt-1 text-lg sm:text-xl font-display font-bold text-foreground tabular-nums">KES {sum(open).toLocaleString("en-KE")}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">{open.length} in progress</p>
            </div>
            <div className="rounded-sm border border-border bg-card p-4">
              <p className="text-xs font-semibold text-muted-foreground">Won so far</p>
              <p className="mt-1 text-lg sm:text-xl font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">KES {sum(won).toLocaleString("en-KE")}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">{won.length} {won.length === 1 ? "deal" : "deals"}</p>
            </div>
          </div>

          <StatusFilter options={options} value={filter} onChange={setFilter} label="Filter deals by stage" />

          <div className="rounded-sm border border-border bg-card overflow-hidden">
            {visible.length === 0 ? (
              <div className="py-12 px-6 text-center text-sm text-muted-foreground">
                {filter === "open" ? "No deals in progress." : "No deals at this stage."}
                <button type="button" onClick={() => setFilter("all")} className="block mx-auto mt-3 font-medium text-foreground underline underline-offset-2">
                  Show all deals
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {visible.map((sale) => {
                  const stage = stageOf(sale);
                  return (
                    <li key={sale.id}>
                      <button type="button" onClick={() => setDetailId(sale.id)}
                        className="w-full flex items-center gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-muted/30 transition-colors">
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-foreground">{sale.clients?.name ?? "No client"}</span>
                            <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full", STAGE[stage].badge)}>{STAGE[stage].label}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground truncate mt-0.5">
                            {[sale.clients?.company, sale.service ?? "No service noted"].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="text-sm font-semibold text-foreground tabular-nums shrink-0">
                          {sale.estimated_value != null ? `KES ${sale.estimated_value.toLocaleString("en-KE")}` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {detail && (
        <DealSheet
          key={detail.id}
          sale={detail}
          onClose={() => setDetailId(null)}
          onUpdated={(updated) => setSales((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))}
        />
      )}
      {adding && <AddDealDialog clients={clients} onClose={() => setAdding(false)} onAdded={(sale) => setSales((prev) => [sale, ...prev])} />}
    </div>
  );
}
