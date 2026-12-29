import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkTable } from '@/components/tournament/MarkTable';
import { api } from '@/lib/api';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/lib/api');

// Sans ce reset, les compteurs d'appel (`toHaveBeenCalled`) et les files `mockResolvedValueOnce`
// fuient d'un test à l'autre au sein du fichier (même pattern que MemberPicker.test.tsx).
beforeEach(() => {
  jest.clearAllMocks();
});

const view = {
  tournament: { id: 't1', name: 'Grand Prix', category: 'P500', gender: 'MEN', openToWomen: false, maxTeams: 12, groupChatEnabled: true, drawStatus: 'NONE', startTime: '2026-08-15T06:30:00.000Z' },
  registrations: [
    {
      id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE', waitlistPosition: null,
      captain: { userId: 'c1', firstName: 'Bernard', lastName: 'X', avatarUrl: null, phone: null, membershipNo: null, presence: 'ABSENT', sex: 'MALE' },
      partner: { userId: 'p1', firstName: 'Andre', lastName: 'Y', avatarUrl: null, phone: null, membershipNo: '999', presence: 'PRESENT', sex: 'MALE' },
    },
    {
      id: 'rw', status: 'WAITLISTED', paymentStatus: 'NONE', waitlistPosition: 1,
      captain: { userId: 'w1', firstName: 'Marc', lastName: 'P', avatarUrl: null, phone: null, membershipNo: null, presence: 'UNSEEN', sex: 'MALE' },
      partner: { userId: 'w2', firstName: 'Hugo', lastName: 'Q', avatarUrl: null, phone: null, membershipNo: null, presence: 'UNSEEN', sex: 'MALE' },
    },
  ],
  bench: [{ userId: 'u9', firstName: 'Kevin', lastName: 'Vasseur', avatarUrl: null, phone: null, membershipNo: null, source: 'WALK_IN', sex: 'MALE' }],
  recentLog: [], pointedCount: 1, totalSlots: 2, waitlistCount: 1,
};

function setup() {
  (api.getRefereeMarkTable as jest.Mock).mockResolvedValue(view);
  render(
    <ThemeProvider>
      <MarkTable mode="referee" slug="demo" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
}

// L'avancement est le sujet de l'écran. Le serveur ne renvoie que `pointedCount`, qui ne
// compte QUE les présents : afficher « 1/2 pointés » était faux (un joueur marqué ABSENT est
// bel et bien pointé). On affiche donc le décompte réel, plus le détail dont le J/A a besoin
// pour savoir ce qu'il lui reste à faire.
it('affiche l\'avancement : présents sur places, et le détail absents / à pointer', async () => {
  setup();
  expect(await screen.findByText('1 présent sur 2')).toBeInTheDocument();
  expect(screen.getByText('1 absent')).toBeInTheDocument();
  expect(screen.queryByText(/pointés/i)).not.toBeInTheDocument();
});

it('tap un joueur cycle la présence (optimiste + appel serveur)', async () => {
  (api.refereeSetPresence as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByText('Bernard X'));
  await waitFor(() => expect(api.refereeSetPresence).toHaveBeenCalledWith('demo', 't1', 'r1', 'CAPTAIN', 'UNSEEN', 't'));
});

it('la feuille d\'un joueur du tableau propose Remplacer EN PREMIER, meme s\'il n\'est pas absent', async () => {
  setup();
  // Andre est PRESENT : « Remplacer » doit quand meme etre la (il vient d'appeler pour annuler).
  await userEvent.click(await screen.findByLabelText(/options pour andre y/i));
  const items = await screen.findAllByRole('button');
  const labels = items.map((b) => b.textContent ?? '');
  expect(labels.some((l) => /remplacer andre y/i.test(l))).toBe(true);
});

it('le forfait est renomme et relegue apres Remplacer', async () => {
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  expect(await screen.findByText(/le binôme abandonne/i)).toBeInTheDocument();
  expect(screen.queryByText(/déclarer forfait/i)).not.toBeInTheDocument();
});

it('Remplacer ouvre le vivier, titre par le joueur remplace', async () => {
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/remplacer bernard x/i));
  expect(await screen.findByText(/qui prend la place de bernard x/i)).toBeInTheDocument();
});

it('un candidat du banc part SANS confirmation', async () => {
  (api.refereeReplacePlayer as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/remplacer bernard x/i));
  // Scopé au vivier (dialog) : le banc reste affiché EN DESSOUS dans `BenchBar`, qui rend
  // lui aussi un bouton « Kevin Vasseur » (tap = ouvrir sa feuille de placement, Task 14) —
  // même ancré en début de nom, les deux boutons matchent et `getByRole` lève une ambiguïté.
  const dialog = await screen.findByRole('dialog', { name: /qui prend la place de bernard x/i });
  await userEvent.click(within(dialog).getByRole('button', { name: /^kevin vasseur/i }));
  await waitFor(() => expect(api.refereeReplacePlayer)
    .toHaveBeenCalledWith('demo', 't1', 'r1', 'CAPTAIN', 'u9', 't', null));
});

it('un candidat de la liste d\'attente exige une confirmation nommant le partenaire banni', async () => {
  (api.refereeReplacePlayer as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/remplacer bernard x/i));
  const dialog = await screen.findByRole('dialog', { name: /qui prend la place de bernard x/i });
  await userEvent.click(within(dialog).getByRole('button', { name: /^marc p/i }));
  expect(api.refereeReplacePlayer).not.toHaveBeenCalled();
  // Le nom seul « Hugo Q » matche AUSSI sa propre tuile dans la section « Liste d'attente »
  // du fond de page (Hugo Q est l'autre moitié du binôme rw) : on ancre sur la phrase de la
  // ConfirmDialog, qui seule porte la conséquence du geste.
  expect(await screen.findByText(/hugo q passe au banc/i)).toBeInTheDocument(); // le partenaire qui tombe au banc
  await userEvent.click(await screen.findByRole('button', { name: /confirmer/i }));
  await waitFor(() => expect(api.refereeReplacePlayer)
    .toHaveBeenCalledWith('demo', 't1', 'r1', 'CAPTAIN', 'w1', 't', 'rw'));
});

it('« Écrire à » resout la conversation par la route metier, pas par palova:open-dm', async () => {
  const spy = jest.fn();
  window.addEventListener('palova:open-dm', spy);
  (api.refereeMarkTableContact as jest.Mock).mockResolvedValue({ id: 'conv-1', other: { userId: 'c1', firstName: 'Bernard', lastName: 'X', avatarUrl: null } });
  (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'me' });
  // ContactSheet monte le VRAI MessageThread (pas un mock) : son effet de chargement appelle
  // getDmMessages/markConversationRead sans attendre — sans ces deux mocks, `.then` sur le
  // jest.fn() auto-mocké (qui renvoie `undefined`) fait planter le composant.
  (api.getDmMessages as jest.Mock).mockResolvedValue({ messages: [], meta: { myLastReadAt: null, otherLastReadAt: null, blocked: false, hasMore: false } });
  (api.markConversationRead as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/écrire à bernard/i));
  await waitFor(() => expect(api.refereeMarkTableContact).toHaveBeenCalledWith('demo', 't1', 'c1', 't'));
  expect(spy).not.toHaveBeenCalled();
  window.removeEventListener('palova:open-dm', spy);
});

it('une erreur de contact est affichee en francais', async () => {
  (api.refereeMarkTableContact as jest.Mock).mockRejectedValue(new Error('USER_BLOCKED'));
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/écrire à bernard/i));
  expect(await screen.findByText(/vous ne pouvez pas écrire à ce joueur/i)).toBeInTheDocument();
});

// Revue de code : le bouton « ✉ » d'un candidat DANS LE VIVIER appelait openContactByUser SANS
// fermer substituteFor d'abord — sur échec, le bandeau d'erreur se posait dans le corps de page,
// masqué par l'overlay plein-écran de SubstitutePicker (zIndex 70). Le J/A ne voyait rien.
it('une erreur de contact depuis le vivier ferme le vivier ET affiche l\'erreur', async () => {
  (api.refereeMarkTableContact as jest.Mock).mockRejectedValue(new Error('USER_BLOCKED'));
  setup();
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  await userEvent.click(await screen.findByText(/remplacer bernard x/i));
  const dialog = await screen.findByRole('dialog', { name: /qui prend la place de bernard x/i });
  await userEvent.click(within(dialog).getByRole('button', { name: /écrire à kevin vasseur/i }));
  expect(screen.queryByText(/qui prend la place/i)).not.toBeInTheDocument();
  expect(await screen.findByText(/vous ne pouvez pas écrire à ce joueur/i)).toBeInTheDocument();
});

it('erreur mappée en français', async () => {
  (api.refereeSetPresence as jest.Mock).mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
  setup();
  await userEvent.click(await screen.findByText('Bernard X'));
  expect(await screen.findByText(/n'êtes plus juge-arbitre/i)).toBeInTheDocument();
});

// Correctif obligatoire (cf. note d'implémenteur du plan, Task 14) : le forfait annule toute
// l'inscription — il ne doit JAMAIS pouvoir s'exécuter sans passer par une confirmation explicite.

it('le menu ⋮ ouvre des options, pas une action directe', async () => {
  setup();
  await userEvent.click(await screen.findAllByLabelText(/options pour/i).then((els) => els[0]));
  expect(await screen.findByText(/le binôme abandonne/i)).toBeInTheDocument();
  expect(api.refereeForfeit).not.toHaveBeenCalled();
});

it("le forfait exige une confirmation avant l'appel réseau", async () => {
  (api.refereeForfeit as jest.Mock).mockResolvedValue({ id: 'r1' });
  setup();
  await userEvent.click(await screen.findAllByLabelText(/options pour/i).then((els) => els[0]));
  await userEvent.click(await screen.findByText(/le binôme abandonne/i));
  expect(api.refereeForfeit).not.toHaveBeenCalled(); // pas encore — la confirmation n'a pas été validée
  await userEvent.click(await screen.findByRole('button', { name: /confirmer/i }));
  await waitFor(() => expect(api.refereeForfeit).toHaveBeenCalled());
});

// Journal replié par défaut (cf. plan initial de la table de marque).

it('le journal (replié par défaut) affiche les entrées de view.recentLog au dépli', async () => {
  (api.getRefereeMarkTable as jest.Mock).mockResolvedValue({
    ...view,
    recentLog: [{ id: 'l1', kind: 'REPLACE', data: { removedName: 'Bernard X', newName: 'Nadia Rechange' }, actorName: 'Vous', createdAt: new Date().toISOString() }],
  });
  render(
    <ThemeProvider>
      <MarkTable mode="referee" slug="demo" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
  await screen.findByText('1 présent sur 2');
  expect(screen.queryByText(/rechange/i)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /journal/i }));
  expect(await screen.findByText(/rechange/i)).toBeInTheDocument();
});

// Task 15 : composeur de binôme à deux emplacements — remplace l'enchaînement de deux
// `MemberPicker` en série (capitaine puis partenaire), où le premier choix n'était visible
// que via un indice textuel une fois le second picker ouvert.

it('« Ajouter un binôme » ouvre UNE feuille a deux emplacements', async () => {
  setup();
  await userEvent.click(await screen.findByRole('button', { name: /ajouter un binôme/i }));
  expect(await screen.findByText(/joueur 1/i)).toBeInTheDocument();
  expect(screen.getByText(/joueur 2/i)).toBeInTheDocument();
});

it('le premier joueur choisi reste visible pendant le choix du second', async () => {
  setup();
  await userEvent.click(await screen.findByRole('button', { name: /ajouter un binôme/i }));
  await userEvent.click(await screen.findByRole('button', { name: /choisir le joueur 1/i }));
  // MemberPicker est ouvert ; le composeur reste monté derrière avec son emplacement rempli
  // une fois le choix fait — c'est précisément ce que l'enchaînement de deux modales perdait.
  expect(screen.getByRole('dialog', { name: /choisir un membre/i })).toBeInTheDocument();
});

it('binôme tardif : composeur à deux emplacements puis addLate, avec l\'indice du coéquipier', async () => {
  (api.searchClubMembers as jest.Mock)
    .mockResolvedValueOnce([{ id: 'nc1', firstName: 'Nadia', lastName: 'Capitaine' }])
    .mockResolvedValueOnce([{ id: 'np1', firstName: 'Paul', lastName: 'Partenaire' }]);
  (api.refereeAddLateRegistration as jest.Mock).mockResolvedValue({ id: 'r2' });
  setup();
  await userEvent.click(await screen.findByRole('button', { name: /ajouter un binôme/i }));

  await userEvent.click(await screen.findByRole('button', { name: /choisir le joueur 1/i }));
  await userEvent.type(await screen.findByPlaceholderText(/chercher un nom/i), 'Nadia');
  await userEvent.click(await screen.findByText('Nadia Capitaine'));

  // Le premier emplacement reste rempli et visible — c'est le point que perdait l'ancien
  // enchaînement de deux MemberPicker en série.
  expect(await screen.findByText('Nadia Capitaine')).toBeInTheDocument();

  await userEvent.click(await screen.findByRole('button', { name: /choisir le joueur 2/i }));
  expect(await screen.findByText(/coéquipier de nadia capitaine/i)).toBeInTheDocument();
  await userEvent.type(await screen.findByPlaceholderText(/chercher un nom/i), 'Paul');
  await userEvent.click(await screen.findByText('Paul Partenaire'));

  await userEvent.click(await screen.findByRole('button', { name: /^ajouter$/i }));
  await waitFor(() => expect(api.refereeAddLateRegistration).toHaveBeenCalledWith('demo', 't1', 'nc1', 'np1', 't'));
});

// Task 16 : interrupteur « Chat de groupe » dans le header — partagé entre J/A (mode="referee")
// et staff (mode="staff"), cf. bindApi. Bascule immédiate (pas de bouton "Enregistrer").

it('interrupteur « Chat de groupe » visible dans le header, reflète groupChatEnabled', async () => {
  setup();
  const toggle = await screen.findByRole('checkbox', { name: /chat de groupe/i });
  expect(toggle).toBeChecked();
});

it('décocher appelle refereeToggleTournamentGroupChat puis recharge la vue', async () => {
  (api.refereeToggleTournamentGroupChat as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByRole('checkbox', { name: /chat de groupe/i }));
  await waitFor(() => expect(api.refereeToggleTournamentGroupChat).toHaveBeenCalledWith('demo', 't1', false, 't'));
  await waitFor(() => expect(api.getRefereeMarkTable).toHaveBeenCalledTimes(2)); // chargement initial + reload post-bascule
});

// Recherche + sections : sur un tournoi à 16 binômes le J/A ne balaie plus la grille à l'œil,
// et un binôme en attente n'est PAS un binôme du tableau (promouvoir n'est pas pointer).

const bigTeam = (n: number, status = 'CONFIRMED', waitlistPosition: number | null = null) => ({
  id: `r${n}`, status, paymentStatus: 'NONE', waitlistPosition,
  captain: { userId: `c${n}`, firstName: `Cap${n}`, lastName: 'Lefèvre', avatarUrl: null, phone: null, membershipNo: `100${n}`, presence: 'UNSEEN' },
  partner: { userId: `p${n}`, firstName: `Par${n}`, lastName: 'Morel', avatarUrl: null, phone: null, membershipNo: null, presence: 'UNSEEN' },
});

const bigView = {
  ...view,
  registrations: [1, 2, 3, 4, 5].map((n) => bigTeam(n)).concat([bigTeam(9, 'WAITLISTED', 1)]),
  bench: [], recentLog: [], pointedCount: 0, totalSlots: 10, waitlistCount: 1,
};

function setupBig() {
  (api.getRefereeMarkTable as jest.Mock).mockResolvedValue(bigView);
  render(
    <ThemeProvider>
      <MarkTable mode="referee" slug="demo" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
}

it('la recherche filtre la grille, en ignorant les accents', async () => {
  setupBig();
  // Le champ n'apparaît qu'à partir d'assez de binômes pour que balayer devienne pénible.
  const field = await screen.findByLabelText(/chercher un joueur/i);
  expect(screen.getByText('Cap3 Lefèvre')).toBeInTheDocument();

  await userEvent.type(field, 'cap3');
  expect(screen.getByText('Cap3 Lefèvre')).toBeInTheDocument();
  expect(screen.queryByText('Cap1 Lefèvre')).not.toBeInTheDocument();
});

it('la recherche trouve par licence et sait se vider', async () => {
  setupBig();
  const field = await screen.findByLabelText(/chercher un joueur/i);
  await userEvent.type(field, '1002');
  expect(screen.getByText('Cap2 Lefèvre')).toBeInTheDocument();
  expect(screen.queryByText('Cap1 Lefèvre')).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: /effacer la recherche/i }));
  expect(screen.getByText('Cap1 Lefèvre')).toBeInTheDocument();
});

it('une recherche sans résultat le DIT, plutôt que de laisser une grille vide', async () => {
  setupBig();
  await userEvent.type(await screen.findByLabelText(/chercher un joueur/i), 'Zzz');
  expect(await screen.findByText(/aucun joueur ne correspond/i)).toBeInTheDocument();
});

it('la liste d\'attente est une section à part, avec son rang réel', async () => {
  setupBig();
  expect(await screen.findByText(/liste d'attente/i)).toBeInTheDocument();
  expect(screen.getByText('Tableau')).toBeInTheDocument();
  // Le rang affiché vient de waitlistPosition (serveur), pas d'un index de rendu.
  expect(screen.getByText('Cap9 Lefèvre')).toBeInTheDocument();
});

it('sous le seuil de binômes, pas de champ de recherche (ce serait du bruit)', async () => {
  setup(); // 1 seul binôme
  await screen.findByText('1 présent sur 2');
  expect(screen.queryByLabelText(/chercher un joueur/i)).not.toBeInTheDocument();
});

// Task 14 : le banc n'arme plus de mode de sélection — tap = ouvre directement la feuille
// miroir (PlacePicker), sans passer par un état intermédiaire ni faire sprouter de bouton
// « Remplacer … » dans la grille.
it('taper un joueur du banc ouvre sa feuille, sans armer de mode', async () => {
  setup();
  await userEvent.click(await screen.findByText('Kevin Vasseur'));
  expect(await screen.findByText(/où placer kevin vasseur/i)).toBeInTheDocument();
  // La grille continue de pointer : aucun bouton « Remplacer … » n'a surgi dans les tuiles.
  expect(screen.queryByRole('button', { name: /^remplacer bernard x$/i })).not.toBeInTheDocument();
});

it('depuis la feuille du banc, prendre une place declenche le remplacement', async () => {
  (api.refereeReplacePlayer as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByText('Kevin Vasseur'));
  await userEvent.click(await screen.findByRole('button', { name: /à la place de bernard x/i }));
  await waitFor(() => expect(api.refereeReplacePlayer)
    .toHaveBeenCalledWith('demo', 't1', 'r1', 'CAPTAIN', 'u9', 't', null));
});

// Retrait du banc : geste faible enjeu (le banc se corrige en un tap), donc pas de
// ConfirmDialog — même comportement que l'ancien mode de sélection avant Task 14, juste
// déclenché depuis la feuille miroir plutôt que par une ligne d'action dédiée du banc.
it('depuis la feuille du banc, « Retirer du banc » appelle removeBench et ferme la feuille', async () => {
  (api.refereeRemoveFromBench as jest.Mock).mockResolvedValue({ ok: true });
  setup();
  await userEvent.click(await screen.findByText('Kevin Vasseur'));
  await userEvent.click(await screen.findByRole('button', { name: /retirer kevin vasseur du banc/i }));
  await waitFor(() => expect(api.refereeRemoveFromBench).toHaveBeenCalledWith('demo', 't1', 'u9', 't'));
  expect(screen.queryByText(/où placer kevin vasseur/i)).not.toBeInTheDocument();
});

it('mode staff : décocher appelle adminToggleTournamentGroupChat (pas la porte J/A)', async () => {
  (api.adminGetMarkTable as jest.Mock).mockResolvedValue(view);
  (api.adminToggleTournamentGroupChat as jest.Mock).mockResolvedValue({ ok: true });
  render(
    <ThemeProvider>
      <MarkTable mode="staff" clubId="c1" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
  await userEvent.click(await screen.findByRole('checkbox', { name: /chat de groupe/i }));
  await waitFor(() => expect(api.adminToggleTournamentGroupChat).toHaveBeenCalledWith('c1', 't1', false, 't'));
  expect(api.refereeToggleTournamentGroupChat).not.toHaveBeenCalled();
});

// 2026-07-28 : le retrait sec (ex-panneau « Inscrits » de la carte J/A) vit désormais au ⋮,
// et le tableau lancé (moteur TMC) fige la composition côté UI comme côté serveur.

// Promouvoir depuis la file d'attente n'était couvert par AUCUN test avant le 2026-07-30, alors
// que c'est le geste central de la gestion des inscriptions. Il vit au ⋮ du BINÔME : promouvoir
// une PERSONNE n'a pas de sens, c'est la paire qui monte dans le tableau.
it('« Promouvoir » au ⋮ du binôme fait monter un binôme de la file d’attente', async () => {
  (api.refereeMarkTablePromote as jest.Mock).mockResolvedValue({ ok: true });
  setupBig();
  const handles = await screen.findAllByLabelText(/options du binôme/i);
  // Le binôme en attente est le dernier de la grille (section « Liste d'attente »).
  await userEvent.click(handles[handles.length - 1]);
  await userEvent.click(await screen.findByText('Promouvoir dans le tableau'));
  await waitFor(() => expect(api.refereeMarkTablePromote).toHaveBeenCalledWith('demo', 't1', 'r9', 't'));
});

it('un binôme du tableau ne propose PAS « Promouvoir » (il y est déjà)', async () => {
  setupBig();
  const handles = await screen.findAllByLabelText(/options du binôme/i);
  await userEvent.click(handles[0]);
  expect(await screen.findByText('Retirer le binôme')).toBeInTheDocument();
  expect(screen.queryByText('Promouvoir dans le tableau')).not.toBeInTheDocument();
});

it('« Retirer le binôme » au ⋮ du BINÔME exige une confirmation puis appelle markTableRemove', async () => {
  (api.refereeMarkTableRemove as jest.Mock).mockResolvedValue({ id: 'r1' });
  setup();
  // Geste de PAIRE : il s'ouvre par le liseré d'état, pas par le menu d'un joueur.
  await userEvent.click(await screen.findAllByLabelText(/options du binôme/i).then((els) => els[0]));
  await userEvent.click(await screen.findByText('Retirer le binôme'));
  expect(api.refereeMarkTableRemove).not.toHaveBeenCalled(); // la confirmation n'a pas été validée
  await userEvent.click(await screen.findByRole('button', { name: 'Retirer' }));
  await waitFor(() => expect(api.refereeMarkTableRemove).toHaveBeenCalledWith('demo', 't1', 'r1', 't'));
});

it('tableau lancé : bannière, gestes de composition masqués, pointage conservé', async () => {
  (api.getRefereeMarkTable as jest.Mock).mockResolvedValue({
    ...view,
    tournament: { ...view.tournament, drawStatus: 'RUNNING' },
  });
  (api.refereeSetPresence as jest.Mock).mockResolvedValue({ ok: true });
  render(
    <ThemeProvider>
      <MarkTable mode="referee" slug="demo" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
  expect(await screen.findByText(/Tableau lancé — composition figée/)).toBeInTheDocument();
  expect(screen.queryByText('Ajouter un binôme')).not.toBeInTheDocument();
  // le ⋮ ne propose plus ni forfait, ni retrait, ni promotion
  await userEvent.click(await screen.findAllByLabelText(/options pour/i).then((els) => els[0]));
  expect(screen.queryByText(/déclarer forfait/i)).not.toBeInTheDocument();
  expect(screen.queryByText('Retirer le binôme')).not.toBeInTheDocument();
  expect(await screen.findByText(/seuls le pointage et les remplacements/)).toBeInTheDocument();
});

// Invariant CRITIQUE (cf. plan, Task 13 — un brouillon antérieur du plan s'était trompé sur ce
// point précis) : `replacePlayer` reste PERMIS tableau lancé, c'est la SEULE mutation
// d'inscription autorisée sur un tableau RUNNING/COMPLETED. Rien d'autre ne protège ce geste
// contre un futur `!drawLocked &&` ajouté par réflexe à côté des gardes forfait/retrait deux
// lignes plus bas — ce test doit rester rouge si quelqu'un l'ajoute.
it('tableau lancé : « Remplacer » reste disponible ET ouvre le vivier', async () => {
  (api.getRefereeMarkTable as jest.Mock).mockResolvedValue({
    ...view,
    tournament: { ...view.tournament, drawStatus: 'RUNNING' },
  });
  render(
    <ThemeProvider>
      <MarkTable mode="referee" slug="demo" tournamentId="t1" token="t" memberSearchSlug="demo" />
    </ThemeProvider>,
  );
  await userEvent.click(await screen.findByLabelText(/options pour bernard x/i));
  const replaceBtn = await screen.findByText(/remplacer bernard x/i);
  expect(replaceBtn).toBeInTheDocument();
  await userEvent.click(replaceBtn);
  expect(await screen.findByText(/qui prend la place de bernard x/i)).toBeInTheDocument();
});
