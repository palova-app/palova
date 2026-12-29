import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { OpenMatchSettings } from '../../../components/reservations/OpenMatchSettings';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { SIDE_COLOR } from '../../../components/match/MatchTeams';
import { TYPE_TINT } from '../../../components/reservations/MatchSegments';
import { contrastRatio, tintInk } from '../../../lib/theme/theme';

/**
 * UN composant pour les DEUX surfaces — l'écran de succès de la modale de réservation et la
 * carte de Mon agenda — donc UNE suite, montée dans les deux modes.
 *
 * ⚠️ Elle remplace `OpenMatchToggle.test.tsx` et `OpenMatchQuickSwitch.test.tsx`, qui testaient
 * deux jumeaux ayant déjà divergé de quatre façons (cf. la note de tête d'`OpenMatchSettings`).
 * Trois de ces écarts étaient invisibles à l'œil : c'est pour ça qu'ils ont vécu. Les tests
 * marqués « les deux surfaces » sont ceux qui les auraient attrapés — ne pas les réduire à une
 * seule surface.
 */
jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    setReservationVisibility: jest.fn().mockResolvedValue({ id: 'r1', visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null }),
    // Niveau du joueur : sert à préremplir la fourchette quand rien n'est mémorisé. Par défaut
    // inconnu → la partie s'ouvre sans fourchette.
    getMyRating: jest.fn().mockResolvedValue(null),
    // Sexe du viewer : sert à griser « Féminine » pour un homme. Par défaut non renseigné
    // → aucune restriction.
    getMyProfile: jest.fn().mockResolvedValue({ id: 'u-org', sex: null }),
  },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const clubVal: { club: { levelSystemEnabled?: boolean } | null } = { club: { levelSystemEnabled: true } };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

/** Composition d'un lavis (teinte + alpha) sur son fond — ce que l'œil voit du fond de carte. */
const washOver = (tint: string, alpha: number, ground: string) => {
  const ch = (hex: string, i: number) => parseInt(hex.replace('#', '').slice(i * 2, i * 2 + 2), 16);
  const mix = (i: number) => Math.round(alpha * ch(tint, i) + (1 - alpha) * ch(ground, i));
  return `#${[0, 1, 2].map((i) => mix(i).toString(16).padStart(2, '0')).join('')}`;
};

const now = Date.now();
const future = new Date(now + 48 * 3600e3).toISOString();

const resa = (over: Record<string, unknown> = {}) => ({
  id: 'r1', startTime: future, endTime: future, status: 'CONFIRMED', totalPrice: '25',
  resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
  capacity: 4,
  visibility: 'PRIVATE',
  participants: [
    { id: 'p-org', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
    { id: 'p2', userId: 'u2', isOrganizer: false, firstName: 'Ines', lastName: 'B', avatarUrl: null },
  ],
  ...over,
}) as never;

/** Carte de Mon agenda : l'horloge vient du parent, pas de titre de section. */
const wrap = (over = {}, onChanged = () => {}) =>
  render(<ThemeProvider><OpenMatchSettings reservation={resa(over)} token="abc" now={now} onChanged={onChanged} /></ThemeProvider>);

/** Écran de succès de la modale de réservation : kicker « Votre partie », horloge au montage. */
const wrapBooking = (over = {}, onChanged = () => {}) =>
  render(<ThemeProvider><OpenMatchSettings reservation={resa(over)} token="abc" header onChanged={onChanged} /></ThemeProvider>);

const genderGroup = () => screen.getByText('Genre de la partie');
const levelGroup = () => screen.getByText('Limiter le niveau des joueurs');

/** Les gestes qui ont divergé entre les deux jumeaux se jouent sur LES DEUX surfaces. */
const SURFACES: [string, typeof wrap][] = [['carte d’agenda', wrap], ['modale de réservation', wrapBooking]];

describe('OpenMatchSettings', () => {
  beforeEach(() => { jest.clearAllMocks(); localStorage.clear(); });
  // ⚠️ Le retablissement des faux timers appartient au CYCLE, pas au corps des tests : un `it()`
  // qui meurt avant son `useRealTimers()` les fait fuir sur tout le reste du fichier, dont les
  // promesses ne se resolvent plus — un vrai echec en repeint alors trois autres.
  afterEach(() => jest.useRealTimers());
  afterEach(() => { clubVal.club = { levelSystemEnabled: true }; });

  // ── Le même affichage des deux côtés ──────────────────────────────────────────────────────
  /**
   * ⚠️ LA raison d'être de la fusion (demandé par Emil le 2026-09-12 : « je veux le même
   * affichage que sur la réservation »). La carte d'agenda a porté deux formes propres à elle —
   * un panneau replié derrière un tap non annoncé, puis des pastilles compactes — pendant que la
   * modale déroulait tout. Ce test échoue si une forme par surface revient.
   */
  it('les deux surfaces rendent les MÊMES réglages, déroulés', () => {
    const open = { visibility: 'PUBLIC', gender: 'MIXED', targetLevelMin: 4, targetLevelMax: 6 };
    // Le nom accessible de chaque contrôle, dans l'ordre du DOM — c'est ce que le lecteur trouve.
    const controls = (r: ReturnType<typeof render>) => Array.from(r.baseElement.querySelectorAll('button'))
      .map((b) => b.getAttribute('aria-label') ?? b.textContent);

    const agenda = wrap(open);
    const fromAgenda = controls(agenda);
    expect(fromAgenda).toEqual(expect.arrayContaining(['Ouverte à tous', 'Féminine', 'Mixte', 'Limiter le niveau']));
    agenda.unmount();

    const booking = wrapBooking(open);
    expect(controls(booking)).toEqual(fromAgenda);
    // Les deux libellés de groupe sont là des deux côtés — plus aucune pastille à taper d'abord.
    expect(genderGroup()).toBeInTheDocument();
    expect(levelGroup()).toBeInTheDocument();
  });

  it('seul le kicker « Votre partie » distingue la modale de la carte d’agenda', () => {
    const agenda = wrap({ visibility: 'PUBLIC' });
    expect(screen.queryByText('Votre partie')).toBeNull();
    agenda.unmount();
    wrapBooking({ visibility: 'PUBLIC' });
    expect(screen.getByText('Votre partie')).toBeInTheDocument();
  });

  // ── Ce qui est offert, et quand ───────────────────────────────────────────────────────────
  it('padel confirmée future → segmenté Ouverte/Privée, « Privée » actif', () => {
    wrap();
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('résa déjà publique → « Ouverte » actif', () => {
    wrap({ visibility: 'PUBLIC' });
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('ne rend rien pour un sport sans parties ouvertes', () => {
    const { container } = wrap({
      resource: { id: 'res1', name: 'Court', sport: { key: 'badminton', name: 'Badminton' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
    });
    expect(container).toBeEmptyDOMElement();
  });

  // 2026-08-22 : le tennis peut ouvrir sa partie. Le genre reste padel — l'offrir ici serait un
  // réglage que le serveur efface en silence (`genderOk`).
  it('tennis : propose Ouverte/Privée, sans genre de partie', () => {
    wrap({
      resource: { id: 'res1', name: 'Court', sport: { key: 'tennis', name: 'Tennis' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
    });
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toBeInTheDocument();
    expect(screen.queryByText('Genre de la partie')).not.toBeInTheDocument();
  });

  // ⚠️ Les réglages fins ne contiennent QUE du padel (fourchette de niveau, genre). Au tennis, une
  // partie ouverte porterait un bloc vide entre le segmenté et les joueurs.
  it('tennis : une partie ouverte n’affiche aucun bloc de réglages vide', () => {
    wrap({
      visibility: 'PUBLIC',
      resource: { id: 'res1', name: 'Court', sport: { key: 'tennis', name: 'Tennis' }, club: { name: 'Club', slug: 'demo', timezone: 'Europe/Paris' } },
    });
    expect(screen.queryByTestId('open-match-settings')).not.toBeInTheDocument();
  });

  // Non-vacuité : au padel, la même partie ouverte les affiche — sans qu'on tape quoi que ce soit.
  it('padel : une partie ouverte affiche ses réglages fins', () => {
    wrap({ visibility: 'PUBLIC' });
    expect(screen.getByTestId('open-match-settings')).toBeInTheDocument();
  });

  // ⚠️ Régression vécue : le segmenté était gaté sur « il reste une place » (héritage du bouton
  // « Ouvrir », qui n'avait effectivement rien à proposer sur une partie complète). Résultat, sur
  // une partie ouverte COMPLÈTE — cas courant, une partie ouverte finit par se remplir — taper
  // « Privée » faisait disparaître les deux cartes d'un coup, sans aucun retour en arrière.
  const full = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, userId: `u${i}`, isOrganizer: i === 0, firstName: 'P', lastName: `${i}`, avatarUrl: null }));

  it('partie complète : le segmenté reste offert (refermer doit rester réversible)', () => {
    wrap({ participants: full });
    expect(screen.getByRole('button', { name: /Classée/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('partie ouverte ET complète : « Ouverte » actif, « Privée » toujours atteignable', () => {
    wrap({ visibility: 'PUBLIC', participants: full });
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toBeEnabled();
  });

  it('ne rend rien pour une partie déjà commencée (fermer serait sans effet)', () => {
    const started = new Date(now - 3600e3).toISOString();
    const { container } = wrap({ visibility: 'PUBLIC', startTime: started });
    expect(container).toBeEmptyDOMElement();
  });

  /**
   * ⚠️ Le côté de jeu n'est PAS un réglage de la partie, c'est un réglage du JOUEUR : il se
   * demande quels que soient le sport, l'heure et la visibilité. Défaut vécu en fusionnant les
   * deux jumeaux — la carte d'agenda ne rend rien hors fenêtre, et l'écran de succès, qui monte
   * le même composant, a cessé de poser la question du tout.
   */
  it('le choix du côté survit même quand il n’y a aucun réglage de partie à montrer', () => {
    const started = new Date(now - 3600e3).toISOString();
    render(<ThemeProvider><OpenMatchSettings reservation={resa({ startTime: started })} token="abc"
      onChanged={() => {}} now={now} sidePicker={<p>De quel côté jouez-vous ?</p>} /></ThemeProvider>);
    expect(screen.getByText('De quel côté jouez-vous ?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Partie ouverte aux membres' })).toBeNull();
  });

  // ── Ouvrir, fermer ────────────────────────────────────────────────────────────────────────
  /**
   * ⚠️ Le geste demandé par Emil le 2026-08-16. « Ouverte » dépliait un formulaire — la paire
   * DISPARAISSAIT et rien n'était enregistré avant un tap sur « Publier », alors que « Privée »,
   * lui, publiait déjà tout de suite.
   */
  it('taper « Ouverte » publie tout de suite, et la paire reste à l’écran', async () => {
    const onChanged = jest.fn();
    wrap({}, onChanged);
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PUBLIC', 'abc', { competitive: true, matchGender: null, targetLevelMin: null, targetLevelMax: null }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toBeInTheDocument();
    // Et plus aucune étape de validation.
    expect(screen.queryByRole('button', { name: /^Publier$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Annuler$/ })).toBeNull();
  });

  it('« Ouverte » reprend la fourchette MÉMORISÉE (plus de formulaire pour la demander)', async () => {
    localStorage.setItem('palova:open-match-level', JSON.stringify({ enabled: true, min: 4, max: 6 }));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PUBLIC', 'abc', { competitive: true, matchGender: null, targetLevelMin: 4, targetLevelMax: 6 }));
  });

  it('préférence « ouverte à tous les niveaux » mémorisée → publie sans fourchette', async () => {
    localStorage.setItem('palova:open-match-level', JSON.stringify({ enabled: false, min: 3, max: 5 }));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PUBLIC', 'abc', { competitive: true, matchGender: null, targetLevelMin: null, targetLevelMax: null }));
    expect(mocked.getMyRating).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ L'écart le plus coûteux des deux jumeaux, et le seul totalement muet : la modale
   * préremplissait la fourchette sur le niveau du joueur ±1, la carte d'agenda n'en posait
   * AUCUNE. Le même geste, par le même joueur, publiait donc deux parties différentes selon
   * l'écran d'où il partait. Testé DES DEUX CÔTÉS, sinon la divergence peut revenir par un seul.
   */
  SURFACES.forEach(([label, mount]) => {
    it(`sans préférence, la fourchette vient du niveau du joueur ±1 (${label})`, async () => {
      mocked.getMyRating.mockResolvedValue({ level: 5 } as never);
      mount();
      fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
      await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
        'r1', 'PUBLIC', 'abc', expect.objectContaining({ targetLevelMin: 4, targetLevelMax: 6 })));
    });
  });

  // Niveau inconnu (joueur qui n'a pas encore joué) : pas de fourchette inventée — une partie
  // « 3 à 5 » que personne n'a choisie écarterait des joueurs sans que rien ne l'explique.
  it('sans préférence ET sans niveau connu → aucune fourchette', async () => {
    // ⚠️ `clearAllMocks` efface les APPELS, pas les implémentations : sans ce rappel explicite,
    // ce test hérite du `{ level: 5 }` posé par celui d'au-dessus.
    mocked.getMyRating.mockResolvedValue(null as never);
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PUBLIC', 'abc', expect.objectContaining({ targetLevelMin: null, targetLevelMax: null })));
  });

  it('taper « Privée » sur une partie ouverte → PRIVATE', async () => {
    const onChanged = jest.fn();
    wrap({ visibility: 'PUBLIC' }, onChanged);
    fireEvent.click(screen.getByRole('button', { name: 'Réservation privée' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PRIVATE', 'abc'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  // Un segmenté n'est pas un interrupteur : taper la carte déjà active ne doit RIEN faire,
  // sinon l'écran rejoue un PATCH et clignote pour reposer l'état qu'il affiche déjà.
  it('taper la carte déjà active n’appelle pas l’API et ne masque rien', async () => {
    wrap({ visibility: 'PUBLIC' });
    const ouverte = screen.getByRole('button', { name: 'Partie ouverte aux membres' });
    expect(ouverte).not.toHaveAttribute('aria-expanded');
    fireEvent.click(ouverte);
    await act(async () => { await Promise.resolve(); });
    expect(mocked.setReservationVisibility).not.toHaveBeenCalled();
    expect(genderGroup()).toBeInTheDocument();
  });

  it('publication refusée → la paire revient sur « Privée » et rien ne se déplie', async () => {
    mocked.setReservationVisibility.mockRejectedValueOnce(new Error('RESERVATION_IN_PAST'));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    expect(await screen.findByText(/Trop tard pour ouvrir/)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Limiter le niveau' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Réservation privée' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('erreur mappée affichée en français', async () => {
    mocked.setReservationVisibility.mockRejectedValueOnce(new Error('UNAUTHORIZED'));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    expect(await screen.findByText(/Seul l'organisateur/)).toBeInTheDocument();
  });

  // ── Réglages fins d'une partie ouverte ────────────────────────────────────────────────────
  it('les réglages sont préremplis avec l’état serveur, sans bouton de validation', () => {
    wrap({ visibility: 'PUBLIC', competitive: false, gender: 'MIXED', targetLevelMin: 4, targetLevelMax: 6 });
    expect(screen.getByRole('switch', { name: 'Limiter le niveau' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('slider', { name: 'Niveau minimum' })).toHaveValue('4');
    expect(screen.getByRole('button', { name: 'Mixte' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /^Enregistrer$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Publier$/ })).toBeNull();
  });

  it('résa déjà ouverte : le curseur reprend l’état réel de la résa, pas la préférence mémorisée', () => {
    localStorage.setItem('palova:open-match-level', JSON.stringify({ enabled: true, min: 1, max: 2 }));
    wrap({ visibility: 'PUBLIC', targetLevelMin: 4, targetLevelMax: 7 });
    expect(screen.getByRole('slider', { name: 'Niveau minimum' })).toHaveValue('4');
    expect(screen.getByRole('slider', { name: 'Niveau maximum' })).toHaveValue('7');
  });

  it('résa ouverte sans fourchette → « Limiter le niveau » OFF, et on le DIT', () => {
    wrap({ visibility: 'PUBLIC', targetLevelMin: null, targetLevelMax: null });
    expect(screen.getByRole('switch', { name: 'Limiter le niveau' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Ouverte à tous les niveaux/)).toBeInTheDocument();
  });

  it('ouvrir une partie privée fait apparaître les réglages tout de suite', async () => {
    wrap();
    expect(screen.queryByText('Genre de la partie')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    expect(await screen.findByText('Genre de la partie')).toBeInTheDocument();
    expect(levelGroup()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'true');
  });

  /**
   * ⚠️ Le piège de l'ouverture automatique : la prop `visibility` ne devient `PUBLIC` qu'au retour
   * du rafraîchissement du parent. Or les réglages s'affichent AVANT ce retour — c'est précisément
   * là que le joueur règle son niveau. Gaté sur la prop, son geste partait à la poubelle en
   * silence. D'où `publicNow`, optimiste. Ici la prop reste `PRIVATE` de bout en bout.
   */
  it('régler le niveau juste après l’ouverture est bien enregistré, avant tout rafraîchissement', async () => {
    jest.useFakeTimers();
    localStorage.setItem('palova:open-match-level', JSON.stringify({ enabled: true, min: 3, max: 6 }));
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    // ⚠️ Plusieurs tours de boucle : « ouvrir » attend la fourchette d'ouverture (préférence
    // mémorisée ici, mais la fonction reste async) PUIS la publication.
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    fireEvent.change(screen.getByRole('slider', { name: 'Niveau maximum' }), { target: { value: '7' } });
    act(() => { jest.advanceTimersByTime(400); });
    expect(mocked.setReservationVisibility).toHaveBeenLastCalledWith('r1', 'PUBLIC', 'abc',
      expect.objectContaining({ targetLevelMin: 3, targetLevelMax: 7 }));
  });

  /**
   * ⚠️ L'interrupteur enregistre TOUT DE SUITE, sans debounce — et c'est un des écarts qui
   * vivaient entre les deux jumeaux : la modale le débounçait comme les bornes, ce qui perdait le
   * geste en silence (la resynchronisation repose `limit` depuis l'état serveur, donc décocher
   * dans les 400 ms faisait passer la valeur faux → vrai → faux : la valeur débouncée ne changeait
   * jamais, l'effet ne partait pas, et l'écran montrait décoché quand la base gardait la
   * fourchette). Testé DES DEUX CÔTÉS.
   */
  SURFACES.forEach(([label, mount]) => {
    it(`décocher « Limiter le niveau » enregistre tout de suite (${label})`, async () => {
      mount({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
      fireEvent.click(screen.getByRole('switch', { name: 'Limiter le niveau' }));
      await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PUBLIC', 'abc',
        expect.objectContaining({ targetLevelMin: null, targetLevelMax: null })));
      expect(JSON.parse(localStorage.getItem('palova:open-match-level')!))
        .toEqual({ enabled: false, min: 3, max: 6 });
    });
  });

  it('glisser le curseur republie, débouncé, et mémorise la préférence', () => {
    jest.useFakeTimers();
    wrap({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
    fireEvent.change(screen.getByRole('slider', { name: 'Niveau maximum' }), { target: { value: '7' } });
    expect(mocked.setReservationVisibility).not.toHaveBeenCalled(); // pas pendant le glissement
    act(() => { jest.advanceTimersByTime(400); });
    expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PUBLIC', 'abc',
      expect.objectContaining({ targetLevelMin: 3, targetLevelMax: 7 }));
    expect(JSON.parse(localStorage.getItem('palova:open-match-level')!))
      .toEqual({ enabled: true, min: 3, max: 7 });
  });

  /**
   * ⚠️ `competitive` manquait au payload débouncé de la modale : glisser le curseur y republiait
   * la partie SANS dire si elle est classée. Le champ est optionnel côté serveur, donc rien ne
   * rougissait — c'est exactement le genre d'écart que deux jumeaux fabriquent.
   */
  it('la republication des bornes porte le type de partie', () => {
    jest.useFakeTimers();
    wrapBooking({ visibility: 'PUBLIC', competitive: false, targetLevelMin: 3, targetLevelMax: 6 });
    fireEvent.change(screen.getByRole('slider', { name: 'Niveau maximum' }), { target: { value: '7' } });
    act(() => { jest.advanceTimersByTime(400); });
    expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PUBLIC', 'abc',
      expect.objectContaining({ competitive: false }));
  });

  /**
   * ⚠️ Le piège de l'enregistrement automatique : le préremplissage repose `limit`/`lmin`/`lmax`
   * depuis l'état serveur, ce qui fait bouger les valeurs débouncées. Sans `rangeTouchedRef`,
   * AFFICHER les réglages déclencherait à lui seul un PATCH que personne n'a demandé — sur CHAQUE
   * carte de partie ouverte de l'agenda, au simple chargement de la page.
   */
  it('afficher les réglages ne republie RIEN tout seul', () => {
    jest.useFakeTimers();
    wrap({ visibility: 'PUBLIC', targetLevelMin: 4, targetLevelMax: 6 });
    act(() => { jest.advanceTimersByTime(1000); });
    expect(mocked.setReservationVisibility).not.toHaveBeenCalled();
  });

  // ── Genre ─────────────────────────────────────────────────────────────────────────────────
  it('choisir un genre republie aussitôt, et les réglages ne disparaissent pas', async () => {
    wrap({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
    fireEvent.click(screen.getByRole('button', { name: 'Féminine' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PUBLIC', 'abc',
      expect.objectContaining({ matchGender: 'WOMEN' })));
    expect(screen.getByRole('button', { name: 'Mixte' })).toBeInTheDocument();
  });

  it('repasser à « Ouverte à tous » republie matchGender null', async () => {
    wrap({ visibility: 'PUBLIC', gender: 'MIXED', targetLevelMin: 3, targetLevelMax: 5 });
    fireEvent.click(screen.getByRole('button', { name: 'Ouverte à tous' }));
    await waitFor(() => expect(mocked.setReservationVisibility.mock.calls.at(-1)![3])
      .toEqual(expect.objectContaining({ matchGender: null })));
  });

  // Le genre dit QUI PEUT REJOINDRE : sur une réservation privée il ne règle rien (le backend
  // force `matchGender: null` hors PUBLIC) et il affichait « Ouverte à tous » sélectionné juste
  // au-dessus de « Réservation privée ».
  it('partie encore privée : aucun sélecteur de genre', () => {
    wrap();
    expect(screen.queryByText('Genre de la partie')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ouverte à tous' })).not.toBeInTheDocument();
  });

  it('organisateur homme → « Féminine » grisée (le serveur refuserait)', async () => {
    mocked.getMyProfile.mockResolvedValue({ id: 'u-org', sex: 'MALE' } as never);
    wrap({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Féminine' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Mixte' })).not.toBeDisabled();
  });

  /**
   * ⚠️ Ce composant est monté une fois par CARTE D'AGENDA : un fetch inconditionnel ferait une
   * requête de profil par réservation affichée. Une réservation privée ne demande rien, et c'est
   * de loin le cas le plus courant dans Mon agenda.
   */
  it('ne demande pas le profil sur une réservation privée', async () => {
    wrap();
    await act(async () => { await Promise.resolve(); });
    expect(mocked.getMyProfile).not.toHaveBeenCalled();
  });

  it('demande le profil dès qu’une partie ouverte affiche ses réglages', async () => {
    wrap({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
    await waitFor(() => expect(mocked.getMyProfile).toHaveBeenCalled());
  });

  // Même chose pour le NIVEAU : il n'est lu qu'au moment d'ouvrir, jamais au montage.
  it('ne demande pas le niveau du joueur au simple affichage', async () => {
    wrap();
    await act(async () => { await Promise.resolve(); });
    expect(mocked.getMyRating).not.toHaveBeenCalled();
  });

  // ── Type de partie (Classée / Amicale) ────────────────────────────────────────────────────
  it('Classée/Amicale visible et cliquable sur une réservation privée', async () => {
    wrap();
    fireEvent.click(screen.getByRole('button', { name: /Amicale/ }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PRIVATE', 'abc', { competitive: false }));
    expect(mocked.setReservationVisibility).not.toHaveBeenCalledWith('r1', 'PUBLIC', 'abc', expect.anything());
  });

  it('cliquer Classée/Amicale sur une partie déjà ouverte republie en PUBLIC, et la garde ouverte', async () => {
    const onChanged = jest.fn();
    wrap({ visibility: 'PUBLIC' }, onChanged);
    fireEvent.click(screen.getByRole('button', { name: /Amicale/ }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
      'r1', 'PUBLIC', 'abc', { competitive: false }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('basculer Amicale puis ouvrir conserve competitive=false', async () => {
    wrap();
    fireEvent.click(screen.getByRole('button', { name: /Amicale/ }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PRIVATE', 'abc', { competitive: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('r1', 'PUBLIC', 'abc',
      expect.objectContaining({ competitive: false })));
  });

  /**
   * ⚠️ Deux défauts jumeaux, tous deux sur le MÊME geste refusé.
   * 1. Le choix est appliqué de façon optimiste : sans retour à l'état serveur, la carte reste sur
   *    « Amicale » quand la base a gardé « Classée ».
   * 2. `MATCH_ALREADY_RECORDED` — que `reservation.service.ts` lève quand un score est déjà saisi —
   *    ne figurait dans AUCUN des deux dictionnaires d'erreurs recopiés (un par surface) : le
   *    joueur lisait le code brut. D'où le dictionnaire unique `VISIBILITY_ERR` de MatchSegments.
   */
  it('refus du serveur : la carte revient à « Classée » et l’erreur est en français', async () => {
    mocked.setReservationVisibility.mockRejectedValueOnce(new Error('MATCH_ALREADY_RECORDED'));
    wrap({ visibility: 'PUBLIC', competitive: true, targetLevelMin: 3, targetLevelMax: 5 });
    fireEvent.click(screen.getByRole('button', { name: /Amicale/ }));
    expect(await screen.findByText(/résultat est déjà saisi/i)).toBeInTheDocument();
    expect(screen.queryByText('MATCH_ALREADY_RECORDED')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: /Classée/ })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('button', { name: /Amicale/ })).toHaveAttribute('aria-pressed', 'false');
  });

  /**
   * ⚠️ La carte active de « Type de partie » est un LAVIS À LISERÉ, et sa teinte est celle de la
   * MOITIÉ 2 du mini-terrain rendu 40 px plus bas (décision d'Emil, 18/08) — plus l'aplat plein
   * de l'orange pastel, qui criait et parlait un troisième langage à côté du terrain.
   * Ce qui porte l'état actif est le LISERÉ, pas le fond : le lavis rend ~1,04:1 contre la carte
   * (comme celui du terrain), le liseré coral 2,58:1. Repasser au pastel éteindrait le trait
   * (1,59:1) sans que rien ne le signale.
   */
  it('« Type de partie » reprend le coral de la moitié 2, en lavis à liseré et encre lisible', () => {
    expect(TYPE_TINT).toBe(SIDE_COLOR[2]);
    wrap({ visibility: 'PUBLIC', competitive: false, targetLevelMin: 3, targetLevelMax: 5 });
    const amicale = screen.getByRole('button', { name: /Amicale/ });
    expect(amicale).toHaveStyle({ border: `1.5px solid ${TYPE_TINT}`, background: `${TYPE_TINT}26` });
    expect(amicale).not.toHaveStyle({ background: TYPE_TINT });
    expect(contrastRatio(TYPE_TINT, '#ffffff')).toBeGreaterThanOrEqual(2);
    expect(contrastRatio(tintInk('daylight', TYPE_TINT), washOver(TYPE_TINT, 0x26 / 255, '#ffffff'))).toBeGreaterThanOrEqual(4.5);
    // La paire « Qui peut rejoindre », elle, garde l'accent du club : la teinte ne fuit pas.
    // ⚠️ Étendre le coral aux deux paires a été essayé le 22/08 et refusé le jour même.
    expect(screen.getByRole('button', { name: 'Partie ouverte aux membres' }))
      .not.toHaveStyle({ border: `1.5px solid ${TYPE_TINT}` });
  });

  // ── Club à niveau désactivé ───────────────────────────────────────────────────────────────
  describe('club à niveau désactivé', () => {
    beforeEach(() => { clubVal.club = { levelSystemEnabled: false }; });

    it('ni « Limiter le niveau » ni segment Classée/Amicale — mais le genre reste', () => {
      wrap({ visibility: 'PUBLIC' });
      expect(screen.queryByRole('switch', { name: 'Limiter le niveau' })).not.toBeInTheDocument();
      expect(screen.queryByText('Limiter le niveau des joueurs')).not.toBeInTheDocument();
      expect(screen.queryByText('Classée')).not.toBeInTheDocument();
      expect(screen.queryByText('Amicale')).not.toBeInTheDocument();
      // Le genre, lui, reste : c'est un axe indépendant du classement.
      expect(genderGroup()).toBeInTheDocument();
    });

    it('le mini-contrôle Classée/Amicale n’apparaît pas non plus sur une réservation privée', () => {
      wrap();
      expect(screen.queryByText('Classée')).not.toBeInTheDocument();
      expect(screen.queryByText('Amicale')).not.toBeInTheDocument();
    });

    /**
     * Chemin risqué : la resynchronisation repose la fourchette depuis l'état SERVEUR, et une
     * partie ouverte AVANT que le club coupe le niveau porte encore la sienne en base. C'est le
     * changement de GENRE qui republie — et il republierait la fourchette périmée s'il ne passait
     * pas par `rangePayload()`. Défaut réellement introduit puis corrigé en écrivant ce test.
     */
    it('changer le genre ne republie pas la fourchette périmée', async () => {
      wrap({ visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 6 });
      expect(screen.queryByRole('switch', { name: 'Limiter le niveau' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
      await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
        'r1', 'PUBLIC', 'abc', expect.objectContaining({ targetLevelMin: null, targetLevelMax: null })));
    });

    it('« Ouverte » non plus, sur un club sans classement', async () => {
      localStorage.setItem('palova:open-match-level', JSON.stringify({ enabled: true, min: 4, max: 6 }));
      wrap();
      fireEvent.click(screen.getByRole('button', { name: 'Partie ouverte aux membres' }));
      await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith(
        'r1', 'PUBLIC', 'abc', expect.objectContaining({ targetLevelMin: null, targetLevelMax: null })));
    });
  });
});
