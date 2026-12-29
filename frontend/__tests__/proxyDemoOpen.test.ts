/** @jest-environment ./test-support/webEnvironment.cjs */
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { INVITE_COOKIE, signInviteCookie, type InviteScope } from '@/lib/access/inviteCookie';
import { SESSION_COOKIE } from '@/lib/access/roots';

// La démo générale ouverte à tous, le reste de palova.fr sur invitation (`SITE_OPEN_SLUGS=demo`).
const env = { ...process.env };
beforeEach(() => {
  process.env = { ...env, SITE_USER: 'u', SITE_PASS: 'p', INVITE_COOKIE_SECRET: 'secret-de-test', SITE_LOCK_SLUGS: '', SITE_OPEN_SLUGS: 'demo' };
});
afterAll(() => { process.env = env; });

async function visit(host: string, path: string, headers: Record<string, string> = {}) {
  const res = await proxy(new NextRequest(`https://${host}${path}`, { headers: { host, ...headers } }));
  if (res.headers.get('x-middleware-rewrite')?.endsWith('/invitation')) return 'invitation';
  const to = res.headers.get('location');
  return to ? `-> ${new URL(to, `https://${host}`).pathname}` : 'ouvert';
}

it.each(['/', '/mentions-legales', '/login'])('démo ouverte : %s', async (path) => {
  expect(await visit('demo.localhost', path)).toBe('ouvert');
});

it.each(['/cgu', '/register'])('démo ouverte, mais %s reste fermée', async (path) => {
  expect(await visit('demo.localhost', path)).toBe('invitation');
});

it.each(['/mentions-legales', '/cgu', '/cgv', '/confidentialite'])('palova.fr%s reste fermée', async (path) => {
  expect(await visit('localhost', path)).toBe('invitation');
});

it('l’accueil de palova.fr mène à la présentation', async () => {
  expect(await visit('localhost', '/')).toBe('-> /pour-les-clubs');
});

it('la démo d’un club démarché reste fermée', async () => {
  expect(await visit('demo-padel-du-lac.localhost', '/')).toBe('invitation');
});

it('sans le réglage, la démo reste fermée', async () => {
  process.env.SITE_OPEN_SLUGS = '';
  expect(await visit('demo.localhost', '/')).toBe('invitation');
});

it('une page fermée demande à ne pas être indexée, une page ouverte non', async () => {
  const robots = async (host: string, path: string) =>
    (await proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }))).headers.get('x-robots-tag');
  expect(await robots('localhost', '/faq')).toBe('noindex');
  expect(await robots('localhost', '/tarifs')).toBeNull();
});

it('sorti de la démo avec sa session, le visiteur arrive sur la présentation', async () => {
  const realFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({}) })) as never;
  try {
    expect(await visit('localhost', '/', { cookie: `${SESSION_COOKIE}=session-demo` })).toBe('-> /pour-les-clubs');
  } finally { global.fetch = realFetch; }
});

it.each<[InviteScope, string, string, string]>([
  ['visite', 'demo.localhost', '/', 'ouvert'],
  ['visite', 'localhost', '/mentions-legales', 'invitation'],
  ['visite', 'demo-padel-du-lac.localhost', '/', 'invitation'],
  ['demo-padel-du-lac', 'demo-padel-du-lac.localhost', '/', 'ouvert'],
  ['demo-padel-du-lac', 'demo-autre.localhost', '/', 'invitation'],
])('invitation « %s » sur %s%s : %s', async (scope, host, path, expected) => {
  const cookie = `${INVITE_COOKIE}=${await signInviteCookie('p1', scope, 'secret-de-test')}`;
  expect(await visit(host, path, { cookie })).toBe(expected);
});

it('un robot d’aperçu n’ouvre pas les pages légales de Palova', async () => {
  const robot = { 'user-agent': 'WhatsApp/2.0' };
  expect(await visit('localhost', '/mentions-legales', robot)).toBe('invitation');
  expect(await visit('demo.localhost', '/cgu', robot)).toBe('invitation');
});

it('un code reçu pose une invitation limitée à la démo de ce club', async () => {
  const realFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ prospectId: 'p1', demoSlug: 'demo-padel-du-lac' }) })) as never;
  try {
    const host = 'demo-padel-du-lac.localhost';
    const res = await proxy(new NextRequest(`https://${host}/?c=K7M2QX`, { headers: { host } }));
    expect(res.cookies.get(INVITE_COOKIE)?.value).toContain('.demo-padel-du-lac.');
  } finally { global.fetch = realFetch; }
});
