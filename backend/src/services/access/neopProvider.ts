import { AccessArea, AccessProvider, AccessWindow } from './types';

/**
 * Serrures Neop, API externe v3.1 (cf. docs/api-neop-faisabilite-2026-08-05.md).
 * ⚠️ Développé contre `scripts/fake-neop` : la doc ne donne pas noir sur blanc la forme des
 * réponses, d'où la lecture tolérante (`pick`, `asList`). À vérifier sur un vrai compte.
 */
const TIMEOUT_MS = 15_000;
/** Le jeton vaut 2 h ; on le renouvelle avant. */
const TOKEN_TTL_MS = 110 * 60_000;
const baseUrl = () => (process.env.NEOP_BASE_URL || 'https://neop.site/api/ext').replace(/\/+$/, '');

const tokens = new Map<string, { value: string; expiresAt: number }>();
/** Tests seulement. */
export const resetNeopTokens = () => tokens.clear();

/** « 2022-07-06T15:00:00+0000 » : décalage SANS deux-points, sinon la date est refusée. */
export const neopDate = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, '+0000');

function pick(body: unknown, ...keys: string[]): string | null {
  if (typeof body === 'string' || typeof body === 'number') return String(body);
  if (!body || typeof body !== 'object') return null;
  const o = body as Record<string, unknown>;
  for (const k of keys) if (typeof o[k] === 'string' || typeof o[k] === 'number') return String(o[k]);
  return o.data !== undefined ? pick(o.data, ...keys) : null;
}
function asList(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body as Record<string, unknown>[];
  const inner = body && typeof body === 'object' ? Object.values(body).find(Array.isArray) : undefined;
  return (inner as Record<string, unknown>[] | undefined) ?? [];
}

export class NeopProvider implements AccessProvider {
  constructor(private readonly login: string, private readonly password: string) {}

  private get tokenKey() { return `${baseUrl()}|${this.login}|${this.password}`; }

  /** ⚠️ Aucune erreur ne recopie la réponse ni l'adresse : elles finiraient dans les journaux. */
  private async send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(`${baseUrl()}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error('ACCESS_PROVIDER_UNREACHABLE');
    }
  }

  private async read(res: Response): Promise<unknown> {
    const text = await res.text().catch(() => '');
    try { return JSON.parse(text); } catch { return text.trim(); }
  }

  private async token(): Promise<string> {
    const cached = tokens.get(this.tokenKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const form = new FormData();
    form.set('pseudo', this.login);
    form.set('password', this.password);
    const res = await this.send('/login', { method: 'POST', body: form });
    if (res.status >= 500) throw new Error('ACCESS_PROVIDER_UNREACHABLE');
    const value = res.ok ? pick(await this.read(res), 'token', 'access_token', 'X-Auth-Token') : null;
    if (!value) throw new Error('ACCESS_PROVIDER_AUTH');
    tokens.set(this.tokenKey, { value, expiresAt: Date.now() + TOKEN_TTL_MS });
    return value;
  }

  private async call(method: string, path: string, body?: object): Promise<Response> {
    const once = async () => this.send(path, {
      method,
      headers: { 'X-Auth-Token': await this.token(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let res = await once();
    if (res.status === 401 || res.status === 403) {
      // Session coupée avant l'heure : une seule reconnexion.
      tokens.delete(this.tokenKey);
      res = await once();
      if (res.status === 401 || res.status === 403) throw new Error('ACCESS_PROVIDER_AUTH');
    }
    if (res.status >= 500) throw new Error('ACCESS_PROVIDER_UNREACHABLE');
    return res;
  }

  private id = (v: string) => encodeURIComponent(v);

  async listAreas(): Promise<AccessArea[]> {
    const res = await this.call('GET', '/list_espaces');
    if (!res.ok) throw new Error('ACCESS_PROVIDER_REFUSED');
    return asList(await this.read(res)).flatMap((a) => {
      const id = pick(a, 'id');
      return id ? [{ id, name: pick(a, 'name', 'nom') ?? id }] : [];
    });
  }

  async create(areaId: string, name: string, w: AccessWindow): Promise<string> {
    const res = await this.call('POST', `/${this.id(areaId)}/new_reservation`, { name, start: neopDate(w.from), end: neopDate(w.to) });
    const id = res.ok ? pick(await this.read(res), 'id') : null;
    if (!id) throw new Error('ACCESS_PROVIDER_REFUSED');
    return id;
  }

  async update(areaId: string, accessId: string, w: AccessWindow): Promise<void> {
    const res = await this.call('PUT', `/${this.id(areaId)}/edit_reservation/${this.id(accessId)}`, { start: neopDate(w.from), end: neopDate(w.to) });
    if (res.status === 404) throw new Error('ACCESS_NOT_FOUND');
    if (!res.ok) throw new Error('ACCESS_PROVIDER_REFUSED');
  }

  async remove(areaId: string, accessId: string): Promise<void> {
    const res = await this.call('DELETE', `/${this.id(areaId)}/delete_reservation/${this.id(accessId)}`);
    if (!res.ok && res.status !== 404) throw new Error('ACCESS_PROVIDER_REFUSED');
  }

  async code(areaId: string, accessId: string): Promise<string | null> {
    const res = await this.call('GET', `/${this.id(areaId)}/code_reservation/${this.id(accessId)}`);
    const code = res.ok ? pick(await this.read(res), 'code') : null;
    return code && /^\d{3,10}$/.test(code) ? code : null;
  }
}
