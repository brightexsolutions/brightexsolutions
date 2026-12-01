"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, controlClass, primaryButton, quietButton, textareaClass } from "@/components/team/form";
import { cn } from "@/lib/utils";
import { COMM_TYPE, COMM_TYPES, type Client, type Comm, type CommType } from "./lib";

function nowLocal() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Write down a call, message, email or meeting that already happened. It only
 * records it: nothing is sent to the client. Mount it when needed (it starts
 * from `clientId` each time) and unmount it on close.
 */
export function LogContactDialog({
  clients,
  clientId,
  onClose,
  onLogged,
}: {
  clients: Pick<Client, "id" | "name" | "company">[];
  /** Preselects the client, e.g. when opened from a client's row. */
  clientId?: string;
  onClose: () => void;
  onLogged: (comm: Comm) => void;
}) {
  const [client, setClient] = useState(clientId ?? "");
  const [type, setType] = useState<CommType>("call");
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [when, setWhen] = useState(nowLocal);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() && !body.trim()) { setError("Add a summary or some notes so the record says what happened."); return; }
    setSaving(true);
    setError("");
    try {
      const sentAt = new Date(when);
      const res = await fetch("/api/admin/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: client || undefined,
          type,
          direction,
          subject: subject.trim() || undefined,
          body: body.trim() || undefined,
          sent_at: Number.isNaN(sentAt.getTime()) ? undefined : sentAt.toISOString(),
          status: direction === "in" ? "received" : "sent",
          send_email: false,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) {
        setError(json.error ?? "Could not save the record. Try again.");
        return;
      }
      const picked = clients.find((c) => c.id === client);
      onLogged({
        ...(json.data as Comm),
        clients: (json.data as Comm).clients ?? (picked ? { id: picked.id, name: picked.name, company: picked.company ?? null } : null),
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
          <DialogTitle>Log a contact</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-muted-foreground -mt-2">
            A record of something that already happened. Nothing is sent to the client.
          </p>

          <div className="grid grid-cols-4 gap-2" role="group" aria-label="How">
            {COMM_TYPES.map((t) => {
              const Icon = COMM_TYPE[t].icon;
              return (
                <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}
                  className={cn("flex flex-col items-center gap-1 px-2 py-2.5 rounded-sm border text-xs font-medium transition-colors",
                    type === t ? "border-brand-gold bg-brand-gold/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                  <Icon size={15} /> {COMM_TYPE[t].label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Who started it">
            {([{ v: "out", label: "We contacted them" }, { v: "in", label: "They contacted us" }] as const).map((opt) => (
              <button key={opt.v} type="button" aria-pressed={direction === opt.v} onClick={() => setDirection(opt.v)}
                className={cn("px-3 py-2 rounded-sm border text-sm font-medium transition-colors",
                  direction === opt.v ? "border-brand-gold bg-brand-gold/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Client">
              <select value={client} onChange={(e) => setClient(e.target.value)} className={controlClass}>
                <option value="">Not a client yet</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.company ? ` (${c.company})` : ""}</option>
                ))}
              </select>
            </Field>
            <Field label="When">
              <input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className={controlClass} />
            </Field>
          </div>

          <Field label="Summary">
            <input maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Asked about adding online payments" className={controlClass} />
          </Field>
          <Field label="Notes">
            <textarea rows={4} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)}
              placeholder="What was said, what was agreed, and what happens next." className={textareaClass} />
          </Field>

          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              Save record
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
