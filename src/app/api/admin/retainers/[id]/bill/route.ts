/**
 * POST /api/admin/retainers/[id]/bill
 *
 * Raises the retainer's next unbilled period now, as a draft, without waiting
 * for the cron. Used to bill a period early, and to catch up a retainer that
 * was set up after its period began.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidTeamMember } from "@/lib/role-guard";
import { logAction } from "@/lib/audit";
import { RETAINER_PROJECT_COLUMNS, periodLabel, raiseRetainerInvoice, type RetainerProject } from "@/lib/retainer";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidTeamMember(user); if (blocked) return blocked;

  const { id } = await params;
  const { data: project } = await supabase.from("projects").select(RETAINER_PROJECT_COLUMNS).eq("id", id).is("deleted_at", null).single();
  if (!project || !project.is_retainer) return NextResponse.json({ error: "Retainer not found" }, { status: 404 });
  if (project.retainer_status === "ended") return NextResponse.json({ error: "This retainer has ended" }, { status: 409 });
  if (project.retainer_status === "paused") return NextResponse.json({ error: "Billing is paused. Resume it before drafting an invoice." }, { status: 409 });

  const raised = await raiseRetainerInvoice(supabase, project as unknown as RetainerProject);
  if (!raised.ok) {
    return NextResponse.json({ error: raised.message }, { status: raised.reason === "error" ? 500 : 409 });
  }

  await logAction({
    actor_id: user.id,
    actor_name: user.email ?? user.id,
    action: "created",
    entity_type: "invoice",
    entity_id: raised.invoice.id,
    entity_label: raised.invoice.invoice_number,
    notes: `Retainer invoice for ${project.name}${raised.period ? `, ${periodLabel(raised.period.start, raised.period.end)}` : ""}, drafted by hand`,
  });

  return NextResponse.json({ data: raised }, { status: 201 });
}
