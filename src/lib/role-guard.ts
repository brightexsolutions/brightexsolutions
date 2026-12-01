import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { DEV_AUTH_BYPASS, DEV_USER } from "@/lib/dev-auth";

// Roles that are limited team portals: NOT the business owner / admin.
export const TEAM_ROLE_NAMES = ["finance", "marketing", "support", "subcontractor"] as const;
export type TeamRole = (typeof TEAM_ROLE_NAMES)[number];

const TEAM_ROLES = new Set<string>(TEAM_ROLE_NAMES);

export function isTeamRole(value: unknown): value is TeamRole {
  return typeof value === "string" && TEAM_ROLES.has(value);
}

/**
 * The owner allow-list: Supabase auth user ids, comma separated, in the
 * server-only env var OWNER_USER_IDS. A user id cannot be changed by the
 * account holder, so this is safe to trust. Unset means nobody is the owner.
 */
const OWNER_USER_IDS = new Set(
  (process.env.OWNER_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean)
);

type RoleCarrier = Pick<User, "id" | "app_metadata"> | null | undefined;

/**
 * True only for an account on the owner allow-list (or the local dev bypass
 * user, which exists only under `next dev` with DEV_AUTH_BYPASS=1).
 *
 * The owner is identified positively. An account that merely lacks a role is
 * NOT the owner.
 */
export function isOwner(user: RoleCarrier): boolean {
  if (!user?.id) return false;
  if (DEV_AUTH_BYPASS && user.id === DEV_USER.id) return true;
  return OWNER_USER_IDS.has(user.id.toLowerCase());
}

/**
 * The team role of a signed-in user, null for the owner, and "restricted" for
 * everyone else.
 *
 * `app_metadata.app_role` is the authoritative team claim: only the service
 * role can write it, and /api/team/register sets it from the invite record.
 * Nothing in `user_metadata` is read, because the account holder can edit it.
 *
 * "restricted" covers an invited member who has not finished registering, an
 * account with a role this file does not know, and any other signed-in account
 * (for example a self sign-up). It is refused everywhere.
 */
export function teamRoleOf(user: RoleCarrier): TeamRole | "restricted" | null {
  if (isOwner(user)) return null;
  const appRole = user?.app_metadata?.app_role;
  return isTeamRole(appRole) ? appRole : "restricted";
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
 * Returns a 403 response unless the user is the owner.
 * Usage: const blocked = forbidTeamMember(user); if (blocked) return blocked;
 */
export function forbidTeamMember(user: RoleCarrier) {
  return forbidUnlessRole(user);
}
