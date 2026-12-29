import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MeRefereeingPage from '../../../app/me/refereeing/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, back: jest.fn() }) }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }), logout: jest.fn() }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: 'demo', club: { id: 'c1', name: 'Club', timezone: 'Europe/Paris' } }) }));
// ClubNav/ProfileMenu montés par la page : les stuber pour ne pas hériter de leurs appels API.
jest.mock('../../../components/layout/ClubNav', () => ({ ClubNav: () => null }));
jest.mock('../../../components/layout/ProfileMenu', () => ({ ProfileMenu: () => null }));
jest.mock('../../../lib/api', () => ({
  api: {
    getRefereeTournaments: jest.fn(),
    getRefereeRegistrations: jest.fn(),
    refereePromoteRegistration: jest.fn(),
    refereeRemoveRegistration: jest.fn(),
    getRefereeContactPolicy: jest.fn(),
    setRefereeContactPolicy: jest.fn(),
    getRefereeDefaults: jest.fn(),
    setRefereeDefaults: jest.fn(),
  },
  assetUrl: (u: string | null) => u,
}));
import { api } from '../../../lib/api';

const tournament = {
  id: 't1', name: 'Open de Paris', category: 'P250', gender: 'MEN', status: 'PUBLISHED',
  startTime: '2099-07-12T07:00:00Z', endTime: '2099-07-12T16:00:00Z',
  registrationDeadline: '2099-07-10T22:00:00Z',
  maxTeams: 16, confirmedCount: 12, waitlistCount: 2,
};

const player = (firstName: string, lastName: string, extra: Record<string, unknown> = {}) =>
  ({ firstName, lastName, avatarUrl: null, phone: null, membershipNo: null, ...extra });

const regs = [
  {
    id: 'r0', status: 'CONFIRMED', paymentStatus: 'NONE', waitlistPosition: null,
    captain: player('Ana', 'Blanc', { membershipNo: '123456', phone: '0611223344' }),
    partner: player('Luc', 'Cerf', { membershipNo: '654321' }),
  },
  {
    id: 'r1', status: 'WAITLISTED', paymentStatus: 'NONE', waitlistPosition: 1,
    captain: player('Zoe', 'Dumas'), partner: player('Max', 'Elan'),
  },
];

const mount = () => render(<ThemeProvider><MeRefereeingPage /></ThemeProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  (api.getRefereeTournaments as jest.Mock).mockResolvedValue([tournament]);
  (api.getRefereeRegistrations as jest.Mock).mockResolvedValue(regs);
  (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings());
  (api.getRefereeDefaults as jest.Mock).mockResolvedValue({ pairsVisibility: 'OPEN' });
  (api.setRefereeDefaults as jest.Mock).mockResolvedValue({ pairsVisibility: 'NEVER' });
});

/** Réglage servi par le serveur. `suggested` vient du profil et ne sert QU'au pré-remplissage. */
const settings = (over: Record<string, unknown> = {}) => ({
  policy: 'AFTER_DEADLINE', messaging: true, phone: null, email: null,
  suggested: { phone: '06 99 99 99 99', email: 'perso@palova.fr' }, ...over,
});

it('aucune facette → message dédié, jamais le code d\'erreur brut', async () => {
  (api.getRefereeTournaments as jest.Mock).mockRejectedValue(new Error('NOT_A_REFEREE'));
  (api.getRefereeContactPolicy as jest.Mock).mockRejectedValue(new Error('NOT_A_HOST'));
  mount();
  await screen.findByText(/réservé aux juges-arbitres/i);
  expect(screen.queryByText(/NOT_A_REFEREE/)).not.toBeInTheDocument();
  expect(screen.queryByText(/NOT_A_HOST/)).not.toBeInTheDocument();
});

// Organisateur d'events qui n'arbitre aucun tournoi : la liste lui est refusée, mais son
// réglage de disponibilité doit rester atteignable — c'est son SEUL réglage, et le masquer
// le clouerait au défaut « après clôture », soit joignable ~4 h avant son event.
it('organisateur non juge-arbitre : garde son réglage de disponibilité', async () => {
  (api.getRefereeTournaments as jest.Mock).mockRejectedValue(new Error('NOT_A_REFEREE'));
  mount();
  await screen.findByRole('button', { name: 'Après clôture' });
  expect(screen.queryByText(/réservé aux juges-arbitres/i)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Organisation' })).toBeInTheDocument();
  // Le bloc tournois ne le concerne pas : ni sélecteur de portée, ni « aucun tournoi ».
  expect(screen.queryByRole('button', { name: 'À venir' })).not.toBeInTheDocument();
  expect(screen.queryByText(/aucun tournoi/i)).not.toBeInTheDocument();
});

it('liste les tournois du J/A avec le compteur de binômes', async () => {
  mount();
  await screen.findByText('Open de Paris');
  expect(api.getRefereeTournaments).toHaveBeenCalledWith('demo', 'upcoming', 't');
  expect(screen.getByText(/12 \/ 16/)).toBeInTheDocument();
  expect(screen.getByText(/2 en attente/)).toBeInTheDocument();
});

it('« Gestion des binômes » sur une carte navigue vers la page dédiée du J/A', async () => {
  mount();
  await screen.findByText('Open de Paris');
  fireEvent.click(screen.getByRole('button', { name: 'Gestion des binômes' }));
  expect(push).toHaveBeenCalledWith('/me/refereeing/t1');
});

// Le panneau « Inscrits » déplié a été absorbé par la table de marque (2026-07-28) :
// la carte ne garde que sa porte plein écran.
it('la carte n\'a plus de panneau Inscrits — aucun roster chargé depuis cette page', async () => {
  mount();
  await screen.findByText('Open de Paris');
  expect(screen.queryByRole('button', { name: /Inscrits/i })).not.toBeInTheDocument();
  expect(api.getRefereeRegistrations).not.toHaveBeenCalled();
});

// ⚠️ GARDE DE POINT DE MONTAGE. La porte « Tableaux » a été retirée le 2026-08-03 et remise
// le 2026-09-20 : entre les deux, le cockpit est resté VIVANT et INVISIBLE pendant sept
// semaines — routes Next servies, backend branché, tests au vert, et aucun bouton pour y
// entrer. Ce test existe pour que ça ne puisse plus arriver en silence.
it('« Tableaux » ouvre le cockpit depuis la carte J/A', async () => {
  mount();
  await screen.findByText('Open de Paris');
  fireEvent.click(screen.getByRole('button', { name: 'Tableaux' }));
  expect(push).toHaveBeenCalledWith('/me/refereeing/t1/tableaux');
});

it('bascule sur « Passés » recharge en scope past', async () => {
  mount();
  await screen.findByText('Open de Paris');
  fireEvent.click(screen.getByRole('button', { name: /Passés/i }));
  await waitFor(() => expect(api.getRefereeTournaments).toHaveBeenCalledWith('demo', 'past', 't'));
});

it('état vide selon le scope', async () => {
  (api.getRefereeTournaments as jest.Mock).mockResolvedValue([]);
  mount();
  await screen.findByText('Aucun tournoi à venir.');
  fireEvent.click(screen.getByRole('button', { name: /Passés/i }));
  await screen.findByText('Aucun tournoi passé.');
});

it('propose l’aide juge-arbitre', async () => {
  mount();
  expect(await screen.findByRole('link', { name: 'Aide juge-arbitre' })).toHaveAttribute('href', '/me/aide?role=referee');
});

// Réglage « Comment vous joindre » : trois canaux CUMULABLES (interrupteurs) + la fenêtre.
// Persistance immédiate optimiste (la page n'a pas d'infrastructure brouillon/SaveBar —
// pattern ClubHouseSectionsCard).
// ⚠️ `SwitchRow` compose son nom accessible depuis titre + description : « Messagerie Palova »
// se cherche donc en regex, jamais en égalité stricte (convention des suites OpenMatch*).
describe('réglage « Comment vous joindre »', () => {
  const coche = (nom: RegExp | string) => screen.getByRole('switch', { name: nom });
  // Replié par défaut pour un J/A : on le déplie avant de toucher aux canaux.
  const ouvrir = async () => fireEvent.click(await screen.findByRole('button', { name: /Comment vous joindre/ }));
  const messagerie = async () => { if (!screen.queryByRole('switch', { name: /Messagerie Palova/ })) await ouvrir(); return screen.findByRole('switch', { name: /Messagerie Palova/ }); };

  it('affiche les trois canaux et la fenêtre', async () => {
    mount();
    expect(await messagerie()).toBeInTheDocument();
    expect(coche('Téléphone')).toBeInTheDocument();
    expect(coche('Email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Après clôture' })).toBeInTheDocument();
  });

  it('décocher la messagerie → PATCH de ce seul champ', async () => {
    (api.setRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ messaging: false }));
    mount();
    fireEvent.click(await messagerie());
    await waitFor(() => expect(api.setRefereeContactPolicy)
      .toHaveBeenCalledWith('demo', { messaging: false }, 't'));
  });

  // Cocher ouvre le champ et le pré-remplit depuis le profil, MAIS n'enregistre rien : cocher
  // par curiosité ne doit pas publier le numéro personnel de l'hôte.
  it('cocher Téléphone pré-remplit depuis le profil sans rien enregistrer', async () => {
    mount();
    fireEvent.click((await messagerie(), screen.getByRole('switch', { name: 'Téléphone' })));
    expect(await screen.findByLabelText('Votre téléphone')).toHaveValue('06 99 99 99 99');
    expect(api.setRefereeContactPolicy).not.toHaveBeenCalled();
  });

  it('enregistre la coordonnée au blur, sur son propre champ', async () => {
    (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ phone: '06 11 11 11 11' }));
    (api.setRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ phone: '06 22 22 22 22' }));
    mount();
    await messagerie();
    const champ = await screen.findByLabelText('Votre téléphone');
    fireEvent.change(champ, { target: { value: '06 22 22 22 22' } });
    fireEvent.blur(champ);
    await waitFor(() => expect(api.setRefereeContactPolicy)
      .toHaveBeenCalledWith('demo', { phone: '06 22 22 22 22' }, 't'));
  });

  // Le cœur de la demande : messagerie ET email en même temps, sans exclusivité.
  it('les canaux se cumulent — cocher l’email ne décoche pas la messagerie', async () => {
    (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ email: 'ja@palova.fr' }));
    mount();
    expect(await messagerie()).toBeChecked();
    expect(coche('Email')).toBeChecked();
    expect(screen.getByLabelText('Votre email')).toHaveValue('ja@palova.fr');
  });

  // Décocher ferme tout de suite : on ne laisse pas une coordonnée visible traîner.
  it('décocher un canal vide sa coordonnée côté serveur', async () => {
    (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ phone: '06 11 11 11 11' }));
    (api.setRefereeContactPolicy as jest.Mock).mockResolvedValue(settings());
    mount();
    fireEvent.click((await messagerie(), screen.getByRole('switch', { name: 'Téléphone' })));
    await waitFor(() => expect(api.setRefereeContactPolicy).toHaveBeenCalledWith('demo', { phone: '' }, 't'));
    expect(screen.queryByLabelText('Votre téléphone')).not.toBeInTheDocument();
  });

  it('un canal non coché n’affiche pas son champ', async () => {
    mount();
    (await messagerie(), screen.getByRole('switch', { name: 'Téléphone' }));
    expect(screen.queryByLabelText('Votre téléphone')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Votre email')).not.toBeInTheDocument();
  });

  // Rien de coché = injoignable : la fenêtre n'a plus d'objet, et on le dit.
  it('aucun canal ouvert → la fenêtre disparaît et le message le dit', async () => {
    (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ messaging: false }));
    mount();
    await messagerie();
    expect(screen.queryByRole('button', { name: 'Après clôture' })).not.toBeInTheDocument();
    expect(screen.getByText(/personne ne peut vous joindre/i)).toBeInTheDocument();
  });

  // L'ancienne politique NEVER n'est plus exposée : sans ce relèvement, un hôte qui l'avait
  // réglée resterait injoignable en cochant des canaux, sans comprendre pourquoi.
  it('un réglage hérité de « NEVER » se relève au premier canal coché', async () => {
    (api.getRefereeContactPolicy as jest.Mock).mockResolvedValue(settings({ policy: 'NEVER', messaging: false }));
    (api.setRefereeContactPolicy as jest.Mock).mockResolvedValue(settings());
    mount();
    fireEvent.click(await messagerie());
    await waitFor(() => expect(api.setRefereeContactPolicy)
      .toHaveBeenCalledWith('demo', { messaging: true, policy: 'AFTER_DEADLINE' }, 't'));
  });

  it('échec du PATCH → revert au réglage serveur + erreur affichée (pas de crash)', async () => {
    (api.setRefereeContactPolicy as jest.Mock).mockRejectedValue(new Error('VALIDATION_ERROR'));
    mount();
    fireEvent.click(await messagerie());
    // Le message ne doit plus exposer le code brut.
    expect(await screen.findByText(/n'a pas pu être enregistré/i)).toBeInTheDocument();
    expect(screen.queryByText('VALIDATION_ERROR')).not.toBeInTheDocument();
    // Le réglage revient à la vérité serveur (le mock du beforeEach résout messaging: true).
    await waitFor(() => expect(coche(/Messagerie Palova/)).toBeChecked());
  });

  it('aucune facette → pas de bloc Contact', async () => {
    (api.getRefereeTournaments as jest.Mock).mockRejectedValue(new Error('NOT_A_REFEREE'));
    (api.getRefereeContactPolicy as jest.Mock).mockRejectedValue(new Error('NOT_A_HOST'));
    mount();
    await screen.findByText(/réservé aux juges-arbitres/i);
    expect(screen.queryByRole('switch', { name: /Messagerie Palova/ })).not.toBeInTheDocument();
  });
});

// Le bloc prenait le haut de la page au-dessus des tournois : replié, il tient en une ligne
// qui dit l'état.
it('le réglage de contact est replié en une ligne résumée pour un J/A', async () => {
  mount();
  const entete = await screen.findByRole('button', { name: /Comment vous joindre/ });
  expect(entete).toHaveAttribute('aria-expanded', 'false');
  expect(entete).toHaveTextContent('Messagerie — après clôture');
  expect(screen.queryByRole('switch', { name: /Messagerie Palova/ })).not.toBeInTheDocument();
  fireEvent.click(entete);
  expect(screen.getByRole('switch', { name: /Messagerie Palova/ })).toBeInTheDocument();
});

// Réglage par défaut du J/A : recopié sur chaque tournoi où il est désigné (2026-09-29).
describe('vos tournois par défaut', () => {
  const openCard = async () => {
    const card = await screen.findByRole('region', { name: 'Vos tournois par défaut' });
    fireEvent.click(within(card).getByRole('button', { name: /Vos tournois par défaut/ }));
    return card;
  };

  it('repliée, elle résume ce qui est choisi', async () => {
    (api.getRefereeDefaults as jest.Mock).mockResolvedValue({ pairsVisibility: 'NEVER', scoreFormat: 'F' });
    mount();
    expect(await screen.findByText('2 réglages choisis')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'La liste des paires' })).not.toBeInTheDocument();
  });

  it('la liste des paires, les classements, le groupe : chaque geste enregistre SON réglage', async () => {
    mount();
    const card = await openCard();
    fireEvent.click(within(within(card).getByRole('radiogroup', { name: 'La liste des paires' })).getByRole('radio', { name: /jamais/i }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { pairsVisibility: 'NEVER' }, 't'));
    fireEvent.click(within(card).getByRole('switch', { name: /Classements et poids/ }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { showRankPoints: false }, 't'));
    fireEvent.click(within(card).getByRole('switch', { name: /en annonces/ }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { groupChatAnnounceOnly: true }, 't'));
    fireEvent.click(within(card).getByRole('switch', { name: /Ouvrir le groupe/ }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { groupChat: false }, 't'));
  });

  it('le tirage : mode et têtes de série', async () => {
    mount();
    const card = await openCard();
    fireEvent.click(within(card).getByRole('button', { name: '4' }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { seedCount: 4 }, 't'));
    fireEvent.click(within(card).getByRole('button', { name: /Tirage au sort intégral/ }));
    await waitFor(() => expect(api.setRefereeDefaults).toHaveBeenCalledWith('demo', { drawMode: 'RANDOM' }, 't'));
  });

  it('absent pour un organisateur qui n’arbitre pas', async () => {
    (api.getRefereeTournaments as jest.Mock).mockRejectedValue(new Error('NOT_A_REFEREE'));
    (api.getRefereeDefaults as jest.Mock).mockRejectedValue(new Error('NOT_A_REFEREE'));
    mount();
    await screen.findByText('Organisation');
    expect(screen.queryByRole('region', { name: 'Vos tournois par défaut' })).not.toBeInTheDocument();
  });
});
