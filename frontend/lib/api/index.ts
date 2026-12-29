// API du backend, découpée par domaine le 2026-10-13. On l'importe toujours depuis
// `@/lib/api` : `api.xxx(...)` et les types n'ont pas changé. Un appel nouveau va dans le
// fichier de son domaine ; un type nouveau dans `types.ts`.
import { accountApi } from './account';
import { bookingApi } from './booking';
import { matchesApi } from './matches';
import { clubAdminApi } from './clubAdmin';
import { clubhouseApi } from './clubhouse';
import { tournamentsApi } from './tournaments';
import { eventsApi } from './events';
import { lessonsApi } from './lessons';
import { chatApi } from './chat';
import { platformApi } from './platform';
import { operationsApi } from './operations';

export { API_BASE_URL, assetUrl, authHeader, tokenQuery } from './client';
export * from './types';
export * from './streams';
export { MEMBER_LIST_MAX } from './account';

export const api = {
  ...operationsApi,
  ...accountApi,
  ...bookingApi,
  ...matchesApi,
  ...clubAdminApi,
  ...clubhouseApi,
  ...tournamentsApi,
  ...eventsApi,
  ...lessonsApi,
  ...chatApi,
  ...platformApi,
};
