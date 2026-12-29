import { request } from './client';
import type { ClubTask, ClubTaskInput, ClubTaskList, CounterSearchResults } from './types';

const base = (clubId: string) => `/api/clubs/${encodeURIComponent(clubId)}/admin`;
export const operationsApi = {
  adminCounterSearch: (clubId: string, q: string, token: string, signal?: AbortSignal) =>
    request<CounterSearchResults>(`${base(clubId)}/counter-search?${new URLSearchParams({ q })}`, { signal }, token),
  adminGetTasks: (clubId: string, options: { view?: 'active' | 'done'; assignee?: 'all' | 'mine'; page?: number }, token: string) =>
    request<ClubTaskList>(`${base(clubId)}/tasks?${new URLSearchParams({ view: options.view ?? 'active', assignee: options.assignee ?? 'all', page: String(options.page ?? 0) })}`, {}, token),
  adminCreateTask: (clubId: string, body: ClubTaskInput, token: string) =>
    request<ClubTask>(`${base(clubId)}/tasks`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminUpdateTask: (clubId: string, id: string, body: Partial<ClubTaskInput> & { version: number }, token: string) =>
    request<ClubTask>(`${base(clubId)}/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
};
