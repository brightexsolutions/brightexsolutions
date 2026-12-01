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
import { periodAmount, todayIso, type RetainerCycle } from "@/lib/retainer";

const UpdateRetainerSchema = z.object({
  action: z.enum(["pause", "resume", "end"]).optional(),
  monthly_rate: z.number().positive().optional(),
  rate_effective_from: z.string().date().optional(),
  rate_notes: z.string().max(500).trim().optional(),
  cycle: z.enum(["monthly", "quarterly", "yearly"]).optional(),
  next_billing_date: z.string().date().optional(),
  due_days: z.number().int().min(0).max(90).optional(),
  scope: z.string().max(2000).trim().optional(),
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

  if (input.action === "pause") {
    update.retainer_status = "paused";
    notes.push("Billing paused");
  } else if (input.action === "resume") {
    update.retainer_status = "active";
    update.retainer_ended_on = null;
    // Resume from today rather than from where it stopped: the gap was not
    // worked, so it is not billed. Back-billing is a decision, made by setting
    // the date by hand.
    if (!input.next_billing_date && (!before.retainer_next_billing_date || before.retainer_next_billing_date < todayIso())) {
      update.retainer_next_billing_date = todayIso();
    }
    notes.push("Billing resumed");
  } else if (input.action === "end") {
    update.retainer_status = "ended";
    update.retainer_ended_on = todayIso();
    update.status = "completed";
    notes.push("Retainer ended");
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

  if (input.action && before.client_id) {
    await supabase.from("communications").insert({
      client_id: before.client_id,
      type: "email",
      subject: `${notes[0]}: ${before.name} (client not emailed)`,
      direction: "out",
      status: "logged",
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

  return NextResponse.json({ data });
}
