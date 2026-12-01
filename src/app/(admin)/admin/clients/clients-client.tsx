"use client";

import { useEffect, useState, useCallback } from "react";
import { Users, UserPlus, Pencil, Trash2, PanelRightOpen, Copy, Share2, ClipboardCheck, Mail, BookOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { QuickClientPanel } from "@/components/admin/quick-client-panel";
import { Card } from "@/components/ui/card";
import { StatCard } from "@/components/admin/stat-card";
import { DataTable, StackedCell, type Column, type RowAction } from "@/components/admin/data-table";
import { useConfirm } from "@/components/admin/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn, normalisePhone } from "@/lib/utils";

const classificationColors: Record<string, string> = {
  lead: "bg-blue-400/10 text-blue-400 border-blue-400/20",
  qualified: "bg-emerald-400/10 text-emerald-400 border-emerald-400/20",
  unqualified: "bg-slate-400/10 text-slate-400 border-slate-400/20",
  ghost: "bg-amber-400/10 text-amber-400 border-amber-400/20",
  active: "bg-brand-gold/10 text-brand-gold border-brand-gold/20",
  past: "bg-muted text-muted-foreground border-border",
};

const CLASSIFICATION_FILTER = {
  key: "classification",
  label: "Type",
  options: [
    { label: "All", value: "" },
    { label: "Leads", value: "lead" },
    { label: "Qualified", value: "qualified" },
    { label: "Active", value: "active" },
    { label: "Unqualified", value: "unqualified" },
    { label: "Ghost", value: "ghost" },
    { label: "Past", value: "past" },
  ],
};

const emptyForm = { name: "", email: "", phone: "", company: "", classification: "lead", source: "direct", notes: "" };

type Client = {
  id: string; name: string; email?: string | null; phone?: string | null;
  company?: string | null; classification: string; source?: string | null;
  notes?: string | null; last_contacted_at?: string | null; created_at: string;
  intake_token?: string | null; intake_sent_at?: string | null;
  client_intakes?: { id: string }[];
};

export function ClientsPageClient() {
  const confirm = useConfirm();
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [classFilter, setClassFilter] = useState("");
  const [open, setOpen] = useState(false);
  const [panelClientId, setPanelClientId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<Client | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [intakeCopiedId, setIntakeCopiedId] = useState<string | null>(null);
  const [intakeEmailSentId, setIntakeEmailSentId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/clients");
    const json = await res.json();
    if (res.ok) setClients(json.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  function openCreate() {
    setEditTarget(null);
    setForm(emptyForm);
    setError("");
    setOpen(true);
  }

  function openEdit(client: Client) {
    setEditTarget(client);
    setForm({
      name: client.name,
      email: client.email ?? "",
      phone: client.phone ?? "",
      company: client.company ?? "",
      classification: client.classification,
      source: client.source ?? "direct",
      notes: client.notes ?? "",
    });
    setError("");
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const url = editTarget ? `/api/admin/clients/${editTarget.id}` : "/api/admin/clients";
      const method = editTarget ? "PATCH" : "POST";
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const json = await res.json();
      if (!res.ok) { setError(json.error ?? "Failed to save"); return; }
      if (editTarget) {
        setClients((prev) => prev.map((c) => c.id === editTarget.id ? json.data : c));
      } else {
        setClients((prev) => [json.data, ...prev]);
      }
      setOpen(false);
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  }

  async function handleDelete(client: Client) {
    if (!await confirm({ message: `Delete ${client.name}? This cannot be undone.` })) return;
    setBusyId(client.id);
    try {
      await fetch(`/api/admin/clients/${client.id}`, { method: "DELETE" });
      setClients((prev) => prev.filter((c) => c.id !== client.id));
    } finally {
      setBusyId(null);
    }
  }

  const displayClients = classFilter
    ? clients.filter((c) => c.classification === classFilter)
    : clients;

  const clientColumns: Column<Record<string, unknown>>[] = [
    {
      key: "name",
      label: "Client",
      sortable: true,
      render: (row) => (
        <StackedCell
          primary={String(row.name)}
          secondary={row.company ? String(row.company) : undefined}
        />
      ),
    },
    {
      key: "classification",
      label: "Type",
      render: (row) => (
        <span className={cn(
          "px-2 py-0.5 rounded-md text-[11px] font-medium border capitalize",
          classificationColors[String(row.classification)] ?? "bg-muted text-muted-foreground border-border"
        )}>
          {String(row.classification)}
        </span>
      ),
    },
    {
      key: "email",
      label: "Contact",
      className: "hidden md:table-cell",
      render: (row) => (
        <StackedCell
          primary={row.email ? String(row.email) : "-"}
          secondary={row.phone ? String(row.phone) : undefined}
        />
      ),
    },
    {
      key: "source",
      label: "Source",
      className: "hidden lg:table-cell",
      render: (row) => (
        <span className="text-sm text-muted-foreground capitalize">
          {row.source ? String(row.source).replace(/_/g, " ") : "-"}
        </span>
      ),
    },
    {
      key: "created_at",
      label: "Added",
      className: "hidden xl:table-cell",
      sortable: true,
      render: (row) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {new Date(String(row.created_at)).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}
        </span>
      ),
    },
    {
      key: "intake_token",
      label: "Onboarding",
      className: "hidden lg:table-cell",
      render: (row) => {
        const client = row as unknown as Client;
        if (!client.email || !client.intake_token) return null;
        const hasResponded = (client.client_intakes?.length ?? 0) > 0;
        if (hasResponded) {
          return (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-md whitespace-nowrap">
              Responded
            </span>
          );
        }
        if (client.intake_sent_at) {
          return (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-md whitespace-nowrap">
              Sent {new Date(client.intake_sent_at).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}
            </span>
          );
        }
        return (
          <button
            onClick={(e) => { e.stopPropagation(); sendIntakeEmail(row); }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground border border-border rounded-md px-2 py-0.5 hover:text-brand-gold hover:border-brand-gold/40 transition-colors whitespace-nowrap"
          >
            <Mail size={10} />Send onboarding
          </button>
        );
      },
    },
  ];

  function intakeUrl(token: string) {
    return `${window.location.origin}/intake/${token}`;
  }

  async function copyIntakeLink(row: Record<string, unknown>) {
    const token = row.intake_token as string | null | undefined;
    if (!token) return;
    await navigator.clipboard.writeText(intakeUrl(token));
    setIntakeCopiedId(String(row.id));
    setTimeout(() => setIntakeCopiedId(null), 2000);
  }

  async function sendIntakeEmail(row: Record<string, unknown>) {
    const id = String(row.id);
    const res = await fetch(`/api/admin/clients/${id}/send-intake`, { method: "POST" });
    if (res.ok) {
      setIntakeEmailSentId(id);
      setTimeout(() => setIntakeEmailSentId(null), 3000);
      setClients((prev) => prev.map((c) => c.id === id ? { ...c, intake_sent_at: new Date().toISOString() } : c));
    }
  }

  function shareIntakeWhatsApp(row: Record<string, unknown>) {
    const token = row.intake_token as string | null | undefined;
    if (!token) return;
    const name = String(row.name ?? "there").split(" ")[0];
    const url = intakeUrl(token);
    const msg = `Hello ${name},\n\nTo help us understand your project better, please fill in this short requirements form:\n${url}\n\nIt only takes a few minutes and will help us prepare for our conversation.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  }

  const clientActions: RowAction<Record<string, unknown>>[] = [
    {
      label: "Open full record",
      icon: <BookOpen size={13} />,
      onClick: (row) => router.push(`/admin/clients/${String(row.id)}`),
    },
    {
      label: "Quick view",
      icon: <PanelRightOpen size={13} />,
      onClick: (row) => setPanelClientId(String(row.id)),
    },
    {
      label: "Edit",
      icon: <Pencil size={13} />,
      onClick: (row) => openEdit(row as unknown as Client),
    },
    {
      label: (row) => intakeCopiedId === String(row.id) ? "Copied!" : "Copy intake link",
      icon: (row) => intakeCopiedId === String(row.id) ? <ClipboardCheck size={13} /> : <Copy size={13} />,
      onClick: (row) => copyIntakeLink(row),
      hidden: (row) => !row.intake_token,
    },
    {
      label: (row) => intakeEmailSentId === String(row.id) ? "Email sent!" : "Send intake via email",
      icon: (row) => intakeEmailSentId === String(row.id) ? <ClipboardCheck size={13} className="text-emerald-500" /> : <Mail size={13} />,
      onClick: (row) => sendIntakeEmail(row),
      hidden: (row) => !row.intake_token || !row.email,
    },
    {
      label: "Share intake via WhatsApp",
      icon: <Share2 size={13} />,
      onClick: (row) => shareIntakeWhatsApp(row),
      hidden: (row) => !row.intake_token,
    },
    {
      label: "Delete",
      icon: <Trash2 size={13} />,
      destructive: true,
      onClick: (row) => handleDelete(row as unknown as Client),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Clients</h1>
          <p className="text-sm text-muted-foreground mt-1">Everyone you work with.</p>
        </div>
        <button onClick={openCreate} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-brand-gold text-brand-navy font-semibold text-sm hover:bg-brand-gold-hover transition-colors">
          <UserPlus size={15} />Add Client
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard loading={loading} title="Total Clients" value={clients.length} icon={Users} accent={{ bg: "bg-blue-400/10", text: "text-blue-400" }} />
        <StatCard loading={loading} title="Active" value={clients.filter((c) => c.classification === "active").length} icon={Users} accent={{ bg: "bg-emerald-400/10", text: "text-emerald-400" }} />
        <StatCard loading={loading} title="Leads" value={clients.filter((c) => c.classification === "lead").length} icon={Users} accent={{ bg: "bg-brand-gold/10", text: "text-brand-gold" }} />
        <StatCard loading={loading} title="Gone quiet" value={clients.filter((c) => c.classification === "ghost").length} icon={Users} accent={{ bg: "bg-amber-400/10", text: "text-amber-400" }} />
      </div>

      <Card className="overflow-hidden">
        <DataTable
          columns={clientColumns}
          data={displayClients as unknown as Record<string, unknown>[]}
          actions={clientActions}
          searchable
          searchPlaceholder="Search clients…"
          searchKeys={["name", "company", "email", "phone"]}
          filters={[CLASSIFICATION_FILTER]}
          activeFilters={{ classification: classFilter }}
          onFilterChange={(_, v) => setClassFilter(v)}
          exportName="clients"
          loading={loading} emptyMessage={"No clients in this segment."}
        />
      </Card>

      <QuickClientPanel clientId={panelClientId} onClose={() => setPanelClientId(null)} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editTarget ? "Edit Client" : "Add Client"}</DialogTitle></DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Name *</Label>
                <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Company</Label>
                <Input value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  onBlur={(e) => setForm((f) => ({ ...f, phone: normalisePhone(e.target.value) }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Classification</Label>
                <Select value={form.classification} onValueChange={(v) => v && setForm((f) => ({ ...f, classification: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.keys(classificationColors).map((c) => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Source</Label>
                <Select value={form.source} onValueChange={(v) => v && setForm((f) => ({ ...f, source: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{["direct", "contact_form", "referral", "social", "other"].map((s) => <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Additional context…" />
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving || !form.name} className="bg-brand-gold text-brand-navy hover:bg-brand-gold-hover">
                {saving ? "Saving…" : editTarget ? "Save Changes" : "Add Client"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
