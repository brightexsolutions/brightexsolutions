/**
 * POST /api/admin/clients/[id]/retainer
 *
 * Puts a client on a retainer. The common case is a client whose one-time
 * build has finished and who is staying on for upkeep: pass from_project_id
 * and the retainer is recorded as continuing from that project, which is left
 * exactly as it was.
 *
 * In one step this creates the retainer (a project with is_retainer = true),
 * records its opening rate, marks the client active, optionally raises the
 * first period's invoice as a draft, and optionally emails the client a
 * confirmation of the arrangement. Every later period is raised by
 * /api/cron/recurring-billing.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidTeamMember } from "@/lib/role-guard";
import { logAction } from "@/lib/audit";
import { transporter, SENDERS } from "@/lib/mail";
import { BUSINESS_PHONE, whatsappUrl } from "@/lib/constants";
import { emailTemplate, emailParagraph, emailInfoCard, emailDivider, emailSignoff, escapeHtml } from "@/lib/email-templates";
import { resolveCc } from "@/lib/cc-recipients";
import { greetingName } from "@/lib/greeting";
import {
  CYCLE_ADJECTIVE, CYCLE_LABEL, RETAINER_PROJECT_COLUMNS,
  formatDate, periodAmount, raiseRetainerInvoice, type RetainerProject,
} from "@/lib/retainer";

const StartRetainerSchema = z.object({
  name: z.string().min(1).max(200).trim(),
  monthly_rate: z.number().positive(),
  cycle: z.enum(["monthly", "quarterly", "yearly"]).default("monthly"),
  start_date: z.string().date(),
  due_days: z.number().int().min(0).max(90).default(7),
  scope: z.string().max(2000).trim().optional(),
  from_project_id: z.string().uuid().optional(),
  source_document_id: z.string().uuid().optional(),
  raise_first_invoice: z.boolean().default(true),
  notify_client: z.boolean().default(false),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidTeamMember(user); if (blocked) return blocked;

  const { id: clientId } = await params;
  const body = await request.json().catch(() => ({}));
  const result = StartRetainerSchema.safeParse(body);
  if (!result.success) return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });
  const input = result.data;

  const { data: client } = await supabase
    .from("clients").select("id, name, company, email, classification").eq("id", clientId).is("deleted_at", null).single();
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  let fromProject: { id: string; name: string; type: string | null } | null = null;
  if (input.from_project_id) {
    const { data } = await supabase
      .from("projects").select("id, name, type, client_id").eq("id", input.from_project_id).single();
    if (!data || data.client_id !== clientId) {
      return NextResponse.json({ error: "That project does not belong to this client" }, { status: 400 });
    }
    fromProject = data;
  }

  const amount = periodAmount(input.monthly_rate, input.cycle);

  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      client_id: clientId,
      name: input.name,
      type: fromProject?.type ?? "retainer",
      status: "live",
      start_date: input.start_date,
      is_retainer: true,
      retainer_cycle: input.cycle,
      monthly_rate: input.monthly_rate,
      retainer_status: "active",
      retainer_started_on: input.start_date,
      retainer_next_billing_date: input.start_date,
      retainer_amount: amount,
      retainer_due_days: input.due_days,
      retainer_scope: input.scope || null,
      converted_from_project_id: fromProject?.id ?? null,
      source_document_id: input.source_document_id ?? null,
    })
    .select(RETAINER_PROJECT_COLUMNS)
    .single();
  if (error || !project) return NextResponse.json({ error: error?.message ?? "Could not create the retainer" }, { status: 500 });

  await supabase.from("consultancy_rate_history").insert({
    project_id: project.id,
    monthly_rate: input.monthly_rate,
    effective_from: input.start_date,
    notes: fromProject ? `Retainer started, continuing from "${fromProject.name}"` : "Retainer started",
  });

  // A client on a retainer is an active client, whatever they were before
  // (typically "past", once the build was handed over).
  if (client.classification !== "active") {
    await supabase.from("clients").update({ classification: "active" }).eq("id", clientId);
  }

  let firstInvoice: { id: string; invoice_number: string; total: number; due_date: string | null } | null = null;
  let invoiceNote: string | null = null;
  if (input.raise_first_invoice) {
    const raised = await raiseRetainerInvoice(supabase, project as unknown as RetainerProject);
    if (raised.ok) firstInvoice = raised.invoice;
    else invoiceNote = raised.message;
  }

  const feeLine = `KES ${amount.toLocaleString("en-KE")} per ${CYCLE_LABEL[input.cycle]}`;

  // On the client's record either way, so the arrangement has a dated entry in
  // their history even when no email goes out.
  let emailed = false;
  if (input.notify_client && client.email) {
    const html = emailTemplate({
      title: `Your retainer with us: ${input.name}`,
      subtitle: input.name,
      preheader: `${input.name} starts ${formatDate(input.start_date)}`,
      heroLabel: "Retainer confirmation",
      heroTitle: `You're all set,\n${greetingName(client.name, client.company)}.`,
      body:
        emailParagraph(
          fromProject
            ? `Now that <strong>${escapeHtml(fromProject.name)}</strong> is complete, we're glad to keep looking after it for you. This confirms the ongoing arrangement we agreed.`
            : "This confirms the ongoing arrangement we agreed."
        ) +
        emailInfoCard("📁", "Retainer", escapeHtml(input.name)) +
        emailInfoCard("📅", "Starts", formatDate(input.start_date)) +
        emailInfoCard("💳", "Fee", `${feeLine}, invoiced at the start of each ${CYCLE_LABEL[input.cycle]}`) +
        (input.scope ? emailInfoCard("✅", "What it covers", escapeHtml(input.scope)) : "") +
        emailDivider() +
        emailParagraph(
          `You'll receive an invoice from us at the start of each ${CYCLE_LABEL[input.cycle]}, payable within ${input.due_days} days. ` +
          `Questions at any point? Reply to this email or reach us on WhatsApp: <a href="${whatsappUrl()}" style="color:#f9a825;font-weight:600">${BUSINESS_PHONE}</a>`
        ) +
        emailSignoff(),
    });
    emailed = await transporter.sendMail({
      from: SENDERS.info,
      to: client.email,
      cc: await resolveCc({ clientId, scope: "projects", to: client.email }),
      subject: `Your retainer with us: ${input.name}`,
      html,
    }).then(() => true).catch(() => false);
  }

  await supabase.from("communications").insert({
    client_id: clientId,
    type: "email",
    subject: emailed
      ? `Retainer confirmation sent: ${input.name} · ${feeLine}`
      : `Retainer started: ${input.name} · ${feeLine} (client not emailed)`,
    direction: "out",
    status: emailed ? "sent" : "logged",
  });

  await logAction({
    actor_id: user.id,
    actor_name: user.email ?? user.id,
    action: "created",
    entity_type: "project",
    entity_id: project.id,
    entity_label: input.name,
    notes: [
      `${CYCLE_ADJECTIVE[input.cycle]} retainer for ${client.company || client.name}, ${feeLine}`,
      fromProject ? `continuing from "${fromProject.name}"` : null,
      firstInvoice ? `first invoice ${firstInvoice.invoice_number} drafted` : null,
    ].filter(Boolean).join(" · "),
  });

  return NextResponse.json({
    data: { project, first_invoice: firstInvoice, invoice_note: invoiceNote, emailed },
  }, { status: 201 });
}
