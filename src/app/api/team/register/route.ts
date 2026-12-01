import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { isOwner, isTeamRole } from "@/lib/role-guard";

type Invite = {
  id: string;
  email: string;
  name: string;
  role: string;
  accepted: boolean | null;
  expires_at: string | null;
};

// Called by the join page after a team member sets their password.
// Creates the team_members record, sets app_metadata.app_role for secure
// JWT claims, and marks the invite as accepted.
//
// The role and name come from the team_invites row the owner created, matched
// on the caller's confirmed email. Nothing is read from user_metadata: the
// account holder can edit that, so it must never decide a role.
export async function POST() {
  const { data: { user }, error: authError } = await (await createClient()).auth.getUser();
  if (!user || authError) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });

  // The owner is never a team member, and an unconfirmed address proves nothing.
  if (isOwner(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const email = user.email?.trim().toLowerCase();
  if (!email || !user.email_confirmed_at) {
    return NextResponse.json({ error: "No open invite for this account." }, { status: 403 });
  }

  const supabase = createAdminClient();

  // Invites keep the address as the owner typed it, so match without case.
  // The LIKE wildcards are escaped and the result is checked again exactly.
  const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: candidates, error: inviteError } = await supabase
    .from("team_invites")
    .select("id, email, name, role, accepted, expires_at")
    .ilike("email", pattern)
    .order("created_at", { ascending: false });

  if (inviteError) {
    console.error("[team/register] invite lookup failed:", inviteError);
    return NextResponse.json({ error: "Could not complete registration." }, { status: 500 });
  }

  const now = Date.now();
  const invite = ((candidates ?? []) as Invite[]).find(
    (i) =>
      i.email.trim().toLowerCase() === email &&
      !i.accepted &&
      (!i.expires_at || new Date(i.expires_at).getTime() > now)
  );

  if (!invite || !isTeamRole(invite.role)) {
    return NextResponse.json({ error: "No open invite for this account." }, { status: 403 });
  }

  const { role, name } = invite;

  // Create the team_members record, or bring an existing one (for example a
  // removed member the owner has invited again) in line with the invite.
  const { data: existing, error: existingError } = await supabase
    .from("team_members")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingError) {
    console.error("[team/register] member lookup failed:", existingError);
    return NextResponse.json({ error: "Could not complete registration." }, { status: 500 });
  }

  const { error: memberError } = existing
    ? await supabase
        .from("team_members")
        .update({ role, active: true, deleted_at: null })
        .eq("id", existing.id)
    : await supabase.from("team_members").insert({
        user_id: user.id,
        name,
        email,
        role,
        active: true,
      });

  if (memberError) {
    console.error("[team/register] member write failed:", memberError);
    return NextResponse.json({ error: "Could not complete registration." }, { status: 500 });
  }

  // Set app_metadata.app_role: this is the authoritative server-side claim
  // used by the proxy and the API role guard. Only the service role can write this.
  const { error: roleError } = await supabase.auth.admin.updateUserById(user.id, {
    app_metadata: { app_role: role },
  });

  if (roleError) {
    console.error("[team/register] app_role write failed:", roleError);
    return NextResponse.json({ error: "Could not complete registration." }, { status: 500 });
  }

  // Close the invite so it cannot be used again
  await supabase
    .from("team_invites")
    .update({ accepted: true, accepted_at: new Date().toISOString() })
    .eq("id", invite.id);

  return NextResponse.json({ success: true, role });
}
