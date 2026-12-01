import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Roles that are limited team portals: NOT the business owner / admin.
export const TEAM_ROLE_NAMES = ["finance", "marketing", "support", "subcontractor"] as const;
export type TeamRole = (typeof TEAM_ROLE_NAMES)[number];

const TEAM_ROLES = new Set<string>(TEAM_ROLE_NAMES);

type RoleCarrier = Pick<User, "app_metadata" | "user_metadata"> | null | undefined;

/**
 * The team role of a signed-in user, or null for the owner.
 *
 * `app_metadata.app_role` is the authoritative claim (only the service role
 * can write it). The owner has none. A role this file does not know is
 * treated as "restricted" rather than as the owner.
 *
 * An invited member who has not finished registering has no `app_role` yet,
 * only the `user_metadata.role` the invite carried. That value is editable by
 * the user, so it is never used to grant anything: it only marks the account
 * as "restricted", which is refused everywhere.
 */
export function teamRoleOf(user: RoleCarrier): TeamRole | "restricted" | null {
  const appRole = user?.app_metadata?.app_role as string | undefined;
  if (appRole) return TEAM_ROLES.has(appRole) ? (appRole as TeamRole) : "restricted";
  const invitedRole = user?.user_metadata?.role as string | undefined;
  if (invitedRole && TEAM_ROLES.has(invitedRole)) return "restricted";
  return null;
}

/**
 * Role check for admin API handlers. Call it right after the 401 check.
 *
 * The owner is always allowed. A team member is allowed only when their role
 * is listed; with no list the handler is owner only. Returns a 403 response to
 * send back, or null when the caller may continue.
 *
 * Usage: const blocked = forbidUnlessRole(user, ["finance"]); if (blocked) return blocked;
 */
export function forbidUnlessRole(user: RoleCarrier, allowed: readonly TeamRole[] = []) {
  const role = teamRoleOf(user);
  if (role === null) return null;
  if (role !== "restricted" && allowed.includes(role)) return null;
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/**
 * Returns a 403 response if the user is a team member (not an admin).
 * Returns null if the user is allowed through (admin / owner).
 * Usage: const blocked = forbidTeamMember(user); if (blocked) return blocked;
 */
export function forbidTeamMember(user: RoleCarrier) {
  return forbidUnlessRole(user);
}
