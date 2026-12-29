import { render, waitFor } from '@testing-library/react';
import SessionBridge from '../app/session-bridge/page';
import SessionBridgeOut from '../app/session-bridge/depart/page';
import SessionRestore from '../app/session-bridge/restore/page';

const replace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
jest.mock('../lib/session/session', () => ({ setClubContext: jest.fn() }));
jest.mock('../lib/nav', () => ({ hardReplace: jest.fn() }));

import { setClubContext } from '../lib/session/session';
import { hardReplace } from '../lib/nav';

function reply(ok: boolean, body: unknown = {}) {
  const fetchMock = jest.fn().mockResolvedValue({ ok, json: async () => body });
  (global as any).fetch = fetchMock;
  return fetchMock;
}

beforeEach(() => {
  jest.clearAllMocks();
  window.location.hash = '';
});

describe('pont de session — arrivée (échange du code)', () => {
  it('échange le code contre le cookie, retient le club, puis file vers la destination', async () => {
    const fetchMock = reply(true, { ok: true });
    window.location.hash = '#code=abc&to=%2Fadmin&clubId=club-1';
    render(<SessionBridge />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalledWith('/admin'));
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/bridge', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ code: 'abc' }),
    }));
    expect(setClubContext).toHaveBeenCalledWith('club-1');
  });

  it('code refusé (ou prod, où la route n\'existe pas) → /login', async () => {
    reply(false);
    window.location.hash = '#code=abc&to=%2Fadmin';
    render(<SessionBridge />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(hardReplace).not.toHaveBeenCalled();
  });

  it('sans code → /login, aucun appel', async () => {
    const fetchMock = reply(true);
    render(<SessionBridge />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un ancien lien porteur d\'un jeton n\'ouvre rien', async () => {
    const fetchMock = reply(true);
    window.location.hash = '#token=jeton-vole&to=%2Fadmin';
    render(<SessionBridge />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('pont de session — départ (obtention du code)', () => {
  it('demande un code puis file vers le pont de l\'hôte cible', async () => {
    const fetchMock = reply(true, { code: 'c0de' });
    window.location.hash = `#target=${encodeURIComponent('http://demo.localhost:3000')}&to=%2Fadmin&clubId=c1`;
    render(<SessionBridgeOut />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/bridge-code', { method: 'POST' });
    const url = (hardReplace as jest.Mock).mock.calls[0][0] as string;
    expect(url.startsWith('http://demo.localhost:3000/session-bridge#')).toBe(true);
    const p = new URLSearchParams(url.split('#')[1]);
    expect(p.get('code')).toBe('c0de');
    expect(p.get('to')).toBe('/admin');
    expect(p.get('clubId')).toBe('c1');
  });

  it('une cible hors de chez nous est refusée', async () => {
    const fetchMock = reply(true, { code: 'c0de' });
    window.location.hash = `#target=${encodeURIComponent('https://evil.example')}&to=%2F`;
    render(<SessionBridgeOut />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalledWith('/'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pas de session → va quand même sur la cible (déconnecté)', async () => {
    reply(false);
    window.location.hash = `#target=${encodeURIComponent('http://demo.localhost:3000')}&to=%2Fparties`;
    render(<SessionBridgeOut />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalledWith('http://demo.localhost:3000/parties'));
  });
});

describe('fin d\'emprunt — restauration de la session super-admin', () => {
  it('restaurée → /superadmin/clubs', async () => {
    const fetchMock = reply(true, { restored: true });
    render(<SessionRestore />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalledWith('/superadmin/clubs'));
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/restore', { method: 'POST' });
    expect(setClubContext).toHaveBeenCalledWith(null);
  });

  it('rien à restaurer → /login', async () => {
    reply(true, { restored: false });
    render(<SessionRestore />);
    await waitFor(() => expect(hardReplace).toHaveBeenCalledWith('/login'));
  });
});
