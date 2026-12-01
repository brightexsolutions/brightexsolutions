/**
 * PATCH /api/admin/retainers/[id]
 *
 * Changes to a running retainer: pause, resume, end, a new rate, or a
 * corrected billing date. [id] is the retainer's project id.
 *
 * A rate change is recorded in consultancy_rate_history and applies from the
 * next period raised; invoices that already exist are never rewritten.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidTeamMember } from "@/lib/role-guard";
import { logAction } from "@/lib/audit";
import { formatDate, periodAmount, todayIso, type RetainerCycle } from "@/lib/retainer";
import { transporter, SENDERS } from "@/lib/mail";
import { BUSINESS_PHONE, whatsappUrl } from "@/lib/constants";
import { emailTemplate, emailParagraph, emailInfoCard, emailDivider, emailSignoff, escapeHtml } from "@/lib/email-templates";
import { resolveCc } from "@/lib/cc-recipients";
import { greetingName } from "@/lib/greeting";

const UpdateRetainerSchema = z.object({
  action: z.enum(["pause", "resume", "end"]).optional(),
  monthly_rate: z.number().positive().optional(),
  rate_effective_from: z.string().date().optional(),
  rate_notes: z.string().max(500).trim().optional(),
  cycle: z.enum(["monthly", "quarterly", "yearly"]).optional(),
  next_billing_date: z.string().date().optional(),
  due_days: z.number().int().min(0).max(90).optional(),
  scope: z.string().max(2000).trim().optional(),
  // For action "end".
  end_date: z.string().date().optional(),
  end_reason: z.string().max(500).trim().optional(),
  cancel_drafts: z.boolean().optional(),
  notify_client: z.boolean().optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidTeamMember(user); if (blocked) return blocked;

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const result = UpdateRetainerSchema.safeParse(body);
  if (!result.success) return NextResponse.json({ error: "Invalid input", details: result.error.flatten() }, { status: 400 });
  const input = result.data;

  const { data: before } = await supabase.from("projects").select("*").eq("id", id).single();
  if (!before || !before.is_retainer) return NextResponse.json({ error: "Retainer not found" }, { status: 404 });

  const update: Record<string, unknown> = {};
  const notes: string[] = [];
  let endDate: string | null = null;
  let endsLater = false;

  if (input.action === "pause") {
    update.retainer_status = "paused";
    notes.push("Billing paused");
  } else if (input.action === "resume") {
    // Also how an ended retainer is reopened and a scheduled ending withdrawn.
    update.retainer_status = "active";
    update.retainer_ended_on = null;
    update.retainer_end_reason = null;
    if (before.retainer_status === "ended") update.status = "live";
    // Resume from today rather than from where it stopped: the gap was not
    // worked, so it is not billed. Back-billing is a decision, made by setting
    // the date by hand.
    if (!input.next_billing_date && (!before.retainer_next_billing_date || before.retainer_next_billing_date < todayIso())) {
      update.retainer_next_billing_date = todayIso();
    }
    notes.push(before.retainer_status === "ended" ? "Retainer reopened" : before.retainer_ended_on ? "Ending withdrawn" : "Billing resumed");
  } else if (input.action === "end") {
    // The last day of service. Today or earlier ends it now; a later date
    // leaves it running, and billing, until that day.
    endDate = input.end_date ?? todayIso();
    endsLater = endDate > todayIso();
    update.retainer_ended_on = endDate;
    update.retainer_end_reason = input.end_reason || null;
    if (!endsLater) {
      update.retainer_status = "ended";
      update.status = "completed";
    }
    notes.push(endsLater ? `Retainer set to end on ${formatDate(endDate)}` : `Retainer ended, last day ${formatDate(endDate)}`);
    if (input.end_reason) notes.push(`Reason: ${input.end_reason}`);
  }

  const cycle = (input.cycle ?? before.retainer_cycle ?? "monthly") as RetainerCycle;
  if (input.cycle) update.retainer_cycle = input.cycle;
  if (input.next_billing_date) update.retainer_next_billing_date = input.next_billing_date;
  if (input.due_days !== undefined) update.retainer_due_days = input.due_days;
  if (input.scope !== undefined) update.retainer_scope = input.scope || null;

  const rate = input.monthly_rate ?? (before.monthly_rate != null ? Number(before.monthly_rate) : null);
  if (input.monthly_rate !== undefined) update.monthly_rate = input.monthly_rate;
  if (rate != null && (input.monthly_rate !== undefined || input.cycle)) {
    update.retainer_amount = periodAmount(rate, cycle);
  }

  if (Object.keys(update).length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  const { data, error } = await supabase.from("projects").update(update).eq("id", id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (input.monthly_rate !== undefined && Number(before.monthly_rate) !== input.monthly_rate) {
    await supabase.from("consultancy_rate_history").insert({
      project_id: id,
      monthly_rate: input.monthly_rate,
      effective_from: input.rate_effective_from ?? todayIso(),
      notes: input.rate_notes || null,
    });
    notes.push(`Rate changed from KES ${Number(before.monthly_rate ?? 0).toLocaleString("en-KE")} to KES ${input.monthly_rate.toLocaleString("en-KE")} a month`);
  }

  // ── Ending: unsent drafts, and telling the client ──────────────────────────
  let cancelledDrafts = 0;
  let emailed = false;
  if (input.action === "end" && endDate) {
    if (input.cancel_drafts) {
      // Only drafts. An invoice that has been sent is a claim the client has
      // seen, and ending the retainer does not withdraw it.
      const { data: cancelled } = await supabase
        .from("invoices")
        .update({ status: "cancelled" })
        .eq("project_id", id)
        .eq("status", "draft")
        .not("retainer_period_start", "is", null)
        .is("deleted_at", null)
        .select("id");
      cancelledDrafts = cancelled?.length ?? 0;
      if (cancelledDrafts) notes.push(`${cancelledDrafts} unsent draft invoice${cancelledDrafts === 1 ? "" : "s"} cancelled`);
    }

    if (input.notify_client && before.client_id) {
      const { data: client } = await supabase.from("clients").select("name, company, email").eq("id", before.client_id).single();
      if (client?.email) {
        const html = emailTemplate({
          title: `Your retainer with us is ending: ${before.name}`,
          subtitle: before.name as string,
          preheader: `${before.name} ends on ${formatDate(endDate)}`,
          heroLabel: "Retainer ending",
          heroTitle: `Thank you,\n${greetingName(client.name as string, client.company as string | null)}.`,
          body:
            emailParagraph(`This confirms that <strong>${escapeHtml(before.name as string)}</strong> ${endsLater ? "will end" : "has ended"}, with <strong>${formatDate(endDate)}</strong> as its last day.`) +
            emailInfoCard("📁", "Retainer", escapeHtml(before.name as string)) +
            emailInfoCard("📅", "Last day", formatDate(endDate)) +
            emailParagraph("No further retainer invoices will be raised after that date. Any invoice already sent to you remains payable as normal.") +
            emailDivider() +
            emailParagraph(
              `It has been a pleasure looking after this for you. If you need us again, reply to this email or reach us on WhatsApp: <a href="${whatsappUrl()}" style="color:#f9a825;font-weight:600">${BUSINESS_PHONE}</a>`
            ) +
            emailSignoff(),
        });
        emailed = await transporter.sendMail({
          from: SENDERS.info,
          to: client.email as string,
          cc: await resolveCc({ clientId: before.client_id as string, scope: "projects", to: client.email as string }),
          subject: `Your retainer with us is ending: ${before.name}`,
          html,
        }).then(() => true).catch(() => false);
      }
    }
  }

  if (input.action && before.client_id) {
    await supabase.from("communications").insert({
      client_id: before.client_id,
      type: "email",
      subject: emailed ? `Retainer ending notice sent: ${before.name}, last day ${formatDate(endDate as string)}` : `${notes[0]}: ${before.name} (client not emailed)`,
      direction: "out",
      status: emailed ? "sent" : "logged",
    });
  }

  await logAction({
    actor_id: user.id,
    actor_name: user.email ?? user.id,
    action: "updated",
    entity_type: "project",
    entity_id: id,
    entity_label: before.name,
    notes: notes.join(" · ") || "Retainer terms updated",
  });

  return NextResponse.json({ data, cancelled_drafts: cancelledDrafts, emailed, ends_later: endsLater });
}
