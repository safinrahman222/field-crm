/** Task Create & Assign — TSK-02 (manager). Assignment restricted to direct reports by RLS. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../services/supabaseClient';
import { create, listMine } from '../../repositories/tasksRepo';
import { PageHeader } from '../../components/PageHeader';
import { Button, Input, Select, Textarea } from '../../components';
import { useAppStore } from '../../store/useAppStore';
import type { ProfileRow } from '../../types/database';

/** Manager form to create and assign a task with priority and due date. */
export function TaskAssign() {
  const pushToast = useAppStore((state) => state.pushToast);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('medium');
  const [dueAt, setDueAt] = useState('');
  const [busy, setBusy] = useState(false);

  const employees = useQuery({
    queryKey: ['assignable-employees'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, full_name, employee_code').eq('is_active', true).limit(200);
      if (error) throw error;
      return (data ?? []) as Pick<ProfileRow, 'id' | 'full_name' | 'employee_code'>[];
    },
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !assignee) return;
    setBusy(true);
    try {
      await create({
        title, instructions: instructions || undefined, assigneeId: assignee,
        priority: priority as 'low' | 'medium' | 'high' | 'urgent',
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      });
      pushToast('success', 'Task assigned successfully.');
      setTitle(''); setInstructions(''); setDueAt('');
      await listMine(new Date().toISOString().slice(0, 10));
    } catch (caught) {
      pushToast('danger', (caught as Error).message || 'Could not assign the task.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Assign a Task" subtitle="Only direct reports can be assigned (enforced by database rules)." />
      <form onSubmit={(event) => void submit(event)} className="max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <Input label="Task title" required value={title} onChange={(event) => setTitle(event.target.value)} />
        <Textarea label="Instructions" value={instructions} onChange={(event) => setInstructions(event.target.value)} />
        <Select label="Assign to" required value={assignee} onChange={(event) => setAssignee(event.target.value)}
          options={(employees.data ?? []).map((row) => ({ value: row.id, label: `${row.full_name} (${row.employee_code})` }))} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Priority" value={priority} onChange={(event) => setPriority(event.target.value)} options={[
            { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' },
          ]} />
          <Input label="Due at" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
        </div>
        <Button type="submit" fullWidth loading={busy}>Create & assign</Button>
      </form>
    </div>
  );
}
