"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, controlClass, primaryButton, quietButton } from "@/components/team/form";
import { PAYMENT_METHODS, balanceOf, fmt, isoDay, paidOf, type Invoice } from "./lib";

/**
 * Record money received against an invoice. Opens on the balance still owed,
 * not the invoice total, and says plainly whether the client gets a receipt:
 * the API emails one by default. The parent remounts it per invoice with `key`.
 */
export function PaymentDialog({
  invoice,
  onClose,
  onRecorded,
}: {
  invoice: Invoice | null;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const balance = invoice ? balanceOf(invoice) : 0;
  const [amount, setAmount] = useState(balance ? String(balance) : "");
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]["value"]>("mpesa");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(() => isoDay());
  const [sendReceipt, setSendReceipt] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const value = parseFloat(amount);
  const email = invoice?.clients?.email;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice || !(value > 0)) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice_id: invoice.id,
          amount: value,
          method,
          reference: reference.trim() || undefined,
          date,
          send_receipt: sendReceipt && !!email,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not record the payment. Try again.");
        return;
      }
      onRecorded();
      onClose();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        {invoice && (
          <>
            <DialogHeader>
              <DialogTitle>Record payment</DialogTitle>
            </DialogHeader>
            <form onSubmit={submit} className="space-y-4">
              <div className="rounded-sm border border-border bg-muted/40 p-3 text-sm">
                <p className="font-semibold text-foreground">
                  {invoice.invoice_number}
                  {invoice.clients?.name ? ` · ${invoice.clients.name}` : ""}
                </p>
                <dl className="mt-2 space-y-1 text-muted-foreground">
                  <div className="flex justify-between"><dt>Invoice total</dt><dd className="tabular-nums">{fmt(invoice.total)}</dd></div>
                  {paidOf(invoice) > 0 && (
                    <div className="flex justify-between"><dt>Already paid</dt><dd className="tabular-nums">{fmt(paidOf(invoice))}</dd></div>
                  )}
                  <div className="flex justify-between font-semibold text-foreground"><dt>Still owed</dt><dd className="tabular-nums">{fmt(balance)}</dd></div>
                </dl>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Amount received (KES)">
                  <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={amount}
                    onChange={(e) => setAmount(e.target.value)} className={controlClass} />
                </Field>
                <Field label="Date received">
                  <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={controlClass} />
                </Field>
              </div>
              {value > 0 && value < balance && (
                <p className="text-xs text-muted-foreground -mt-2">
                  Part payment. {fmt(balance - value)} will still be owed.
                </p>
              )}
              {value > balance && (
                <p className="text-xs text-amber-600 dark:text-amber-400 -mt-2">
                  This is {fmt(value - balance)} more than is owed. Check the amount.
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="Paid by">
                  <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={controlClass}>
                    {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </Field>
                <Field label={method === "mpesa" ? "M-Pesa code" : "Reference"}>
                  <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Recommended" className={controlClass} />
                </Field>
              </div>

              <label className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" checked={sendReceipt && !!email} disabled={!email}
                  onChange={(e) => setSendReceipt(e.target.checked)} className="mt-0.5 rounded" />
                <span>
                  <span className="text-foreground">Email a receipt to the client</span>
                  <span className="block text-xs text-muted-foreground">
                    {email ? `Goes to ${email} as soon as you save.` : "This client has no email address on file, so no receipt is sent."}
                  </span>
                </span>
              </label>

              {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
                <button type="submit" disabled={saving || !(value > 0)} className={primaryButton}>
                  {saving && <Loader2 size={13} className="animate-spin" />}
                  Record payment
                </button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
