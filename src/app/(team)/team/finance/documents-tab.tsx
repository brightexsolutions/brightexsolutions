"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, FileText, FileUp, Loader2, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/admin/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, controlClass, primaryButton, quietButton, textareaClass } from "@/components/team/form";
import { StatusFilter } from "@/components/team/status-filter";
import { cn } from "@/lib/utils";
import { fmt, fmtDate, isoDay } from "./lib";

type FinanceDoc = {
  id: string; doc_type: string; direction: string; party_name: string;
  invoice_number?: string | null; amount?: number | null; currency: string;
  doc_date: string; original_filename?: string | null; notes?: string | null; url?: string | null;
};

const DOC_TYPES = [
  { value: "etims_invoice", label: "eTIMS invoice" },
  { value: "supplier_invoice", label: "Supplier invoice" },
  { value: "client_receipt", label: "Client receipt" },
  { value: "expense_receipt", label: "Expense receipt" },
  { value: "other", label: "Other" },
];

type Direction = "all" | "income" | "expense";

function UploadDialog({ onClose, onUploaded }: { onClose: () => void; onUploaded: (doc: FinanceDoc) => void }) {
  const [form, setForm] = useState({
    doc_type: "etims_invoice", direction: "income", party_name: "",
    invoice_number: "", amount: "", doc_date: isoDay(), notes: "",
  });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setError("Choose a file to upload."); return; }
    if (file.size > 15 * 1024 * 1024) { setError("That file is over 15 MB. Choose a smaller one."); return; }
    setSaving(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("doc_type", form.doc_type);
      fd.append("direction", form.direction);
      fd.append("party_name", form.party_name.trim());
      if (form.invoice_number) fd.append("invoice_number", form.invoice_number.trim());
      if (form.amount) fd.append("amount", form.amount);
      fd.append("doc_date", form.doc_date);
      if (form.notes) fd.append("notes", form.notes.trim());
      const res = await fetch("/api/admin/finance/documents", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) { setError(json.error ?? "Upload failed. Try again."); return; }
      onUploaded(json.data as FinanceDoc);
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
          <DialogTitle>Upload a document</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Money in or out">
            {[{ v: "income", label: "Money in" }, { v: "expense", label: "Money out" }].map((opt) => (
              <button key={opt.v} type="button" aria-pressed={form.direction === opt.v} onClick={() => set("direction", opt.v)}
                className={cn("px-3 py-2.5 rounded-sm border text-sm font-medium transition-colors",
                  form.direction === opt.v ? "border-brand-gold bg-brand-gold/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                {opt.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select value={form.doc_type} onChange={(e) => set("doc_type", e.target.value)} className={controlClass}>
                {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Date on the document">
              <input required type="date" value={form.doc_date} onChange={(e) => set("doc_date", e.target.value)} className={controlClass} />
            </Field>
          </div>
          <Field label={form.direction === "income" ? "Client or issuer" : "Supplier"}>
            <input required value={form.party_name} onChange={(e) => set("party_name", e.target.value)} className={controlClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Invoice or reference number">
              <input value={form.invoice_number} onChange={(e) => set("invoice_number", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
            <Field label="Amount (KES)">
              <input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="Optional" className={controlClass} />
            </Field>
          </div>
          <Field label="File" hint="PDF, JPEG, PNG or WebP, up to 15 MB.">
            <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm text-muted-foreground file:mr-3 file:px-3 file:py-1.5 file:rounded-sm file:border-0 file:bg-brand-gold/10 file:text-foreground file:font-semibold file:text-xs hover:file:bg-brand-gold/20 cursor-pointer" />
          </Field>
          <Field label="Notes">
            <textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" className={textareaClass} />
          </Field>
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={onClose} className={quietButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              Upload
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

async function fetchDocs(): Promise<FinanceDoc[] | null> {
  try {
    const res = await fetch("/api/admin/finance/documents");
    const json = await res.json().catch(() => ({}));
    return res.ok ? (json.data ?? []) : null;
  } catch {
    return null;
  }
}

export function DocumentsTab() {
  const confirm = useConfirm();
  const [docs, setDocs] = useState<FinanceDoc[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [direction, setDirection] = useState<Direction>("all");
  const [uploading, setUploading] = useState(false);

  const apply = useCallback((result: FinanceDoc[] | null) => {
    setFailed(result === null);
    setDocs(result ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchDocs().then((result) => { if (!cancelled) apply(result); });
    return () => { cancelled = true; };
  }, [apply]);

  async function remove(doc: FinanceDoc) {
    const ok = await confirm({
      message: `Delete "${doc.original_filename ?? doc.party_name}"? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/finance/documents/${doc.id}`, { method: "DELETE" });
    if (res.ok) setDocs((prev) => (prev ?? []).filter((d) => d.id !== doc.id));
  }

  const all = docs ?? [];
  const visible = direction === "all" ? all : all.filter((d) => d.direction === direction);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusFilter
          label="Filter documents"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "all", label: "All", count: all.length },
            { value: "income", label: "Money in", count: all.filter((d) => d.direction === "income").length, dot: "bg-emerald-500" },
            { value: "expense", label: "Money out", count: all.filter((d) => d.direction === "expense").length, dot: "bg-red-500" },
          ]}
        />
        <button type="button" onClick={() => setUploading(true)} className={cn(primaryButton, "py-2")}>
          <FileUp size={14} /> Upload
        </button>
      </div>

      <div className="rounded-sm border border-border bg-card overflow-hidden">
        {docs === null ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Loading documents</p>
        ) : failed ? (
          <div className="py-10 px-6 text-center">
            <p className="text-sm text-foreground">Could not load documents.</p>
            <button type="button" onClick={() => { setDocs(null); void fetchDocs().then(apply); }} className={cn(quietButton, "mt-3 py-1.5 px-3")}>
              Try again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <FileText size={32} className="mx-auto mb-3 opacity-20 text-muted-foreground" />
            <p className="text-sm text-foreground">{all.length === 0 ? "No documents yet." : "No documents match."}</p>
            {all.length === 0 && (
              <p className="text-sm text-muted-foreground mt-1">
                Keep eTIMS invoices, supplier invoices and receipts here so they are on hand at tax time.
              </p>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
                <div className="flex-1 min-w-0">
                  <p className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">{doc.party_name}</span>
                    <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full",
                      doc.direction === "income"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                        : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400")}>
                      {doc.direction === "income" ? "Money in" : "Money out"}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {DOC_TYPES.find((t) => t.value === doc.doc_type)?.label ?? doc.doc_type} · {fmtDate(doc.doc_date)}
                    {doc.invoice_number ? ` · ref ${doc.invoice_number}` : ""}
                    {doc.amount ? ` · ${fmt(Number(doc.amount))}` : ""}
                  </p>
                </div>
                {doc.url && (
                  <a href={doc.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${doc.original_filename ?? "document"}`}
                    className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors">
                    <ExternalLink size={13} /> <span className="hidden sm:inline">Open</span>
                  </a>
                )}
                <button type="button" onClick={() => void remove(doc)} aria-label={`Delete ${doc.original_filename ?? "document"}`}
                  className="shrink-0 p-2 rounded-sm text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {uploading && <UploadDialog onClose={() => setUploading(false)} onUploaded={(doc) => setDocs((prev) => [doc, ...(prev ?? [])])} />}
    </div>
  );
}
