import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FftRankingPanel } from '../../../components/fftRanking/FftRankingPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import type { FftRankingState } from '../../../lib/api';

const ranking = { month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07' };
const cand = (league: string, rank: number, confirmable = true) =>
  ({ rank, lastName: 'MARTIN', firstName: 'Paul', nationality: 'FRA', league, tournaments: 3, evolution: '=', confirmable });

function setup(state: FftRankingState, audience: 'self' | 'club' = 'self') {
  const load = jest.fn().mockResolvedValue(state);
  const confirm = jest.fn().mockResolvedValue({ ok: true });
  const reject = jest.fn().mockResolvedValue({ ok: true });
  render(<ThemeProvider><FftRankingPanel audience={audience} load={load} confirm={confirm} reject={reject} /></ThemeProvider>);
  return { load, confirm, reject };
}

describe('FftRankingPanel', () => {
  it('propose le candidat et confirme', async () => {
    const { confirm, load } = setup({ ranking, state: { kind: 'CANDIDATES', reconfirm: false, candidates: [cand('OCCITANIE', 40)] } });
    fireEvent.click(await screen.findByRole('button', { name: "C'est moi — MARTIN Paul, OCCITANIE" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('OCCITANIE', undefined));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
  it('dit pourquoi un homonyme ne se confirme pas', async () => {
    setup({ ranking, state: { kind: 'CANDIDATES', reconfirm: false, candidates: [cand('OCCITANIE', 40, false), cand('OCCITANIE', 70, false)] } });
    expect((await screen.findAllByText(/impossible de vous distinguer sans numéro de licence/)).length).toBe(2);
    expect(screen.queryByRole('button', { name: /C'est moi/ })).toBeNull();
  });
  it('affiche le rang lié et permet de le défaire', async () => {
    const { reject } = setup({ ranking, state: { kind: 'LINKED', confirmedBy: 'PLAYER', entry: cand('OCCITANIE', 40) } });
    expect(await screen.findByText('40e au classement FFT')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Ce n'est pas moi — MARTIN Paul, OCCITANIE" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith('OCCITANIE'));
  });
  it('un lien posé par le joueur est en lecture seule pour le club', async () => {
    setup({ ranking, state: { kind: 'LINKED', confirmedBy: 'PLAYER', entry: cand('OCCITANIE', 40) } }, 'club');
    expect(await screen.findByText('Confirmé par le joueur.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ce n'est pas moi/ })).toBeNull();
  });
  it("montre l'erreur du serveur en clair", async () => {
    const { confirm } = setup({ ranking, state: { kind: 'CANDIDATES', reconfirm: false, candidates: [cand('OCCITANIE', 40)] } });
    confirm.mockRejectedValueOnce(new Error('FFT_LINK_OWNED_BY_PLAYER'));
    fireEvent.click(await screen.findByRole('button', { name: "C'est moi — MARTIN Paul, OCCITANIE" }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Le joueur a confirmé lui-même/);
  });
  it('trouvé tout seul : le joueur confirme ou refuse', async () => {
    const { confirm } = setup({ ranking, state: { kind: 'LINKED', confirmedBy: 'AUTO', entry: cand('OCCITANIE', 40) } });
    expect(await screen.findByText(/Trouvé automatiquement/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ce n'est pas moi/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "C'est moi — MARTIN Paul, OCCITANIE" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('OCCITANIE'));
  });
  it('nom approchant : la fiche choisie part avec son nom', async () => {
    const { confirm } = setup({ ranking, state: { kind: 'CANDIDATES', reconfirm: false, near: true, candidates: [{ ...cand('OCCITANIE', 40), nameKey: 'martin lopez|paul' }] } });
    expect(await screen.findByText(/ces fiches s’en approchent/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /C'est moi/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('OCCITANIE', 'martin lopez|paul'));
  });
  it('demande le sexe quand il manque', async () => {
    setup({ ranking: null, state: { kind: 'SEX_REQUIRED' } });
    expect(await screen.findByText('Renseignez votre sexe pour retrouver votre classement.')).toBeInTheDocument();
  });
  it('dit « pas trouvé » avec le mois', async () => {
    setup({ ranking, state: { kind: 'NOT_FOUND', reconfirm: false } });
    expect(await screen.findByText(/Pas trouvé dans le classement FFT d’août 2026/)).toBeInTheDocument();
  });
  it("ne rend rien tant qu'aucun classement n'est importé", async () => {
    const { load } = setup({ ranking: null, state: { kind: 'NO_IMPORT' } });
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.queryByLabelText('Classement FFT')).toBeNull();
  });
});
