/**
 * Root application component.
 * Provides TanStack Query (server cache) and Auth (session) before the router.
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import { useOnline } from './hooks/useOnline';
import { router } from './routes';
import { evaluateForegroundRules } from './services/notifications';
import { useAuth } from './hooks/useAuth';
import { useEffect, useRef } from 'react';
import { listMine } from './repositories/tasksRepo';
import { DEFAULT_DSR_CUTOFF_LOCAL } from './lib/constants';
import { todayLocal } from './lib/format';

/** One QueryClient per app instance; sensible defaults for a Supabase-backed PWA. */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, staleTime: 30 * 1000, retry: 1 },
  },
});

/** Install the foreground COM-04 rule evaluation for the signed-in user. */
function ForegroundRules() {
  const { session } = useAuth();
  const overdue = useQuery({
    queryKey: ['foreground-overdue', session?.id],
    queryFn: () => listMine(todayLocal()),
    enabled: Boolean(session?.id),
    select: (tasks) => tasks.filter((task) => task.isOverdue).map((task) => ({ title: task.title, dueAt: task.dueAt ?? '' })),
  });
  const emittedRef = useRef<string>('');
  useEffect(() => {
    if (!session || !overdue.data || overdue.data.length === 0) return;
    // Emit once per distinct set of overdue tasks to avoid an alert loop.
    const signature = overdue.data.map((task) => task.title).join('|');
    if (signature === emittedRef.current) return;
    emittedRef.current = signature;
    evaluateForegroundRules({
      recipientId: session.id,
      overdueTasks: overdue.data,
      hasPunchIn: true,
      shiftStartLocal: null,
      dsrCutoffLocal: DEFAULT_DSR_CUTOFF_LOCAL,
      dsrSubmitted: true, // DSR cut-off is checked on the DSR screen
    });
  }, [session, overdue.data]);
  return null;
}

/** App root: providers + router + global online listener. */
export default function App() {
  useOnline(); // keep the global online flag in sync and drain the outbox on reconnect
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ForegroundRules />
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
