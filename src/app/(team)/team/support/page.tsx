"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Loader2, Mail, MessageSquare, NotebookPen, Phone, Plus, Search } from "lucide-react";
import { QuickClientPanel } from "@/components/admin/quick-client-panel";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FirstSteps } from "@/components/team/first-steps";
import { Field, PageState, controlClass, primaryButton, quietButton, textareaClass } from "@/components/team/form";
import { StatusFilter, type StatusFilterOption } from "@/components/team/status-filter";
import { cn } from "@/lib/utils";
import {
  CLASSIFICATION,
  FOLLOW_UP_DAYS,
  daysSinceContact,
  fetchList,
  needsFollowUp,
  waLink,
  type Client,
  type LoadState,
} from "./lib";
import { LogContactDialog } from "./log-contact-dialog";

const iconAction =
  "size-8 rounded-sm border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors";

function AddClientDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (client: Client) => void }) {
  const [form, setForm] = useState({ name: "", company: "", email: "", phone: "", source: "direct", notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          company: form.company.trim() || undefined,
          email: form.email.trim() || undefined,
          phone: form.phone.trim() || undefined,
          source: form.source,
          notes: form.notes.trim() || undefined,
          classification: "lead",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) {
        setError(json.error === "Invalid input" ? "Check the email address and try again." : json.error ?? "Could not add the client. Try again.");
        return;
      }
      onAdded(json.data as Client);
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
          <DialogTitle>Add a new enquiry</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-muted-foreground -mt-2">Saved as a lead. The admin can move them on from there.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Name">
              <input required maxLength={200} value={form.name} onChange={(e) => set("name", e.target.value)} className={controlClass} />
            </Field>
            <Field label="Company">
              <input maxLength={200} value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
            <Field label="Email">
              <input type="email" maxLength={200} value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
            <Field label="Phone">
              <input type="tel" maxLength={50} value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
          </div>
          <Field label="How did they find us?">
            <select value={form.source} onChange={(e) => set("source", e.target.value)} className={controlClass}>
              <option value="direct">They contacted us directly</option>
              <option value="referral">Referral</option>
              <option value="social">Social media</option>
              <option value="contact_form">Website form</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="What do they need?">
            <textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" className={textareaClass} />
          </Field>
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              Add enquiry
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Filter = "all" | "follow_up" | "active" | "lead" | "qualified" | "past" | "ghost";

export default function SupportClientsPage() {
  const [now] = useState(() => Date.now());
  const [clients, setClients] = useState<Client[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [panelClientId, setPanelClientId] = useState<string | null>(null);
  const [logFor, setLogFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(async () => {
    const result = await fetchList<Client>("/api/admin/clients");
    setClients(result.rows);
    setLoadState(result.state);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchList<Client>("/api/admin/clients").then((result) => {
      if (cancelled) return;
      setClients(result.rows);
      setLoadState(result.state);
    });
    return () => { cancelled = true; };
  }, []);

  const q = query.trim().toLowerCase();
  const narrowed = clients.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.company ?? "").toLowerCase().includes(q) ||
      (c.email ?? "").toLowerCase().includes(q) ||
      (c.phone ?? "").replace(/\s/g, "").includes(q.replace(/\s/g, ""))
  );
  const matches = (c: Client, f: Filter) =>
    f === "all" ? true : f === "follow_up" ? needsFollowUp(c, now) : c.classification === f;

  const options: StatusFilterOption<Filter>[] = [
    { value: "all", label: "All", count: narrowed.length },
    { value: "follow_up", label: "Needs follow-up", count: narrowed.filter((c) => matches(c, "follow_up")).length, dot: "bg-red-500" },
    ...(["active", "lead", "qualified", "past", "ghost"] as const).map((key) => ({
      value: key as Filter,
      label: CLASSIFICATION[key].plural,
      count: narrowed.filter((c) => c.classification === key).length,
      dot: CLASSIFICATION[key].dot,
    })),
  ];

  const visible = narrowed
    .filter((c) => matches(c, filter))
    .slice()
    // In the follow-up view, the longest silence comes first.
    .sort((a, b) =>
      filter === "follow_up" ? (daysSinceContact(b, now) ?? Infinity) - (daysSinceContact(a, now) ?? Infinity) : 0
    );

  return (
    <>
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-foreground">Clients</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Find a client, reach them, and keep a record of every conversation.
            </p>
          </div>
          {loadState === "ready" && clients.length > 0 && (
            <button type="button" onClick={() => setAdding(true)} className={cn(primaryButton, "shrink-0")}>
              <Plus size={15} /> <span className="hidden sm:inline">New enquiry</span><span className="sm:hidden">New</span>
            </button>
          )}
        </div>

        {loadState !== "ready" ? (
          <PageState state={loadState} what="clients" role="support" onRetry={() => { setLoadState("loading"); void reload(); }} />
        ) : clients.length === 0 ? (
          <FirstSteps
            title="No clients yet"
            intro="This is the client list for the support desk. Start by adding the first person who gets in touch."
            steps={[
              { title: "Add the enquiry", body: "Name and a phone number or email is enough. It is saved as a lead." },
              { title: "Log each contact", body: "After a call, message or meeting, write down what was said and what happens next." },
              { title: "Follow up", body: `Anyone you have not spoken to in ${FOLLOW_UP_DAYS} days shows under Needs follow-up.` },
            ]}
            action={<button type="button" onClick={() => setAdding(true)} className={primaryButton}><Plus size={15} /> Add the first enquiry</button>}
          />
        ) : (
          <>
            <StatusFilter options={options} value={filter} onChange={setFilter} label="Filter clients" />
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, company, email or phone" aria-label="Search clients"
                className={cn(controlClass, "pl-9 bg-card")} />
            </div>

            <div className="rounded-sm border border-border bg-card overflow-hidden">
              {visible.length === 0 ? (
                <div className="py-12 px-6 text-center text-sm text-muted-foreground">
                  {filter === "follow_up" && !q ? "Everyone has been contacted in the last two weeks." : "No clients match."}
                  {(q || filter !== "all") && (
                    <button type="button" onClick={() => { setQuery(""); setFilter("all"); }}
                      className="block mx-auto mt-3 font-medium text-foreground underline underline-offset-2">
                      Show all clients
                    </button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {visible.map((client) => {
                    const days = daysSinceContact(client, now);
                    const due = needsFollowUp(client, now);
                    const cls = CLASSIFICATION[client.classification];
                    return (
                      <li key={client.id} className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-muted/30 transition-colors">
                        <button type="button" onClick={() => setPanelClientId(client.id)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                          <span className="size-9 rounded-full bg-brand-gold/10 text-brand-gold flex items-center justify-center shrink-0 text-sm font-bold">
                            {client.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-foreground">{client.name}</span>
                              {cls && <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full", cls.badge)}>{cls.label}</span>}
                            </span>
                            <span className="block text-xs text-muted-foreground truncate mt-0.5">
                              {[client.company, client.phone || client.email].filter(Boolean).join(" · ") || "No contact details"}
                            </span>
                            <span className={cn("block text-[11px] mt-0.5", due ? "text-red-500 font-medium" : "text-muted-foreground")}>
                              {days === null ? "Never contacted" : days === 0 ? "Contacted today" : `Last contact ${days} ${days === 1 ? "day" : "days"} ago`}
                            </span>
                          </span>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {client.phone && (
                            <>
                              <a href={`tel:${client.phone}`} aria-label={`Call ${client.name}`} className={cn(iconAction, "hidden sm:flex")}><Phone size={14} /></a>
                              <a href={waLink(client.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${client.name}`} className={iconAction}><MessageSquare size={14} /></a>
                            </>
                          )}
                          {client.email && (
                            <a href={`mailto:${client.email}`} aria-label={`Email ${client.name}`} className={cn(iconAction, "hidden sm:flex")}><Mail size={14} /></a>
                          )}
                          <button type="button" onClick={() => setLogFor(client.id)} aria-label={`Log a contact with ${client.name}`} className={iconAction}>
                            <NotebookPen size={14} />
                          </button>
                          <ChevronRight size={14} className="text-muted-foreground hidden sm:block" />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      <QuickClientPanel clientId={panelClientId} onClose={() => setPanelClientId(null)} />
      {logFor && (
        <LogContactDialog clients={clients} clientId={logFor} onClose={() => setLogFor(null)} onLogged={() => void reload()} />
      )}
      {adding && <AddClientDialog onClose={() => setAdding(false)} onAdded={(client) => setClients((prev) => [client, ...prev])} />}
    </>
  );
}
