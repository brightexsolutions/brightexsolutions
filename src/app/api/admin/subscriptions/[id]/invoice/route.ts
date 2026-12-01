/**
 * POST /api/admin/subscriptions/[id]/invoice
 *
 * Drafts the invoice that recovers a subscription's upcoming renewal from the
 * client it belongs to. One invoice per renewal date.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidTeamMember } from "@/lib/role-guard";
import { logAction } from "@/lib/audit";
import { BILLABLE_SUBSCRIPTION_COLUMNS, raiseSubscriptionInvoice, type BillableSubscription } from "@/lib/retainer";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  const supabase = createAdminClient();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidTeamMember(user); if (blocked) return blocked;

  const { id } = await params;
  const { data: sub } = await supabase.from("subscriptions").select(BILLABLE_SUBSCRIPTION_COLUMNS).eq("id", id).is("deleted_at", null).single();
  if (!sub) return NextResponse.json({ error: "Subscription not found" }, { status: 404 });

  const raised = await raiseSubscriptionInvoice(supabase, sub as unknown as BillableSubscription);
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
    notes: `Renewal invoice for ${sub.name}, drafted by hand`,
  });

  return NextResponse.json({ data: raised }, { status: 201 });
}
