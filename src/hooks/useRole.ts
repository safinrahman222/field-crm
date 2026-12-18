/** Role/menu helpers bound to the current session (design §2.3, §7.4). */
import { useMemo } from 'react';
import { useAuth } from './useAuth';
import {
  hasRole as checkRole, hasAnyRole, isReadOnly as checkReadOnly,
  canExport as checkExport, visibleMenu, canAccessMenu, dataScope,
} from '../services/permissions';
import type { RoleCode } from '../types/database';
import type { MenuEntry } from '../types/domain';

/** Role checks for the signed-in user. */
export function useRole(): {
  roles: RoleCode[];
  primaryRole: RoleCode;
  hasRole: (code: RoleCode) => boolean;
  hasAnyRole: (codes: RoleCode[]) => boolean;
  isReadOnly: boolean;
  canExport: boolean;
  scope: ReturnType<typeof dataScope>;
  menu: MenuEntry[];
  canAccess: (key: string) => boolean;
} {
  const { session } = useAuth();
  const roles = useMemo(() => session?.roles ?? [], [session]);
  const dbMenuKeys = session?.menuKeys ?? [];

  return {
    roles,
    primaryRole: session?.primaryRole ?? 'employee',
    hasRole: (code) => checkRole(roles, code),
    hasAnyRole: (codes) => hasAnyRole(roles, codes),
    isReadOnly: checkReadOnly(roles),
    canExport: checkExport(roles, [session?.canExport ?? true]),
    scope: dataScope(roles),
    menu: visibleMenu(roles, dbMenuKeys),
    canAccess: (key) => canAccessMenu(roles, key, dbMenuKeys),
  };
}
