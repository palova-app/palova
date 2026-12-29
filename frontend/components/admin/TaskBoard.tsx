'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, ClubTask, ClubTaskInput, ClubTaskList, ClubTaskStatus, TaskPerson } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useClubDay } from '@/lib/useClubDay';
import { humanError } from '@/lib/errors';
import { DialogShell } from '@/components/ui/DialogShell';

const labels: Record<ClubTaskStatus, string> = { TODO: 'À faire', DOING: 'Pris en charge', DONE: 'Terminé', DEFERRED: 'Reporté' };
const name = (person: TaskPerson | null) => person ? `${person.firstName} ${person.lastName}` : 'Non attribué';
const dateLabel = (date: string) => date.split('-').reverse().join('/');

export function TaskBoard({ clubId, token, timezone, compact = false }: {
  clubId: string; token: string; timezone?: string; compact?: boolean;
}) {
  const { th } = useTheme();
  const today = useClubDay(timezone);
  const [view, setView] = useState<'active' | 'done'>('active');
  const [assignee, setAssignee] = useState<'all' | 'mine'>('all');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: ClubTaskList; error?: string } | null>(null);
  const [editing, setEditing] = useState<{ task?: ClubTask; status?: ClubTaskStatus } | null>(null);
  const [mutationError, setMutationError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const writing = useRef(false);
  const key = `${clubId}:${view}:${assignee}:${page}:${revision}`;
  useEffect(() => {
    let active = true;
    api.adminGetTasks(clubId, { view, assignee, page }, token)
      .then((data) => { if (active) setResult({ key, data }); })
      .catch((error) => { if (active) setResult({ key, error: humanError(error) }); });
    return () => { active = false; };
  }, [clubId, token, view, assignee, page, key]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const userId = data?.viewerId;
  const refresh = () => { setMutationError(''); setRevision((n) => n + 1); };
  const update = async (task: ClubTask, body: Partial<ClubTaskInput>) => {
    if (writing.current) return;
    writing.current = true; setBusyId(task.id); setMutationError('');
    try { await api.adminUpdateTask(clubId, task.id, { ...body, version: task.version }, token); setPage(0); refresh(); }
    catch (error) { setMutationError(humanError(error)); }
    finally { writing.current = false; setBusyId(null); }
  };
  const button = { padding: '8px 12px', borderRadius: 9, border: `1px solid ${th.line}`, background: th.bgElev, color: th.text, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13 };
  const items = compact ? data?.items.slice(0, 3) : data?.items;
  return <section aria-label="Suivi de l’équipe" style={{ background: th.surface, borderRadius: 18, padding: '18px 20px', border: `1px solid ${th.line}`, marginBottom: 18, color: th.text, fontFamily: th.fontUI }}>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
      <h2 style={{ margin: 0, fontSize: 17, flex: 1 }}>Suivi de l’équipe{data ? ` · ${data.total}` : ''}</h2>
      {compact ? <Link href="/admin/actions" style={{ color: th.accentInk, fontWeight: 700 }}>Voir et ajouter →</Link> : <>
        <button type="button" onClick={refresh} disabled={!!busyId} style={button}>Actualiser</button>
        <button type="button" onClick={() => setEditing({})} disabled={!data || !!busyId} style={{ ...button, background: th.accent, color: th.onAccent }}>Nouvelle tâche</button>
      </>}
    </div>
    {!compact && <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      <label>Afficher <select aria-label="Statut des tâches" value={view} onChange={(event) => { setView(event.target.value as typeof view); setPage(0); }} style={button}>
        <option value="active">À traiter</option><option value="done">Terminées</option>
      </select></label>
      <label>Responsable <select aria-label="Responsable des tâches" value={assignee} onChange={(event) => { setAssignee(event.target.value as typeof assignee); setPage(0); }} style={button}>
        <option value="all">Toute l’équipe</option><option value="mine">Mes tâches</option>
      </select></label>
    </div>}
    {!current && <p role="status">Chargement du suivi…</p>}
    {current?.error && <p role="alert">Le suivi n’a pas pu être chargé. {current.error} <button type="button" onClick={refresh} style={button}>Réessayer</button></p>}
    {mutationError && <p role="alert">{mutationError} <button type="button" onClick={refresh} style={button}>Actualiser</button></p>}
    {data && !data.total && <p style={{ color: th.textMute }}>{view === 'done' ? 'Aucune tâche terminée.' : assignee === 'mine' ? 'Aucune tâche ne vous est attribuée.' : 'Aucune consigne en attente. Ajoutez un rappel ou une action à confier à l’équipe.'}</p>}
    <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {items?.map((task) => {
        const overdue = task.status !== 'DONE' && !!task.dueDate && task.dueDate < today;
        return <li key={task.id} style={{ padding: '15px 0', borderTop: `1px solid ${th.line}`, overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
            {compact ? <Link href="/admin/actions" style={{ color: th.text, fontWeight: 700 }}>{task.title}</Link> : <strong style={{ fontSize: 15 }}>{task.title}</strong>}
            <span style={{ color: th.accentInk, fontSize: 12 }}>{labels[task.status]}</span>
          </div>
          <p style={{ fontSize: 13, color: th.textMute, margin: '6px 0' }}>{name(task.assignee)} · {task.dueDate ? `${overdue ? 'En retard · ' : task.dueDate === today ? 'Aujourd’hui · ' : ''}${dateLabel(task.dueDate)}` : 'Sans échéance'}</p>
          {!compact && <>
            {task.note && <p style={{ whiteSpace: 'pre-wrap', fontSize: 14, margin: '8px 0' }}>{task.note}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              <button type="button" style={button} disabled={!!busyId} onClick={() => setEditing({ task })}>Modifier</button>
              {task.status !== 'DONE' ? <>
                {userId && (task.assigneeId !== userId || task.status !== 'DOING') && <button type="button" style={button} disabled={!!busyId} onClick={() => void update(task, { assigneeId: userId, status: 'DOING' })}>Prendre en charge</button>}
                <button type="button" style={button} disabled={!!busyId} onClick={() => setEditing({ task, status: 'DEFERRED' })}>Reporter</button>
                <button type="button" style={button} disabled={!!busyId} onClick={() => void update(task, { status: 'DONE' })}>Terminer</button>
              </> : <button type="button" style={button} disabled={!!busyId} onClick={() => void update(task, { status: 'TODO' })}>Rouvrir</button>}
              {busyId === task.id && <span role="status">Enregistrement…</span>}
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 11, color: th.textMute }}>Modifié le {new Date(task.updatedAt).toLocaleString('fr-FR', { timeZone: timezone || 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' })}{task.updatedBy ? ` par ${name(task.updatedBy)}` : ''}</p>
          </>}
        </li>;
      })}
    </ul>
    {!compact && data && (page > 0 || data.total > data.pageSize) && <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
      <button type="button" style={button} disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Précédent</button>
      <span>Page {page + 1} / {Math.max(page + 1, Math.ceil(data.total / data.pageSize))}</span>
      <button type="button" style={button} disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage((n) => n + 1)}>Suivant</button>
    </div>}
    {editing && data && <TaskEditor clubId={clubId} token={token} team={data.team} task={editing.task} initialStatus={editing.status}
      onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setPage(0); refresh(); }} />}
  </section>;
}

export function TaskEditor({ clubId, token, team, task, initialStatus, onClose, onSaved }: {
  clubId: string; token: string; team: TaskPerson[]; task?: ClubTask; initialStatus?: ClubTaskStatus; onClose: () => void; onSaved: () => void;
}) {
  const { th } = useTheme();
  const initial: ClubTaskInput = { title: task?.title ?? '', note: task?.note ?? '', assigneeId: task?.assigneeId ?? null, dueDate: task?.dueDate ?? null, status: task?.status ?? 'TODO' };
  const [form, setForm] = useState<ClubTaskInput>({ ...initial, status: initialStatus ?? initial.status });
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const button = { padding: '10px 16px', borderRadius: 10, border: `1px solid ${th.line}`, background: th.bgElev, color: th.text, font: 'inherit', cursor: 'pointer' };
  const input = { display: 'block', width: '100%', boxSizing: 'border-box' as const, margin: '6px 0 16px', padding: 10, borderRadius: 9, border: `1px solid ${th.line}`, background: th.bgElev, color: th.text, font: 'inherit' };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      if (task) {
        // An unchanged former staff assignee need not be reassigned to edit a note.
        const { assigneeId, ...fields } = form;
        await api.adminUpdateTask(clubId, task.id, { ...fields, ...(assigneeId !== task.assigneeId ? { assigneeId } : {}), version: task.version }, token);
      } else await api.adminCreateTask(clubId, form, token);
      onSaved();
    } catch (cause) { setError(humanError(cause)); }
    finally { saving.current = false; setBusy(false); }
  };
  return <DialogShell title={task ? 'Modifier la tâche' : 'Nouvelle tâche'} width={620} onClose={() => { if (!saving.current) onClose(); }} dirty={dirty} error={error}
    footer={(requestClose) => <><button type="button" disabled={busy} onClick={requestClose} style={button}>Annuler</button><button type="submit" form="club-task-form" disabled={busy || !form.title.trim()} style={{ ...button, marginLeft: 'auto', background: th.accent, color: th.onAccent, opacity: busy || !form.title.trim() ? 0.6 : 1 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></>}>
    <form id="club-task-form" onSubmit={(event) => void save(event)}>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <label>Action à réaliser<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} style={input} placeholder="Ex. Rappeler Mme Martin pour son abonnement" /></label>
        <label>Consigne<textarea maxLength={4000} rows={4} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} style={input} placeholder="Les informations utiles à la personne qui prend le relais" /></label>
        <label>Responsable<select aria-label="Responsable" value={form.assigneeId ?? ''} onChange={(event) => setForm({ ...form, assigneeId: event.target.value || null })} style={input}>
          <option value="">Non attribué</option>
          {task?.assignee && !team.some((person) => person.id === task.assigneeId) && <option value={task.assignee.id}>{name(task.assignee)} (ancien membre de l’équipe)</option>}
          {team.map((person) => <option key={person.id} value={person.id}>{name(person)}</option>)}
        </select></label>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <label style={{ flex: 1, minWidth: 180 }}>Échéance<input type="date" min="1900-01-01" max="9999-12-31" required={form.status === 'DEFERRED'} value={form.dueDate ?? ''} onChange={(event) => setForm({ ...form, dueDate: event.target.value || null })} style={input} /></label>
          <label style={{ flex: 1, minWidth: 180 }}>Statut<select aria-label="Statut" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ClubTaskStatus })} style={input}>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        {form.status === 'DEFERRED' && <p style={{ color: th.textMute, fontSize: 13 }}>Choisissez la date à laquelle reprendre cette tâche.</p>}
      </fieldset>
    </form>
  </DialogShell>;
}
