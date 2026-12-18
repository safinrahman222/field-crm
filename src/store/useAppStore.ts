/**
 * Global UI/session state via Zustand (design §1.2).
 * Server data lives in TanStack Query; this store holds only session, UI flags
 * and transient toasts — never Supabase tokens or sensitive business payloads.
 */
import { create } from 'zustand';
import type { SessionUser, ToastMessage } from '../types/domain';

interface AppState {
  session: SessionUser | null;
  authLoading: boolean;
  online: boolean;
  drawerOpen: boolean;
  toasts: ToastMessage[];
  setSession: (session: SessionUser | null) => void;
  setAuthLoading: (loading: boolean) => void;
  setOnline: (online: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
  pushToast: (tone: ToastMessage['tone'], text: string) => void;
  dismissToast: (id: string) => void;
}

/** The single Zustand store for session and shell UI state. */
export const useAppStore = create<AppState>((set) => ({
  session: null,
  authLoading: true,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  drawerOpen: false,
  toasts: [],
  setSession: (session) => set({ session }),
  setAuthLoading: (authLoading) => set({ authLoading }),
  setOnline: (online) => set({ online }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  pushToast: (tone, text) => set((state) => ({
    toasts: [...state.toasts, { id: globalThis.crypto.randomUUID(), tone, text }],
  })),
  dismissToast: (id) => set((state) => ({
    toasts: state.toasts.filter((toast) => toast.id !== id),
  })),
}));
