/**
 * Auth provider + hook (design §7.3). Restores the session on mount, keeps the
 * Zustand session in sync, and exposes sign-in/out helpers. Supabase-js owns
 * the actual tokens; this provider only holds display/session metadata.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../services/supabaseClient';
import { loadSessionUser, signIn as repoSignIn, signOut as repoSignOut } from '../repositories/authRepo';
import { useAppStore } from '../store/useAppStore';
import type { SessionUser } from '../types/domain';
import type { SignInInput } from '../lib/validation';

interface AuthContextValue {
  session: SessionUser | null;
  loading: boolean;
  signIn: (input: SignInInput) => Promise<SessionUser>;
  signOut: (clearSharedCache?: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Wrap the app once (inside QueryClientProvider) to enable useAuth(). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { session, setSession, authLoading, setAuthLoading } = useAppStore();
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setAuthLoading(true);
    try {
      const user = await loadSessionUser();
      setSession(user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not restore session.');
      setSession(null);
    } finally {
      setAuthLoading(false);
    }
  }, [setSession, setAuthLoading]);

  useEffect(() => {
    void refresh();
    // Listen for token changes so a sign-in in another tab is reflected.
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setSession(null);
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') void refresh();
    });
    return () => data.subscription.unsubscribe();
  }, [refresh, setSession]);

  const signIn = useCallback(async (input: SignInInput) => {
    const user = await repoSignIn(input);
    setSession(user);
    return user;
  }, [setSession]);

  const signOut = useCallback(async (clearSharedCache = false) => {
    await repoSignOut(clearSharedCache);
    setSession(null);
  }, [setSession]);

  const value = useMemo<AuthContextValue>(() => ({
    session, loading: authLoading, signIn, signOut, refresh,
  }), [session, authLoading, signIn, signOut, refresh, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Access the current session and auth actions. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
