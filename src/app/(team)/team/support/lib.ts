import { Calendar, Mail, MessageSquare, Phone, type LucideIcon } from "lucide-react";

export type Client = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  classification: string;
  last_contacted_at?: string | null;
};

export type Sale = {
  id: string;
  client_id?: string | null;
  service: string | null;
  estimated_value: number | null;
  status: string;
  notes: string | null;
  created_at: string;
  clients: { id: string; name: string; company: string | null; email: string | null } | null;
};

export type Comm = {
  id: string;
  type: string;
  subject: string | null;
  body: string | null;
  direction: string;
  sent_at: string;
  status: string;
  clients: { id: string; name: string; company: string | null } | null;
};

export type LoadState = "loading" | "ready" | "forbidden" | "error";

/** GET a list from an admin endpoint, with the three outcomes a page needs. */
export async function fetchList<T>(url: string): Promise<{ state: LoadState; rows: T[] }> {
  try {
    const res = await fetch(url);
    if (res.status === 401 || res.status === 403) return { state: "forbidden", rows: [] };
    if (!res.ok) return { state: "error", rows: [] };
    const json = await res.json().catch(() => ({}));
    return { state: "ready", rows: (json.data ?? []) as T[] };
  } catch {
    return { state: "error", rows: [] };
  }
}

// ── Clients ──────────────────────────────────────────────────────────────────

export const CLASSIFICATION: Record<string, { label: string; plural: string; dot: string; badge: string }> = {
  active: { label: "Active", plural: "Active", dot: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
  lead: { label: "Lead", plural: "Leads", dot: "bg-amber-500", badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" },
  qualified: { label: "Qualified", plural: "Qualified", dot: "bg-blue-500", badge: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  past: { label: "Past", plural: "Past", dot: "bg-purple-500", badge: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400" },
  ghost: { label: "Gone quiet", plural: "Gone quiet", dot: "bg-slate-400", badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  unqualified: { label: "Not a fit", plural: "Not a fit", dot: "bg-slate-300", badge: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" },
};

export const FOLLOW_UP_DAYS = 14;

export function daysSinceContact(client: Client, now: number): number | null {
  if (!client.last_contacted_at) return null;
  return Math.max(0, Math.floor((now - new Date(client.last_contacted_at).getTime()) / 86400000));
}

/** A live relationship nobody has spoken to in two weeks, or ever. */
export function needsFollowUp(client: Client, now: number) {
  if (!["active", "lead", "qualified"].includes(client.classification)) return false;
  const days = daysSinceContact(client, now);
  return days === null || days >= FOLLOW_UP_DAYS;
}

/** wa.me wants the full international number; local 07xx numbers get Kenya's code. */
export function waLink(phone: string) {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `254${digits.slice(1)}`;
  return `https://wa.me/${digits}`;
}

// ── Pipeline ─────────────────────────────────────────────────────────────────

export const STAGES = ["lead", "qualified", "proposal", "negotiation", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE: Record<Stage, { label: string; dot: string; badge: string }> = {
  lead: { label: "Lead", dot: "bg-slate-400", badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  qualified: { label: "Qualified", dot: "bg-blue-500", badge: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  proposal: { label: "Proposal", dot: "bg-purple-500", badge: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400" },
  negotiation: { label: "Negotiation", dot: "bg-amber-500", badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" },
  won: { label: "Won", dot: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
  lost: { label: "Lost", dot: "bg-red-500", badge: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
};

export function stageOf(sale: Sale): Stage {
  return (STAGES as readonly string[]).includes(sale.status) ? (sale.status as Stage) : "lead";
}

export const kes = (n: number | null | undefined) => (n == null ? "No value set" : `KES ${Number(n).toLocaleString("en-KE")}`);

// ── Contact log ──────────────────────────────────────────────────────────────

export const COMM_TYPES = ["call", "whatsapp", "email", "meeting"] as const;
export type CommType = (typeof COMM_TYPES)[number];

export const COMM_TYPE: Record<CommType, { label: string; icon: LucideIcon; dot: string }> = {
  call: { label: "Call", icon: Phone, dot: "bg-purple-500" },
  whatsapp: { label: "WhatsApp", icon: MessageSquare, dot: "bg-green-500" },
  email: { label: "Email", icon: Mail, dot: "bg-blue-500" },
  meeting: { label: "Meeting", icon: Calendar, dot: "bg-amber-500" },
};
