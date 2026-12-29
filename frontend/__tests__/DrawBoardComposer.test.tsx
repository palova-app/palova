import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DrawBoard } from '@/components/tournament/DrawBoard';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  api: {
    refereeGetDraw: jest.fn(),
    refereeUpdateDrawWeights: jest.fn().mockResolvedValue({ ok: true }),
    refereeSetDrawScoreFormat: jest.fn().mockResolvedValue({ ok: true }),
    refereeSetDrawVisibility: jest.fn().mockResolvedValue({ ok: true }),
  },
}));

const view = {
  tournament: { id: 't1', name: 'Open de test', category: 'P100', gender: 'MEN', scoreFormat: 'B1' },
  drawStatus: 'NONE',
  config: null,
  compositionStale: false,
  rounds: 0,
  registrations: [
    { regId: 'r1', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1500, captainName: 'Martin', partnerName: 'Bernard' },
    { regId: 'r2', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1500, captainName: 'Garcia', partnerName: 'Mora' },
    { regId: 'r3', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1500, captainName: 'Diaz', partnerName: 'Lopez' },
    { regId: 'r4', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1500, captainName: 'Roussel', partnerName: 'Faure' },
  ],
  matches: [],
  ranking: [],
};

beforeEach(() => {
  (api.refereeGetDraw as jest.Mock).mockResolvedValue(view);
  jest.clearAllMocks();
  (api.refereeGetDraw as jest.Mock).mockResolvedValue(view);
});

const mount = () => render(
  <ThemeProvider>
    <DrawBoard mode="referee" slug="club" tournamentId="t1" token="tok" />
  </ThemeProvider>,
);

/**
 * Les binômes et leurs classements vivent sur l'étape 02 du cockpit — le parcours s'ouvre sur
 * l'étape 01 (Réglages). Un tap, et on y est.
 */
const openTeams = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
};

describe('composeur', () => {
  it('offre un champ de classement par joueur', async () => {
    mount();
    await openTeams();
    expect(await screen.findByLabelText('Classement de Martin')).toBeInTheDocument();
    expect(screen.getByLabelText('Classement de Bernard')).toBeInTheDocument();
  });

  it('envoie le classement saisi au serveur', async () => {
    mount();
    await openTeams();
    const field = await screen.findByLabelText('Classement de Martin');
    fireEvent.change(field, { target: { value: '1450' } });
    fireEvent.blur(field);
    await waitFor(() => {
      expect(api.refereeUpdateDrawWeights).toHaveBeenCalledWith(
        'club', 't1', [{ regId: 'r1', captainRankPoints: 1450 }], 'tok',
      );
    });
  });

  it('affiche le poids calculé quand les deux classements sont connus', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({
      ...view,
      registrations: [
        { ...view.registrations[0], captainRankPoints: 1450, partnerRankPoints: 1620, seedWeight: 3070 },
        ...view.registrations.slice(1),
      ],
    });
    mount();
    await openTeams();
    expect(await screen.findByText('3070')).toBeInTheDocument();
  });

  it('change de famille de format en gardant le point décisif courant', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'D · Set de 9' }));
    await waitFor(() => {
      expect(api.refereeSetDrawScoreFormat).toHaveBeenCalledWith('club', 't1', 'D1', 'tok');
    });
  });

  // Le point décisif est un SwitchRow depuis que le sélecteur de format est partagé avec la
  // modale de création (`ScoreFormatPicker`) : rôle `switch`, nom composé du titre ET de la
  // description, et `aria-disabled` au lieu de l'attribut natif.
  it('bascule le point décisif sans changer de famille', async () => {
    mount();
    // la fixture est en B1 → cocher le point décisif donne B2
    fireEvent.click(await screen.findByRole('switch', { name: /Point décisif/ }));
    await waitFor(() => {
      expect(api.refereeSetDrawScoreFormat).toHaveBeenCalledWith('club', 't1', 'B2', 'tok');
    });
  });

  it('verrouille le point décisif sur les formats qui l\'imposent', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({
      ...view,
      tournament: { ...view.tournament, scoreFormat: 'E' },
    });
    mount();
    const sw = await screen.findByRole('switch', { name: /Point décisif/ });
    expect(sw).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/Imposé par le format/)).toBeInTheDocument();
    // Et le verrou tient : le tap ne déclenche aucun enregistrement.
    fireEvent.click(sw);
    expect(api.refereeSetDrawScoreFormat).not.toHaveBeenCalled();
  });

  it('affiche le format courant et son repos réglementaire', async () => {
    mount();
    // B1 → 2 sets à 6 jeux + super tie-break, 60 min
    expect(await screen.findByText(/2 sets à 6 jeux \+ super tie-break · repos réglementaire : 1 h/))
      .toBeInTheDocument();
  });
});

// Réglages par défaut du J/A (2026-09-29) : ses préférences de tirage PRÉ-SÉLECTIONNENT
// l'écran Tirage — le choix reste le sien au moment de tirer.
describe('préférences de tirage du J/A', () => {
  it('le mode préféré est pré-sélectionné', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({
      ...view, tournament: { ...view.tournament, drawDefaults: { drawMode: 'RANDOM', seedCount: null } },
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage' }));
    expect(await screen.findByRole('button', { name: 'Tirage au sort intégral' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sans préférence : réglementaire, comme avant', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage' }));
    expect(await screen.findByRole('button', { name: 'Réglementaire' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('réglages du tournoi : classements et groupe en annonces', () => {
  it('les deux interrupteurs enregistrent leur réglage', async () => {
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: /Classements et poids/ }));
    await waitFor(() => expect(api.refereeSetDrawVisibility).toHaveBeenCalledWith('club', 't1', { showRankPoints: false }, 'tok'));
    fireEvent.click(screen.getByRole('switch', { name: /en annonces/ }));
    await waitFor(() => expect(api.refereeSetDrawVisibility).toHaveBeenCalledWith('club', 't1', { groupChatAnnounceOnly: true }, 'tok'));
  });
});
