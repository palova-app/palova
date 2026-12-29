import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { DrawBoard } from '../../../components/tournament/DrawBoard';
import { api } from '../../../lib/api';
import type { DrawMatch, TournamentDraw } from '../../../lib/api';

// Automock : chaque méthode api.* devient un jest.fn — beforeEach purge compteurs et files.
jest.mock('@/lib/api');

const team = (regId: string, seed: number, a: string, b: string) => ({
  regId, seed, players: [a, b] as [string, string],
});

const baseMatch = (overrides: Partial<DrawMatch>): DrawMatch => ({
  id: 'm?', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
  teamA: null, teamB: null, teamABye: false, teamBBye: false,
  sets: null, winner: null, forfeitTeam: null, walkover: false,
  winnerRank: null, loserRank: null, playedAt: null, startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  ...overrides,
});

/** Tableau de 4 : 2 demies + finale + petite finale. */
const fourMatches = (): DrawMatch[] => [
  baseMatch({ id: 'm1', position: 1, teamA: team('r1', 1, 'Alice A', 'Anna B'), teamB: team('r4', 4, 'Dan D', 'Dave E'), winnerToMatchId: 'm3', winnerToSlot: 1, loserToMatchId: 'm4', loserToSlot: 1 }),
  baseMatch({ id: 'm2', position: 2, teamA: team('r2', 2, 'Bob B', 'Bill C'), teamB: team('r3', 3, 'Carl C', 'Cami D'), winnerToMatchId: 'm3', winnerToSlot: 2, loserToMatchId: 'm4', loserToSlot: 2 }),
  baseMatch({ id: 'm3', round: 2, position: 1, label: 'Finale', winnerRank: 1, loserRank: 2 }),
  baseMatch({ id: 'm4', round: 2, position: 2, label: 'Places 3-4', winnerRank: 3, loserRank: 4 }),
];

const view = (overrides: Partial<TournamentDraw>): TournamentDraw => ({
  tournament: { id: 't1', name: 'P100 du club', category: 'P100', gender: 'MEN', scoreFormat: 'B1', palette: 'BLEU' },
  drawStatus: 'NONE', config: null, compositionStale: false, rounds: 0,
  registrations: [
    { regId: 'r1', seedWeight: 800, captainRankPoints: null, partnerRankPoints: null, avgRating: 1700, captainName: 'Alice A', partnerName: 'Anna B' },
    { regId: 'r2', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1600, captainName: 'Bob B', partnerName: 'Bill C' },
    { regId: 'r3', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1500, captainName: 'Carl C', partnerName: 'Cami D' },
    { regId: 'r4', seedWeight: null, captainRankPoints: null, partnerRankPoints: null, avgRating: 1400, captainName: 'Dan D', partnerName: 'Dave E' },
  ],
  matches: [], ranking: [],
  ...overrides,
});

const composing = (): TournamentDraw => view({
  drawStatus: 'COMPOSING', rounds: 2,
  config: { mode: 'SEEDED', teamCount: 4, size: 4, byes: 0, seedCount: 2 },
  matches: fourMatches(),
});

const running = (): TournamentDraw => view({
  drawStatus: 'RUNNING', rounds: 2,
  config: { mode: 'SEEDED', teamCount: 4, size: 4, byes: 0, seedCount: 2 },
  matches: fourMatches(),
});

const renderBoard = () => render(
  <ThemeProvider>
    <DrawBoard mode="referee" slug="demo" tournamentId="t1" token="tok" />
  </ThemeProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('DrawBoard — import du fichier d’inscriptions', () => {
  /**
   * ⚠️ **Garde de POINT DE MONTAGE.** Du 2026-08-03 au 2026-09-20, le cockpit a été servi par
   * Next, branché au backend, couvert de tests — et atteignable par AUCUN bouton, sept semaines
   * durant. Seul un test qui part de la PORTE attrape cette classe de trou : ici, l'import est
   * inutile si le J/A ne trouve pas par où l'ouvrir.
   */
  it('s’ouvre depuis l’étape Binômes et envoie les lignes lues', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    (api.refereeImportRegistrations as jest.Mock).mockResolvedValue({
      created: 1, total: 1, unverified: [], rejected: [],
    });
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importer un fichier' }));
    expect(await screen.findByText('Importer les inscriptions')).toBeInTheDocument();

    // On ne peut pas importer tant qu'aucun fichier n'est lu : le bouton reste inerte.
    expect(screen.getByRole('button', { name: /^Importer$/ })).toBeDisabled();
  });

  it('un import refusé s’affiche DANS la feuille, pas derrière le voile', async () => {
    /**
     * ⚠️ Le hook posait l'erreur dans le bandeau de la coquille, qui vit SOUS la modale : on
     * appuyait sur « Importer » et il ne se passait rien. Une erreur invisible est pire qu'une
     * erreur : elle passe pour un bouton cassé. (Règle de `DialogShell`, déjà payée ailleurs.)
     */
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    (api.refereeImportRegistrations as jest.Mock).mockRejectedValue(new Error('IMPORT_TOO_LARGE'));
    const { container } = renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importer un fichier' }));
    await screen.findByText('Importer les inscriptions');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const csv = 'Joueur 1;Joueur 2\nAda Bernard;Ines Colin\n';
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([csv], 'inscrits.csv', { type: 'text/csv' })] } });
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Importer 1 binôme$/ }));

    // ⚠️ `within(le dialogue)` et jamais `screen` : jsdom n'occulte rien, donc un message posé
    // dans le bandeau de la coquille — sous le voile, invisible pour un humain — passerait un
    // `screen.findByText`. La garde n'a de sens que si elle exige l'intérieur de la feuille.
    const sheet = await screen.findByRole('dialog', { name: 'Importer les inscriptions' });
    expect(await within(sheet).findByText(/200 binômes au maximum/)).toBeInTheDocument();
    // Et la feuille reste ouverte, avec le fichier lu — on ne perd pas son travail.
    expect(within(sheet).getByRole('button', { name: /^Importer 1 binôme$/ })).toBeInTheDocument();
  });

  it('un classeur Excel est reconnu, et on dit quoi en faire', async () => {
    // Lire un .xlsx ne lève RIEN (c'est un zip) : sans contrôle, le J/A lisait « Aucun binôme
    // lisible », le message le moins utile ici.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    const { container } = renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importer un fichier' }));
    await screen.findByText('Importer les inscriptions');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const xlsx = 'PK\u0003\u0004\u0014\u0000\u0000\u0000\b\u0000[Content_Types].xml';
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([xlsx], 'inscrits.xlsx')] } });
    });
    expect(await screen.findByText(/Enregistrer sous/)).toBeInTheDocument();
  });

  it('nomme les colonnes acceptées — un format deviné est un format non utilisé', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importer un fichier' }));
    expect(await screen.findByText('Colonnes reconnues')).toBeInTheDocument();
  });

  it('dit quoi faire quand aucun binôme n’est encore inscrit', async () => {
    // ⚠️ Une étape « Binômes » vide et muette se lit comme une panne — et c'est justement
    // l'écran où l'import prend tout son sens.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({ registrations: [] }));
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    expect(await screen.findByText(/Importez le fichier d’inscriptions du club/)).toBeInTheDocument();
  });
});

describe('DrawBoard — ce que les joueurs voient avant le tournoi', () => {
  it('« Quand je le décide » : publier ouvre la liste ; le tableau attend d’être tiré', async () => {
    const v = view({});
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({
      ...v, drawStatus: 'NONE', tournament: { ...v.tournament, pairsVisibility: 'MANUAL', drawVisibility: 'MANUAL' },
    });
    (api.refereeSetDrawVisibility as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Réglages' }));
    expect(screen.getByRole('button', { name: 'À publier après le tirage' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Publier la liste maintenant' }));
    await waitFor(() => expect(api.refereeSetDrawVisibility).toHaveBeenCalledWith('demo', 't1', { pairsVisibility: 'OPEN' }, 'tok'));
  });

  it('le choix vit dans Réglages et part au serveur', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    (api.refereeSetDrawVisibility as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    // Deux réglages indépendants : chacun n'envoie QUE son champ.
    const pairs = await screen.findByRole('radiogroup', { name: 'La liste des paires' });
    fireEvent.click(within(pairs).getByRole('radio', { name: 'Jamais' }));
    await waitFor(() => expect(api.refereeSetDrawVisibility).toHaveBeenCalledWith('demo', 't1', { pairsVisibility: 'NEVER' }, 'tok'));
    const draw = screen.getByRole('radiogroup', { name: 'Le tableau' });
    // Défaut pré-coché : le tableau au lancement (le comportement d'avant le réglage).
    expect(within(draw).getByRole('radio', { name: 'Au lancement' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(draw).getByRole('radio', { name: 'Dès le tirage' }));
    await waitFor(() => expect(api.refereeSetDrawVisibility).toHaveBeenCalledWith('demo', 't1', { drawVisibility: 'OPEN' }, 'tok'));
  });
});

describe('DrawBoard — composeur', () => {
  it('liste les inscrits et compose en Réglementaire par défaut', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    (api.refereeComposeDraw as jest.Mock).mockResolvedValue(composing());
    renderBoard();
    // Le cockpit ouvre sur l'étape 01 (Réglages) ; les binômes sont l'étape 02.
    fireEvent.click(await screen.findByRole('button', { name: 'Binômes' }));
    expect(await screen.findByText(/Alice A/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Faire le tirage' }));
    await waitFor(() => expect(api.refereeComposeDraw).toHaveBeenCalledWith('demo', 't1', 'SEEDED', 'tok', null));
    // la réponse du compose remplace la vue (aperçu du tour 1, échanges possibles)
    expect(await screen.findByText(/Touchez deux équipes/)).toBeInTheDocument();
  });

  it('bascule en Tirage intégral avant de composer', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(view({}));
    (api.refereeComposeDraw as jest.Mock).mockResolvedValue(composing());
    renderBoard();
    // ⚠️ Le mode de tirage vit sur l'étape « Tirage », pas dans les réglages — c'est le mot
    // que cherche un J/A, et l'étape doit être ouvrable AVANT d'avoir tiré.
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage au sort intégral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Faire le tirage' }));
    await waitFor(() => expect(api.refereeComposeDraw).toHaveBeenCalledWith('demo', 't1', 'RANDOM', 'tok', null));
  });

  it('échange deux équipes du tour 1 par deux taps', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(composing());
    (api.refereeSwapDrawSlots as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText(/Touchez deux équipes/);
    fireEvent.click(screen.getByRole('button', { name: 'Échanger Alice A / Anna B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Échanger Carl C / Cami D' }));
    await waitFor(() => expect(api.refereeSwapDrawSlots).toHaveBeenCalledWith(
      'demo', 't1', { matchId: 'm1', slot: 1 }, { matchId: 'm2', slot: 2 }, 'tok'
    ));
    // rechargement après l'échange
    expect((api.refereeGetDraw as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('« Lancer le tournoi » exige une confirmation avant l’appel', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(composing());
    (api.refereeStartDraw as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText(/Touchez deux équipes/);
    fireEvent.click(screen.getByRole('button', { name: 'Lancer le tournoi' }));
    expect(api.refereeStartDraw).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lancer' }));
    await waitFor(() => expect(api.refereeStartDraw).toHaveBeenCalledWith('demo', 't1', 'tok'));
  });

  it('bandeau « composition périmée » quand les inscriptions ont changé', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({ ...composing(), compositionStale: true });
    renderBoard();
    expect(await screen.findByText(/inscriptions ont changé/i)).toBeInTheDocument();
  });
});

describe('DrawBoard — pilotage', () => {
  it('RUNNING masque le composeur et liste les matchs à jouer', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    renderBoard();
    await screen.findByText('Finale');
    expect(screen.queryByRole('button', { name: 'Composer le tableau' })).not.toBeInTheDocument();
    // Deux surfaces offrent la saisie, et c'est voulu : la file « Prêts à lancer » (le geste
    // du jour J) et le tableau lui-même (la correction). On compte donc chacune.
    expect(screen.getAllByRole('button', { name: 'Saisir sans lancer' }).length).toBe(2);
    expect(screen.getAllByRole('button', { name: /^Saisir le score :/ }).length).toBe(2);
  });

  it('tableau lancé : Réglages, Binômes et Tirage restent ouverts, en lecture seule', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    renderBoard();
    await screen.findByText('Finale');

    fireEvent.click(screen.getByRole('button', { name: 'Binômes' }));
    expect(await screen.findByText(/binômes et leurs poids sont figés/)).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importer un fichier' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tirage' }));
    expect(await screen.findByText(/tel qu’il a été tiré/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Échanger / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faire le tirage' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Réglages' }));
    expect(await screen.findByText(/Figé depuis le lancement/)).toBeInTheDocument();
  });

  it('saisit un score en manches → payload sets + vainqueur déduit', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    (api.refereeEnterScore as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getByRole('button', { name: /^Saisir .*Alice A/ }));
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set 1'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set 1'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set 2'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set 2'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le score' }));
    await waitFor(() => expect(api.refereeEnterScore).toHaveBeenCalledWith(
      'demo', 't1', 'm1', { sets: [[6, 3], [6, 4]], winner: 1 }, 'tok'
    ));
  });

  it('forfait d’une équipe → payload forfeitTeam + vainqueur imposé', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    (api.refereeEnterScore as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getByRole('button', { name: /^Saisir .*Alice A/ }));
    // Le forfait est derrière un geste de plus, et nomme le binôme.
    fireEvent.click(screen.getByRole('button', { name: 'Forfait / abandon…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forfait Éq. 2' }));
    await waitFor(() => expect(api.refereeEnterScore).toHaveBeenCalledWith(
      'demo', 't1', 'm1', { winner: 1, forfeitTeam: 2 }, 'tok'
    ));
  });

  it('correction refusée (aval scoré) → cascade proposée → effacement + re-saisie', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    (api.refereeEnterScore as jest.Mock)
      .mockRejectedValueOnce(new Error('DOWNSTREAM_SCORED'))
      .mockResolvedValueOnce({ ok: true });
    (api.refereeClearScore as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getByRole('button', { name: /^Saisir .*Alice A/ }));
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set 1'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set 1'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Éq. 1 · Set 2'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Éq. 2 · Set 2'), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le score' }));
    // le refus DOWNSTREAM_SCORED ouvre la confirmation de cascade
    expect(await screen.findByText('Des matchs suivants sont déjà scorés')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer et corriger' }));
    await waitFor(() => expect(api.refereeClearScore).toHaveBeenCalledWith('demo', 't1', 'm1', true, 'tok'));
    await waitFor(() => expect(api.refereeEnterScore).toHaveBeenLastCalledWith(
      'demo', 't1', 'm1', { sets: [[3, 6], [2, 6]], winner: 2 }, 'tok'
    ));
  });

  it('COMPLETED : le classement affiche le podium', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue({
      ...running(), drawStatus: 'COMPLETED',
      ranking: [
        { rank: 1, regId: 'r1', players: ['Alice A', 'Anna B'], points: null },
        { rank: 2, regId: 'r2', players: ['Bob B', 'Bill C'], points: null },
        { rank: 3, regId: 'r3', players: ['Carl C', 'Cami D'], points: null },
        { rank: 4, regId: 'r4', players: ['Dan D', 'Dave E'], points: null },
      ],
    });
    renderBoard();
    const heading = await screen.findByText('Classement final');
    const section = heading.closest('section') as HTMLElement;
    // Podium en tuiles : le binôme vainqueur apparaît (aussi dans les rounds ci-dessus,
    // d'où le scope sur la section « Classement ») avec sa médaille.
    expect(within(section).getByText('Alice A / Anna B')).toBeInTheDocument();
    // ⚠️ SPAN et plus DIV : depuis la refonte « la feuille » (2026-09-21), le podium n'est plus
    // trois tuiles mais les trois premières LIGNES du classement, leur rang porté par l'encre
    // de la médaille au lieu d'un disque plein.
    expect(within(section).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1')).toBeInTheDocument();
    expect(within(section).getByText('Vainqueur')).toBeInTheDocument();
  });

  // Un match démarré (startedAt non nul, pas encore de vainqueur) — pour les tests de lancement/arrêt.
  const runningWithStartedMatch = (): TournamentDraw => {
    const d = running();
    d.matches = d.matches.map((m) => (m.id === 'm1' ? { ...m, startedAt: '2026-07-29T10:00:00.000Z' } : m));
    return d;
  };

  it('« Lancer le match » ouvre la confirmation puis appelle startMatch avec le terrain saisi', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    (api.refereeStartDrawMatch as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getByRole('button', { name: /^Saisir .*Alice A/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lancer le match' }));
    expect(await screen.findByText('Lancer ce match ?')).toBeInTheDocument();
    expect(api.refereeStartDrawMatch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Terrain'), { target: { value: 'Court 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lancer sur Court 2' }));
    await waitFor(() => expect(api.refereeStartDrawMatch).toHaveBeenCalledWith('demo', 't1', 'm1', 'Court 2', 'tok'));
  });

  it('annonce un terrain depuis la file, sans lancer le match, puis sait le retirer', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    (api.refereeAnnounceDrawCourt as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getAllByRole('button', { name: 'Annoncer le terrain' })[0]);
    // Rien à annoncer tant qu'aucun terrain n'est choisi.
    expect(screen.getByRole('button', { name: 'Annoncer' })).toBeDisabled();
    const d = running();
    d.matches = d.matches.map((m) => (m.id === 'm1' ? { ...m, courtLabel: '3' } : m));
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(d);
    fireEvent.change(screen.getByLabelText('Terrain'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Annoncer' }));
    await waitFor(() => expect(api.refereeAnnounceDrawCourt).toHaveBeenCalledWith('demo', 't1', 'm1', '3', 'tok'));
    expect(api.refereeStartDrawMatch).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Changer de terrain' }));
    fireEvent.change(screen.getByLabelText('Terrain'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retirer l’annonce' }));
    await waitFor(() => expect(api.refereeAnnounceDrawCourt).toHaveBeenLastCalledWith('demo', 't1', 'm1', null, 'tok'));
  });

  it('« Annuler le lancement » appelle unstartMatch directement, sans confirmation', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(runningWithStartedMatch());
    (api.refereeUnstartDrawMatch as jest.Mock).mockResolvedValue({ ok: true });
    renderBoard();
    await screen.findByText('Finale');
    fireEvent.click(screen.getByRole('button', { name: /^Saisir .*Alice A/ }));
    expect(screen.queryByRole('button', { name: 'Lancer le match' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler le lancement' }));
    expect(screen.queryByText('Lancer ce match ?')).not.toBeInTheDocument();
    await waitFor(() => expect(api.refereeUnstartDrawMatch).toHaveBeenCalledWith('demo', 't1', 'm1', 'tok'));
  });

  it('le compteur « sur le court » n’apparaît que si un match est réellement démarré', async () => {
    /**
     * ⚠️ Le libellé a changé avec la refonte « la feuille » (2026-09-21) : ce n'est plus une
     * pastille « 1 match en cours » parmi cinq autres sur un dégradé, c'est le SEUL élément
     * coloré de l'en-tête, posé à côté du nom du tournoi — « 1 sur le court ».
     *
     * ⚠️ Viser `/en cours/` ne marche plus : la file du jour J écrit « Aucun match en cours. »
     * quand elle est vide, et l'assertion négative tombait dessus. On vise le compteur lui-même.
     */
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(running());
    const { unmount } = renderBoard();
    await screen.findByText('Finale');
    expect(screen.queryByText(/sur le court$/)).not.toBeInTheDocument();
    unmount();

    (api.refereeGetDraw as jest.Mock).mockResolvedValue(runningWithStartedMatch());
    renderBoard();
    expect(await screen.findByText(/1 sur le court/)).toBeInTheDocument();
  });
});

describe('DrawBoard — tetes de serie protegees', () => {
  /** 12 binomes → tableau de 16, 4 exempts : le cas ou le reglage compte vraiment. */
  const twelve = (): TournamentDraw => view({
    drawStatus: 'NONE',
    registrations: Array.from({ length: 12 }, (_, i) => ({
      regId: `r${i + 1}`, seedWeight: 1000 - i, captainRankPoints: null, partnerRankPoints: null,
      avgRating: 1500, captainName: `Cap${i + 1}`, partnerName: `Par${i + 1}`,
    })),
  });

  const openTirage = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage' }));
  };

  it('propose le nombre federal par defaut, et ne transmet aucune consigne', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    (api.refereeComposeDraw as jest.Mock).mockResolvedValue(composing());
    renderBoard();
    await openTirage();
    // 12 binomes → 16 places, 4 exempts → 4 TS selon la regle.
    expect(await screen.findByRole('button', { name: 'Règle FFT (4)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Faire le tirage' }));
    await waitFor(() => expect(api.refereeComposeDraw).toHaveBeenCalledWith('demo', 't1', 'SEEDED', 'tok', null));
  });

  it('transmet le nombre choisi par le juge-arbitre', async () => {
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    (api.refereeComposeDraw as jest.Mock).mockResolvedValue(composing());
    renderBoard();
    await openTirage();
    fireEvent.click(await screen.findByRole('button', { name: '8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Faire le tirage' }));
    await waitFor(() => expect(api.refereeComposeDraw).toHaveBeenCalledWith('demo', 't1', 'SEEDED', 'tok', 8));
  });

  it('avertit quand on protege moins de paires qu il y a d exempts', async () => {
    // ⚠️ On DIT la consequence au lieu de corriger en douce : sous le nombre d'exempts, les
    // exemptions ne reviennent plus aux mieux classees.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    renderBoard();
    await openTirage();
    expect(screen.queryByText(/exemptions seront tirées au sort/i)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '2' }));
    expect(await screen.findByText(/exemptions seront tirées au sort/i)).toBeInTheDocument();
  });

  it('cache le reglage en tirage au sort integral', async () => {
    // Personne n'y est protege : offrir le reglage laisserait croire le contraire.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    renderBoard();
    await openTirage();
    expect(await screen.findByRole('button', { name: 'Règle FFT (4)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirage au sort intégral' }));
    expect(screen.queryByRole('button', { name: 'Règle FFT (4)' })).not.toBeInTheDocument();
  });

  it('l etape Tirage s ouvre AVANT le premier tirage', async () => {
    // Elle etait verrouillee tant qu'on n'avait pas tire : l'etape qui porte le mot ne
    // s'ouvrait qu'APRES le geste qu'elle nomme.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    renderBoard();
    await openTirage();
    expect(await screen.findByText(/n’est pas encore tiré/i)).toBeInTheDocument();
    // La taille du tableau est expliquée UNE fois, par le panneau du dessus — la pastille de
    // l'en-tête, elle, dit l'état du tournoi, ce n'est pas la même phrase.
    expect(screen.getByText(/12 binômes → tableau de 16/i)).toBeInTheDocument();
  });
});

describe('DrawBoard — la phrase d explication suit le reglage', () => {
  const twelve = (): TournamentDraw => view({
    drawStatus: 'NONE',
    registrations: Array.from({ length: 12 }, (_, i) => ({
      regId: `r${i + 1}`, seedWeight: 1000 - i, captainRankPoints: null, partnerRankPoints: null,
      avgRating: 1500, captainName: `Cap${i + 1}`, partnerName: `Par${i + 1}`,
    })),
  });

  it('n annonce plus « les TS 1 a 4 sont exemptees » quand on en protege moins', async () => {
    // ⚠️ Deux phrases qui se contredisent a 30 px d'ecart, c'est pire que pas de phrase.
    (api.refereeGetDraw as jest.Mock).mockResolvedValue(twelve());
    renderBoard();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirage' }));
    expect(await screen.findByText(/têtes de série 1 à 4 sont exemptées/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(screen.queryByText(/têtes de série 1 à 4 sont exemptées/i)).not.toBeInTheDocument();
    expect(screen.getByText(/4 paires seront exemptées du premier tour/i)).toBeInTheDocument();
  });
});
