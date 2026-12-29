import { render, screen, fireEvent, act } from '@testing-library/react';
import { ImpersonationBanner } from '../../../components/layout/ImpersonationBanner';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// Depuis le 2026-09-30, le bandeau ne décode plus le jeton (cookie HttpOnly) : il demande au
// serveur si la session en cours est un emprunt, et la sortie passe par la page de
// restauration de l'hôte plateforme, qui remet la session super-admin gardée côté serveur.
const getSession = jest.fn();
const endImpersonation = jest.fn().mockResolvedValue({ endedAt: 'x' });
jest.mock('../../../lib/api', () => ({
  api: {
    getSession: (...a: unknown[]) => getSession(...a),
    endImpersonation: (...a: unknown[]) => endImpersonation(...a),
  },
}));
const hardNavigate = jest.fn();
jest.mock('../../../lib/nav', () => ({ hardNavigate: (...a: unknown[]) => hardNavigate(...a) }));
jest.mock('../../../lib/access/clubUrl', () => ({ platformUrl: (p: string) => `https://test${p}` }));

function borrowed(expInSec: number) {
  return {
    userId: 'u1',
    impersonation: {
      sessionId: 'sess-1', targetName: 'Léa Roux', clubSlug: 'arena',
      exp: Math.floor(Date.now() / 1000) + expInSec,
    },
  };
}

async function renderBanner() {
  render(<ThemeProvider><ImpersonationBanner /></ThemeProvider>);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  document.cookie = 'pv_auth=1; path=/';
});
afterEach(() => {
  jest.useRealTimers();
  document.cookie = 'pv_auth=; max-age=0; path=/';
});

it('rien affiché quand la session n\'est pas un emprunt', async () => {
  getSession.mockResolvedValue({ userId: 'u1', impersonation: null });
  await renderBanner();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('visiteur sans session : aucune question au serveur', async () => {
  document.cookie = 'pv_auth=; max-age=0; path=/';
  await renderBanner();
  expect(getSession).not.toHaveBeenCalled();
});

it('affiche le nom, le club, et le compte à rebours', async () => {
  getSession.mockResolvedValue(borrowed(125));
  await renderBanner();
  expect(screen.getByRole('alert')).toHaveTextContent('Léa Roux');
  expect(screen.getByRole('alert')).toHaveTextContent('arena');
  expect(screen.getByRole('alert')).toHaveTextContent('2:05');
});

it('ne sort PAS immédiatement au montage alors qu\'il reste plein de temps', async () => {
  getSession.mockResolvedValue(borrowed(1800));
  await renderBanner();
  expect(endImpersonation).not.toHaveBeenCalled();
  expect(hardNavigate).not.toHaveBeenCalled();
});

it('Quitter : clôt l\'emprunt puis passe par la restauration de la plateforme', async () => {
  getSession.mockResolvedValue(borrowed(1800));
  await renderBanner();
  fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(endImpersonation).toHaveBeenCalledWith('sess-1', expect.any(String));
  expect(hardNavigate).toHaveBeenCalledWith('https://test/session-bridge/restore');
});

it('expiration naturelle (compte à rebours à 0) : sort automatiquement', async () => {
  getSession.mockResolvedValue(borrowed(2));
  await renderBanner();
  act(() => { jest.advanceTimersByTime(3000); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(hardNavigate).toHaveBeenCalledWith('https://test/session-bridge/restore');
});
