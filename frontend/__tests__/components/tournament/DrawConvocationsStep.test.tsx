import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { DrawBoard } from '../../../components/tournament/DrawBoard';
import { api } from '../../../lib/api';

jest.mock('@/lib/api');

const draw = {
  tournament: { id: 't1', name: 'P100', category: 'P100', gender: 'MEN', scoreFormat: 'D2', palette: 'BLEU' },
  drawStatus: 'NONE', config: null, compositionStale: false, rounds: 0, registrations: [], matches: [], ranking: [],
};
const row = (regId: string, over = {}) => ({
  regId, players: [`${regId} Un`, `${regId} Deux`], at: '2099-12-23T18:00', sentFor: null, toSend: true, unreachable: [], ...over,
});
const view = (rows: unknown[], over = {}) => ({
  canSend: true, drawn: true, defaults: { start: '2099-12-23T18:00', matchMinutes: 45, courts: 4 }, rows, ...over,
});

// ⚠️ Les tests partent de la PORTE (le cockpit) : une étape que personne n'atteint ne sert à rien.
const open = async (props: object) => {
  render(<ThemeProvider><DrawBoard tournamentId="t1" token="tok" mode="referee" slug="demo" {...props} /></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Convocations' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.refereeGetDraw as jest.Mock).mockResolvedValue(draw);
  (api.adminGetDraw as jest.Mock).mockResolvedValue(draw);
});

it('juge-arbitre : envoie après confirmation, et seulement aux paires à prévenir', async () => {
  (api.refereeGetConvocations as jest.Mock).mockResolvedValue(view([row('A'), row('B', { toSend: false, sentFor: '2099-12-23T18:00' })]));
  (api.refereeSendConvocations as jest.Mock).mockResolvedValue({ ...view([row('A', { toSend: false })]), sent: 1 });
  await open({});
  fireEvent.click(await screen.findByRole('button', { name: 'Envoyer à 1 paire' }));
  expect(api.refereeSendConvocations).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Envoi lancé pour 1 paire.');
  expect(api.refereeSendConvocations).toHaveBeenCalledTimes(1);
});

it('montre les réponses des paires et coupe la question', async () => {
  (api.refereeGetConvocations as jest.Mock).mockResolvedValue(view(
    [row('A', { answer: 'CONFIRMED' }), row('B', { answer: 'DECLINED', toSend: false }), row('C')], { askParticipation: true }));
  (api.refereeSetAskParticipation as jest.Mock).mockResolvedValue(view([], { askParticipation: false }));
  await open({});
  expect(await screen.findByText('1 présente · 1 absente · 1 sans réponse')).toBeInTheDocument();
  expect(screen.getByText('Ne vient pas')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('switch', { name: /Demander aux paires/ }));
  await waitFor(() => expect(api.refereeSetAskParticipation).toHaveBeenCalledWith('demo', 't1', false, 'tok'));
});

it('club : propose les heures sans confirmation quand rien n’est posé', async () => {
  (api.adminGetConvocations as jest.Mock).mockResolvedValue(view([row('A', { at: null, toSend: false })]));
  (api.adminPlanConvocations as jest.Mock).mockResolvedValue(view([row('A')]));
  await open({ mode: 'staff', slug: undefined, clubId: 'c1' });
  fireEvent.change(await screen.findByLabelText('Terrains'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Proposer les heures' }));
  await waitFor(() => expect(api.adminPlanConvocations).toHaveBeenCalledWith('c1', 't1', { start: '2099-12-23T18:00', matchMinutes: 45, courts: 3 }, 'tok'));
  expect(await screen.findByText('À prévenir')).toBeInTheDocument();
});

it('corrige une heure à la sortie du champ, et dit l’heure déjà annoncée', async () => {
  (api.refereeGetConvocations as jest.Mock).mockResolvedValue(view([row('A', { sentFor: '2099-12-23T17:00', unreachable: ['A Deux'] })]));
  (api.refereeSetConvocation as jest.Mock).mockResolvedValue(view([row('A', { at: '2099-12-23T19:00' })]));
  await open({});
  expect(await screen.findByText('À prévenir : annoncé 17h00')).toBeInTheDocument();
  expect(screen.getByText(/à prévenir vous-même.*A Deux/)).toBeInTheDocument();
  const input = screen.getByLabelText('Heure de A Un / A Deux');
  fireEvent.blur(input);
  expect(api.refereeSetConvocation).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '2099-12-23T19:00' } });
  fireEvent.blur(input);
  await waitFor(() => expect(api.refereeSetConvocation).toHaveBeenCalledWith('demo', 't1', 'A', '2099-12-23T19:00', 'tok'));
});

it('un refus du serveur se lit en clair', async () => {
  (api.refereeGetConvocations as jest.Mock).mockResolvedValue(view([row('A')]));
  (api.refereeSendConvocations as jest.Mock).mockRejectedValue(new Error('CONVOCATION_PAST'));
  await open({});
  fireEvent.click(await screen.findByRole('button', { name: 'Envoyer à 1 paire' }));
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  expect(within(await screen.findByRole('alert')).getByText(/déjà passée/)).toBeInTheDocument();
});
