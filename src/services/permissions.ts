/**
 * Role-based access control helpers (design §2.3, §7.4).
 *
 * IMPORTANT: UI hiding is a convenience only — the real barrier is RLS in
 * Supabase. These helpers shape the menu and disable write controls; they are
 * never the sole security check.
 */
import type { RoleCode, DataScope } from '../types/database';
import type { MenuEntry } from '../types/domain';
import { MENU_CATALOGUE } from '../lib/constants';

/** True when the user holds the given role. */
export function hasRole(roles: RoleCode[], code: RoleCode): boolean {
  return roles.includes(code);
}

/** True when any of the expected roles is held. */
export function hasAnyRole(roles: RoleCode[], expected: RoleCode[]): boolean {
  return expected.some((role) => roles.includes(role));
}

/** Effective data scope: the widest scope among the user's roles. */
export function dataScope(roles: RoleCode[]): DataScope {
  if (hasRole(roles, 'admin')) return 'org';
  if (hasRole(roles, 'auditor')) return 'org_readonly';
  if (hasRole(roles, 'finance')) return 'approved_only';
  if (hasRole(roles, 'manager')) return 'hierarchy';
  return 'own';
}

/** Auditor (and any org_readonly scope) is strictly read-only. */
export function isReadOnly(roles: RoleCode[]): boolean {
  return hasRole(roles, 'auditor');
}

/** Can this user export reports? Auditors may export; config can narrow further. */
export function canExport(roles: RoleCode[], roleCanExportFlags: boolean[] = [true]): boolean {
  if (isReadOnly(roles)) return roleCanExportFlags.includes(true);
  return hasAnyRole(roles, ['employee', 'manager', 'admin', 'finance'])
    && roleCanExportFlags.includes(true);
}

/**
 * Resolve the visible menu. The DB `roles.menu_keys` (passed as dbMenuKeys)
 * narrows the canonical catalogue: when present, a key must appear in BOTH the
 * catalogue role list and the DB list. When absent, role flags alone decide.
 */
export function visibleMenu(roles: RoleCode[], dbMenuKeys?: string[] | null): MenuEntry[] {
  return MENU_CATALOGUE.filter((entry) => {
    const allowedByRole = entry.roles.some((role) => roles.includes(role));
    if (!allowedByRole) return false;
    if (dbMenuKeys && dbMenuKeys.length > 0) return dbMenuKeys.includes(entry.key);
    return true;
  });
}

/** Guard a single route by key. */
export function canAccessMenu(roles: RoleCode[], key: string, dbMenuKeys?: string[] | null): boolean {
  return visibleMenu(roles, dbMenuKeys).some((entry) => entry.key === key);
}

/** Default landing route after sign-in for a role set. */
export function landingPath(roles: RoleCode[]): string {
  if (hasRole(roles, 'admin')) return '/admin/employees';
  if (hasRole(roles, 'finance')) return '/finance/approved';
  if (hasRole(roles, 'auditor')) return '/reports';
  return '/';
}
