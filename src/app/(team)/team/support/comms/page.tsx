"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageSquare, Plus, Search } from "lucide-react";
import { FirstSteps } from "@/components/team/first-steps";
import { PageState, controlClass, primaryButton } from "@/components/team/form";
import { StatusFilter, type StatusFilterOption } from "@/components/team/status-filter";
import { cn } from "@/lib/utils";
import { COMM_TYPE, COMM_TYPES, fetchList, type Client, type Comm, type CommType, type LoadState } from "../lib";
import { LogContactDialog } from "../log-contact-dialog";

type Filter = "all" | CommType;

function dayLabel(iso: string, today: Date) {
  const d = new Date(iso);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export default function SupportCommsPage() {
  const [today] = useState(() => new Date());
  const [comms, setComms] = useState<Comm[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const fetchBoth = useCallback(async () => {
    const [m, c] = await Promise.all([fetchList<Comm>("/api/admin/communications"), fetchList<Client>("/api/admin/clients")]);
    return { state: m.state, comms: m.rows, clients: c.rows };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchBoth().then((result) => {
      if (cancelled) return;
      setComms(result.comms);
      setClients(result.clients);
      setLoadState(result.state);
    });
    return () => { cancelled = true; };
  }, [fetchBoth]);

  async function reload() {
    const result = await fetchBoth();
    setComms(result.comms);
    setClients(result.clients);
    setLoadState(result.state);
  }

  const q = query.trim().toLowerCase();
  const narrowed = comms.filter(
    (c) =>
      !q ||
      (c.clients?.name ?? "").toLowerCase().includes(q) ||
      (c.clients?.company ?? "").toLowerCase().includes(q) ||
      (c.subject ?? "").toLowerCase().includes(q) ||
      (c.body ?? "").toLowerCase().includes(q)
  );
  const options: StatusFilterOption<Filter>[] = [
    { value: "all", label: "All", count: narrowed.length },
    ...COMM_TYPES.map((t) => ({ value: t as Filter, label: COMM_TYPE[t].label, count: narrowed.filter((c) => c.type === t).length, dot: COMM_TYPE[t].dot })),
  ];
  const visible = (filter === "all" ? narrowed : narrowed.filter((c) => c.type === filter))
    .slice()
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at));

  // Group under day headings so the log reads as a timeline.
  const groups: { label: string; rows: Comm[] }[] = [];
  for (const comm of visible) {
    const label = dayLabel(comm.sent_at, today);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.rows.push(comm);
    else groups.push({ label, rows: [comm] });
  }

  const logButton = (text: string) => (
    <button type="button" onClick={() => setLogging(true)} className={cn(primaryButton, "shrink-0")}>
      <Plus size={15} /> {text}
    </button>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-foreground">Contact log</h1>
          <p className="text-sm text-muted-foreground mt-1">Every call, message, email and meeting with a client, newest first.</p>
        </div>
        {loadState === "ready" && comms.length > 0 && logButton("Log a contact")}
      </div>

      {loadState !== "ready" ? (
        <PageState state={loadState} what="the contact log" role="support" onRetry={() => { setLoadState("loading"); void reload(); }} />
      ) : comms.length === 0 ? (
        <FirstSteps
          title="Nothing logged yet"
          intro="The contact log is the shared memory of the support desk: whoever picks up next can see what was said last time."
          steps={[
            { title: "Log it straight after", body: "Finished a call or a WhatsApp chat? Record it while it is fresh." },
            { title: "Say what happens next", body: "Note what was agreed and who is doing what, not only that you spoke." },
            { title: "Find it later", body: "Search by client or by any word in the notes." },
          ]}
          action={logButton("Log the first contact")}
        />
      ) : (
        <>
          <StatusFilter options={options} value={filter} onChange={setFilter} label="Filter by type of contact" />
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by client, summary or notes" aria-label="Search the contact log" className={cn(controlClass, "pl-9 bg-card")} />
          </div>

          {groups.length === 0 ? (
            <div className="rounded-sm border border-border bg-card py-12 px-6 text-center text-sm text-muted-foreground">
              Nothing matches.
              <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="block mx-auto mt-3 font-medium text-foreground underline underline-offset-2">
                Show everything
              </button>
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.label}>
                <h2 className="text-xs font-semibold text-muted-foreground mb-2">{group.label}</h2>
                <ul className="rounded-sm border border-border bg-card divide-y divide-border overflow-hidden">
                  {group.rows.map((comm) => {
                    const meta = COMM_TYPE[comm.type as CommType];
                    const Icon = meta?.icon ?? MessageSquare;
                    const expanded = openId === comm.id;
                    return (
                      <li key={comm.id}>
                        <button type="button" aria-expanded={expanded} onClick={() => setOpenId(expanded ? null : comm.id)}
                          className="w-full flex items-start gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-muted/30 transition-colors">
                          <span className="size-8 rounded-full bg-muted flex items-center justify-center shrink-0 text-muted-foreground">
                            <Icon size={14} />
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="text-sm font-semibold text-foreground truncate">{comm.clients?.name ?? "No client"}</span>
                              <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                                {new Date(comm.sent_at).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {meta?.label ?? comm.type} · {comm.direction === "in" ? "they contacted us" : "we contacted them"}
                            </span>
                            {comm.subject && <span className="block text-sm text-foreground mt-1">{comm.subject}</span>}
                            {comm.body && (
                              <span className={cn("text-sm text-muted-foreground mt-1 whitespace-pre-wrap break-words", expanded ? "block" : "line-clamp-2")}>
                                {comm.body}
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </>
      )}

      {logging && (
        <LogContactDialog clients={clients} onClose={() => setLogging(false)} onLogged={(comm) => setComms((prev) => [comm, ...prev])} />
      )}
    </div>
  );
}
