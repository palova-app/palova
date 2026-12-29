import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TaskBoard, TaskEditor } from '@/components/admin/TaskBoard';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api, ClubTask, ClubTaskList } from '@/lib/api';

jest.mock('@/lib/api', () => ({ api: { adminGetTasks: jest.fn(), adminCreateTask: jest.fn(), adminUpdateTask: jest.fn() } }));
jest.mock('@/lib/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
const list = jest.mocked(api.adminGetTasks);
const create = jest.mocked(api.adminCreateTask);
const update = jest.mocked(api.adminUpdateTask);
const person = { id: 'staff', firstName: 'Émil', lastName: 'Martin' };
const task: ClubTask = { id: 'task1', title: 'Rappeler Lucie', note: 'Après 18 h', status: 'TODO', assigneeId: null, assignee: null, dueDate: '2020-01-01', version: 7, createdBy: person, updatedBy: person, createdAt: '2026-10-20T10:00:00Z', updatedAt: '2026-10-20T10:00:00Z', completedAt: null };
const data: ClubTaskList = { items: [task], total: 1, page: 0, pageSize: 50, viewerId: 'staff', team: [person] };
const mount = () => render(<ThemeProvider><TaskBoard clubId="a" token="t" timezone="Europe/Paris" /></ThemeProvider>);
beforeEach(() => { list.mockReset(); create.mockReset(); update.mockReset(); list.mockResolvedValue(data); });

it('shows overdue assignments and filters the own-task view on the server', async () => {
  mount(); expect(await screen.findByText('Rappeler Lucie')).toBeInTheDocument();
  expect(screen.getByText(/En retard/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Responsable des tâches'), { target: { value: 'mine' } });
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('a', { assignee: 'mine', view: 'active', page: 0 }, 't'));
});

it('takes ownership using the server identity and expected version', async () => {
  update.mockResolvedValue({ ...task, status: 'DOING', version: 8 });
  mount(); fireEvent.click(await screen.findByRole('button', { name: 'Prendre en charge' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('a', 'task1', { assigneeId: 'staff', status: 'DOING', version: 7 }, 't'));
});

it('shows failure instead of an empty successful list and retries', async () => {
  list.mockRejectedValueOnce(new Error('Failed to fetch'));
  mount(); expect(await screen.findByRole('alert')).toHaveTextContent('Le suivi n’a pas pu être chargé');
  expect(screen.queryByText(/Aucune consigne en attente/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(await screen.findByText('Rappeler Lucie')).toBeInTheDocument();
});

it('creates a task with instructions, a responsible colleague and an explicit date', async () => {
  const saved = jest.fn(); create.mockResolvedValue(task);
  render(<ThemeProvider><TaskEditor clubId="a" token="t" team={[person]} onClose={jest.fn()} onSaved={saved} /></ThemeProvider>);
  fireEvent.change(screen.getByLabelText('Action à réaliser'), { target: { value: 'Rappeler Lucie' } });
  fireEvent.change(screen.getByLabelText('Consigne'), { target: { value: 'Après 18 h' } });
  fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'staff' } });
  fireEvent.change(screen.getByLabelText('Échéance'), { target: { value: '2026-10-28' } });
  fireEvent.change(screen.getByLabelText('Statut'), { target: { value: 'DEFERRED' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledWith('a', { title: 'Rappeler Lucie', note: 'Après 18 h', assigneeId: 'staff', dueDate: '2026-10-28', status: 'DEFERRED' }, 't');
});

it('retains unsaved instructions on a concurrent modification conflict', async () => {
  const saved = jest.fn(); update.mockRejectedValue(new Error('TASK_CHANGED'));
  render(<ThemeProvider><TaskEditor clubId="a" token="t" team={[person]} task={task} onClose={jest.fn()} onSaved={saved} /></ThemeProvider>);
  fireEvent.change(screen.getByLabelText('Consigne'), { target: { value: 'Nouvelle consigne' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByText(/Un collègue a modifié cette tâche/)).toBeInTheDocument();
  expect(screen.getByLabelText('Consigne')).toHaveValue('Nouvelle consigne'); expect(saved).not.toHaveBeenCalled();
});

it('requires a date to defer and prevents duplicate submissions', async () => {
  let resolve!: (t: ClubTask) => void; create.mockImplementation(() => new Promise((done) => { resolve = done; }));
  render(<ThemeProvider><TaskEditor clubId="a" token="t" team={[person]} initialStatus="DEFERRED" onClose={jest.fn()} onSaved={jest.fn()} /></ThemeProvider>);
  fireEvent.change(screen.getByLabelText('Action à réaliser'), { target: { value: 'Rappel' } });
  expect(screen.getByLabelText('Échéance')).toBeRequired();
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(create).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Échéance'), { target: { value: '2026-10-28' } });
  const submit = screen.getByRole('button', { name: 'Enregistrer' });
  fireEvent.click(submit); fireEvent.click(submit);
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(task); });
});

it('reopens completed tasks and keeps them accessible through the history filter', async () => {
  list.mockResolvedValue({ ...data, items: [{ ...task, status: 'DONE' }] });
  update.mockResolvedValue({ ...task, version: 8 });
  mount(); fireEvent.change(screen.getByLabelText('Statut des tâches'), { target: { value: 'done' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Rouvrir' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('a', task.id, { status: 'TODO', version: 7 }, 't'));
});
