import { useEffect, useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { MyPadelPanel } from '../../../components/playerRank/MyPadelPanel';
import { RankSheet } from '../../../components/playerRank/RankSheet';
import { rankFigures } from '../../../lib/tournament/declaredRank';
import type { DeclaredRank, MyPadel } from '../../../lib/api';

const getRatingHistory = jest.fn(), getMyRating = jest.fn(), getMyPadel = jest.fn(), saveMyRank = jest.fn(), deleteMyRank = jest.fn(), saveMyPadelSettings = jest.fn();
jest.mock('../../../lib/api', () => ({ api: {
  getMyPadel: (...a: unknown[]) => getMyPadel(...a), getRatingHistory: (...a: unknown[]) => getRatingHistory(...a), getMyRating: (...a: unknown[]) => getMyRating(...a), saveMyRank: (...a: unknown[]) => saveMyRank(...a),
  deleteMyRank: (...a: unknown[]) => deleteMyRank(...a), saveMyPadelSettings: (...a: unknown[]) => saveMyPadelSettings(...a),
} }));

const data = (over: object = {}) => ({
  current: { month: '2026-12', date: '2026-12-01', official: true }, next: { month: '2027-01', date: '2027-01-05', official: true },
  oldestMonth: '2026-01', ranks: [{ month: '2026-11', rank: 8013 }, { month: '2026-12', rank: 7982 }],
  goal: null, shared: false, sharing: 'ALLOWED', licensed: true, ...over,
});
beforeEach(() => { jest.clearAllMocks(); getMyPadel.mockResolvedValue(data()); getRatingHistory.mockResolvedValue([]); getMyRating.mockResolvedValue(null); });
/** Comme la page : elle charge la fiche, et ses chiffres suivent chaque saisie. */
function Host({ official }: { official?: DeclaredRank[] }) {
  const [d, setD] = useState<MyPadel | null>(null);
  useEffect(() => { getMyPadel().then(setD); }, []);
  return d && <><RankSheet figures={rankFigures(d.ranks, null)} lines={[]} /><MyPadelPanel token="tok" data={d} onData={setD} official={official} /></>;
}
const mount = (official?: DeclaredRank[]) => render(<ThemeProvider><Host official={official} /></ThemeProvider>);
/** Le rang du mois est connu : la saisie est repliée. */
const reopen = async () => fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un autre mois' }));

it('montre le rang déclaré, la progression et la prochaine sortie', async () => {
  mount();
  expect(await screen.findByText('+31')).toBeInTheDocument();
  expect(screen.getByText(/Prochain classement le 5 janv/)).toBeInTheDocument();
  expect((await screen.findByRole('img')).getAttribute('aria-label')).toMatch(/novembre 2026.*décembre 2026/);
});
it('enregistre le rang du dernier classement sorti', async () => {
  getMyPadel.mockResolvedValue(data({ ranks: [] }));
  saveMyRank.mockResolvedValue(data());
  mount();
  fireEvent.change(await screen.findByLabelText('Votre rang'), { target: { value: '7 982e' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(saveMyRank).toHaveBeenCalledWith({ month: '2026-12', rank: 7982, confirmed: false }, 'tok'));
  expect(await screen.findByText('+31')).toBeInTheDocument();
});
it('n’envoie rien si le rang est illisible', async () => {
  mount();
  await reopen();
  fireEvent.change(await screen.findByLabelText('Votre rang'), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/en chiffres/);
  expect(saveMyRank).not.toHaveBeenCalled();
});
it('fait confirmer un écart énorme', async () => {
  saveMyRank.mockRejectedValueOnce(new Error('RANK_JUMP_UNCONFIRMED')).mockResolvedValueOnce(data());
  mount();
  await reopen();
  fireEvent.change(await screen.findByLabelText('Votre rang'), { target: { value: '798' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Oui, enregistrer' }));
  await waitFor(() => expect(saveMyRank).toHaveBeenLastCalledWith({ month: '2026-12', rank: 798, confirmed: true }, 'tok'));
});
it('partage fermé à un mineur, et expliqué', async () => {
  getMyPadel.mockResolvedValue(data({ sharing: 'MINOR' }));
  mount();
  const sw = await screen.findByRole('switch');
  fireEvent.click(sw);
  expect(sw).toHaveTextContent(/moins de 18 ans/);
  expect(saveMyPadelSettings).not.toHaveBeenCalled();
});
it('rang du mois connu : saisie repliée ; nouveau classement sorti : saisie ouverte', async () => {
  const { unmount } = mount();
  expect(await screen.findByRole('button', { name: 'Ajouter un autre mois' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Votre rang')).toBeNull();
  unmount();
  getMyPadel.mockResolvedValue(data({ ranks: [{ month: '2026-11', rank: 8013 }] }));
  mount();
  expect(await screen.findByLabelText('Votre rang')).toBeInTheDocument();
});
it('objectif : chemin restant, puis changement', async () => {
  getMyPadel.mockResolvedValue(data({ goal: 7000 }));
  saveMyPadelSettings.mockResolvedValue(data({ goal: 6000 }));
  mount();
  expect(await screen.findByText(/982 places à gagner/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Changer d’objectif' }));
  fireEvent.change(screen.getByLabelText('Rang visé'), { target: { value: '6000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer l’objectif' }));
  await waitFor(() => expect(saveMyPadelSettings).toHaveBeenCalledWith({ goal: 6000 }, 'tok'));
  expect(await screen.findByRole('button', { name: 'Changer d’objectif' })).toBeInTheDocument();
});
it('rang trouvé dans le classement chargé : plus rien à recopier', async () => {
  getMyPadel.mockResolvedValue(data({ ranks: [], goal: 7000 }));
  mount([{ month: '2026-12', rank: 7500 }]);
  expect(await screen.findByText(/500 places à gagner/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Votre rang')).toBeNull();
  expect(screen.queryByText(/Tous mes rangs/)).toBeNull();
});
it('aucun rang : la saisie seule, ni objectif, ni courbes vides', async () => {
  getMyPadel.mockResolvedValue(data({ ranks: [] }));
  mount();
  expect(await screen.findByLabelText('Votre rang')).toBeInTheDocument();
  expect(screen.queryByText('Mon objectif')).toBeNull();
  expect(screen.queryByText(/pour tracer votre courbe/)).toBeNull();
});
