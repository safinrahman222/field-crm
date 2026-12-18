/** Auth + role guard (UI layer only; RLS remains the real barrier). */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useRole } from '../hooks/useRole';
import { LoadingState } from '../components/LoadingState';
import { MENU_CATALOGUE } from '../lib/constants';

/** Resolve a URL path to a canonical menu key (longest-prefix match). */
function menuKeyForPath(pathname: string): string | null {
  const match = MENU_CATALOGUE
    .filter((entry) => pathname === entry.path || pathname.startsWith(`${entry.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return match?.key ?? null;
}

interface ProtectedRouteProps {
  children: ReactNode;
  /** Optional explicit menu key override for routes with unusual paths. */
  menuKey?: string;
}

/** Redirect to sign-in when logged out; to My Day when the role lacks access. */
export function ProtectedRoute({ children, menuKey }: ProtectedRouteProps) {
  const { session, loading } = useAuth();
  const { canAccess } = useRole();
  const location = useLocation();

  if (loading) return <LoadingState label="Restoring your session…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const key = menuKey ?? menuKeyForPath(location.pathname);
  if (key && !canAccess(key)) {
    return <Navigate to="/forbidden" replace />;
  }
  return <>{children}</>;
}
