/**
 * Application shell with role-based navigation (design §2.2/§2.3).
 * - Mobile PWA: bottom tab bar (Home, Beat, Punch, Tasks, More) + side drawer.
 * - Web console: left sidebar grouped by role + top bar with role badge.
 * The visible menu is the intersection of the canonical catalogue, the user's
 * roles and the DB `roles.menu_keys` (UI convenience only; RLS is the barrier).
 */
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';
import { useAuth } from '../hooks/useAuth';
import { useRole } from '../hooks/useRole';
import { OfflineBanner } from './OfflineBanner';
import { ToastHost } from './ToastHost';
import type { MenuEntry } from '../types/domain';

const GROUP_LABELS: Record<MenuEntry['group'], string> = {
  primary: 'Main', field: 'Field', manager: 'Manager', admin: 'Administration', system: 'System',
};

/** Shared nav link styling. */
function navClass(active: boolean): string {
  return `flex min-h-tap items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors
    ${active ? 'bg-brand-600 text-white' : 'text-ink hover:bg-brand-50'}`;
}

/** Top bar with branding, role badges and sign-out. */
function TopBar({ onOpenDrawer }: { onOpenDrawer: () => void }) {
  const { session, signOut } = useAuth();
  const { isReadOnly } = useRole();
  const pushToast = useAppStore((state) => state.pushToast);
  const navigate = useNavigate();

  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onOpenDrawer} aria-label="Open menu"
          className="min-h-tap min-w-tap rounded-xl border border-slate-200 text-lg lg:hidden">☰</button>
        <div>
          <p className="font-bold text-brand-700">Field CRM</p>
          <p className="text-xs text-muted">{session?.employeeCode ?? ''} · {session?.fullName ?? ''}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {isReadOnly && <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-semibold text-muted">Read-only</span>}
        <span className="hidden rounded-full bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700 sm:inline">
          {session?.primaryRole?.toUpperCase() ?? '—'}
        </span>
        <button type="button" aria-label="Sign out" title="Sign out"
          onClick={async () => {
            await signOut();
            pushToast('info', 'You have been signed out.');
            navigate('/login', { replace: true });
          }}
          className="min-h-tap rounded-xl border border-slate-300 px-3 text-sm font-semibold text-ink">
          Sign out
        </button>
      </div>
    </div>
  );
}

/** Sidebar content reused by the mobile drawer and the desktop sidebar. */
function MenuList({ onNavigate }: { onNavigate?: () => void }) {
  const { menu } = useRole();
  const groups = ['primary', 'field', 'manager', 'admin', 'system'] as const;
  return (
    <nav aria-label="Main navigation" className="space-y-5 p-4">
      {groups.map((group) => {
        const entries = menu.filter((entry) => entry.group === group);
        if (entries.length === 0) return null;
        return (
          <div key={group}>
            <h2 className="mb-1 px-3 text-xs font-bold uppercase tracking-wide text-muted">{GROUP_LABELS[group]}</h2>
            <div className="space-y-1">
              {entries.map((entry) => (
                <NavLink key={entry.key} to={entry.path} end={entry.path === '/'} onClick={onNavigate}
                  className={({ isActive }) => navClass(isActive)}>
                  <span aria-hidden="true">•</span>{entry.label}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/** Five-tab bottom bar for phone use. */
function BottomTabs({ onMore }: { onMore: () => void }) {
  const tabs = [
    { key: 'home', label: 'Home', path: '/', icon: '⌂' },
    { key: 'beat', label: 'Beat', path: '/beat', icon: '▤' },
    { key: 'punch', label: 'Punch', path: '/attendance/punch', icon: '◉' },
    { key: 'tasks', label: 'Tasks', path: '/tasks', icon: '✓' },
  ];
  return (
    <nav aria-label="Bottom navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {tabs.map((tab, index) => (
        <NavLink key={tab.key} to={tab.path} end={tab.path === '/'}
          className={({ isActive }) => `flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold
            ${isActive ? 'text-brand-700' : 'text-muted'} ${index === 2 ? 'text-base' : ''}`}>
          <span aria-hidden="true" className={index === 2 ? 'flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-2xl text-white' : 'text-xl'}>{tab.icon}</span>
          {tab.label}
        </NavLink>
      ))}
      <button type="button" onClick={onMore} className="flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-muted">
        <span aria-hidden="true" className="text-xl">☰</span>More
      </button>
    </nav>
  );
}

/** Root layout: top bar, offline banner, routed content and navigation. */
export function AppShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen bg-slate-50 pb-20 lg:pb-0">
      <div className="lg:hidden"><TopBar onOpenDrawer={() => setDrawerOpen(true)} /></div>
      <OfflineBanner />

      <div className="mx-auto flex max-w-[1400px]">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white lg:block">
          <div className="border-b border-slate-200 p-4">
            <p className="text-lg font-bold text-brand-700">Field CRM</p>
            <p className="text-xs text-muted">Employee & manager console</p>
          </div>
          <MenuList />
        </aside>

        <main className="min-w-0 flex-1 p-4 sm:p-6" key={location.pathname}>
          <Outlet />
        </main>
      </div>

      <BottomTabs onMore={() => setDrawerOpen(true)} />

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="presentation" onClick={() => setDrawerOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative z-10 h-full w-80 max-w-[85vw] overflow-y-auto bg-white shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 p-4">
              <strong className="text-brand-700">Menu</strong>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu" className="min-h-tap min-w-tap rounded-xl border border-slate-300">✕</button>
            </div>
            <MenuList onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}
      <ToastHost />
    </div>
  );
}
