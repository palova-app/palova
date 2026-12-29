import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { CreateEventModal } from '../../../../components/admin/planning/CreateEventModal';
import type { AdminResource, ClubReservation, Member } from '../../../../lib/api';

const resource = (over: Partial<AdminResource> = {}): AdminResource => ({
  id: 'court-1', name: 'Terrain 1', attributes: {}, isActive: true, price: '26.00', offPeakPrice: null,
  openHour: 8, closeHour: 22, slotStepMin: null, weeklyHours: null, photoUrl: null, description: null, sponsorId: null,
  clubSport: { id: 'cs', slotStepMin: null, durationsMin: [90], sport: { key: 'padel', name: 'Padel', resourceNoun: 'Terrain', defaultSlotStepMin: 30, defaultDurationsMin: [90], surfaces: [], hasLighting: false } },
  ...over,
});

const busyResa = (over: Partial<ClubReservation> = {}): ClubReservation => ({
  id: 'rv-busy', resourceId: 'court-1', startTime: '2026-07-12T15:00:00.000Z', endTime: '2026-07-12T16:00:00.000Z',
  status: 'CONFIRMED', type: 'COURT', title: null, totalPrice: '26.00', paidAmount: '0.00',
  resource: { id: 'court-1', name: 'Terrain 1' }, user: { id: 'u1', firstName: 'Jean', lastName: 'Dupont', email: 'j@x.fr' },
  payments: [], participants: [],
  ...over,
} as unknown as ClubReservation);

const member = (): Member => ({
  id: 'mem-1', userId: 'u9', firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr', phone: null,
  isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null,
});

function setup(overrides: Partial<React.ComponentProps<typeof CreateEventModal>> = {}) {
  const onClose = jest.fn();
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const createForResa = jest.fn().mockResolvedValue({ tempPassword: null, existed: false });
  const props = {
    open: true,
    onClose,
    resources: [resource()],
    members: [member()],
    coaches: [],
    reservationsOfDay: [] as ClubReservation[],
    gridDate: '2026-07-12',
    peak: null,
    tz: 'Europe/Paris',
    prefill: undefined,
    busy: false,
    error: null,
    onClearError: jest.fn(),
    onSubmit,
    createForResa,
    ...overrides,
  };
  render(<ThemeProvider><CreateEventModal {...props} /></ThemeProvider>);
  return { onClose, onSubmit, createForResa, props };
}

describe('CreateEventModal — préremplissage', () => {
  it("préremplit terrain, heure de début (depuis startHour) et durée par défaut du terrain", () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    expect(screen.getByDisplayValue('17:00')).toBeInTheDocument();
    // durée par défaut du terrain (durationsMin: [90]) → 1h30 sélectionnée
    expect(screen.getByRole('button', { name: '1h30' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('CreateEventModal — saisie clavier de l\'heure', () => {
  it('taper "1830" et valider pose le début à 18:30 et met à jour le récap', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    const input = screen.getByDisplayValue('17:00');
    fireEvent.change(input, { target: { value: '1830' } });
    fireEvent.blur(input);
    expect(screen.getByDisplayValue('18:30')).toBeInTheDocument();
    expect(screen.getByText(/18:30.*20:00/)).toBeInTheDocument();
  });

  it('une saisie invalide au blur ne modifie pas l\'heure', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    const input = screen.getByDisplayValue('17:00');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(screen.getByDisplayValue('17:00')).toBeInTheDocument();
  });
});

describe('CreateEventModal — durée', () => {
  it('changer de chip de durée met à jour la fin affichée dans le récap', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    expect(screen.getByText(/17:00.*18:00/)).toBeInTheDocument();
  });
});

describe('CreateEventModal — chips intelligentes', () => {
  it('cliquer « Prochain libre » saute par-dessus le créneau occupé et pose le début', () => {
    setup({
      prefill: { resourceId: 'court-1', startHour: 17 },
      reservationsOfDay: [busyResa()], // 17:00-18:00 heure de Paris (UTC+2 l'été)
    });
    fireEvent.click(screen.getByRole('button', { name: /Prochain libre/ }));
    expect(screen.getByDisplayValue('18:00')).toBeInTheDocument();
  });
});

describe('CreateEventModal — cours encadré (sélection du coach)', () => {
  const coaches = [
    { id: 'c-1', clubId: 'club-1', name: 'Lucas Moreau', photoUrl: null, isActive: true, sortOrder: 0 },
    { id: 'c-2', clubId: 'club-1', name: 'Jean Hub', photoUrl: null, isActive: true, sortOrder: 1 },
  ];

  it('choisir un coach via le picker cherchable (remplace l\'ancien <select>)', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 }, coaches });
    fireEvent.click(screen.getByRole('button', { name: 'Coaching' }));
    fireEvent.click(screen.getByText('Cours encadré (coach + élèves)'));
    fireEvent.focus(screen.getByPlaceholderText('Rechercher un coach…'));
    fireEvent.click(screen.getByText('Lucas Moreau'));
    // Sélectionné → repasse en chip avec « Changer », le champ de recherche disparaît.
    expect(screen.getByText('Lucas Moreau')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Rechercher un coach…')).not.toBeInTheDocument();
    expect(screen.getByText('Changer')).toBeInTheDocument();
  });
});

// Miroir de adminCreateReservation (backend) : lessonParams.capacity doit être ≥ 1. Le champ
// est `type="number" min={1}`, mais rien n'empêche de le taper à 0 — sans ce contrôle, ça
// passait ici et retombait sur « Certaines informations sont invalides. » (aucun dictionnaire
// dédié sur /admin/planning) sans dire lequel des champs du formulaire.
describe('CreateEventModal — capacité d’un cours encadré', () => {
  const coaches = [{ id: 'c-1', clubId: 'club-1', name: 'Lucas Moreau', photoUrl: null, isActive: true, sortOrder: 0 }];
  const CREATE = { name: /Créer l'événement/ };

  function startCourse() {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 }, coaches });
    fireEvent.click(screen.getByRole('button', { name: 'Coaching' }));
    fireEvent.click(screen.getByText('Cours encadré (coach + élèves)'));
    fireEvent.focus(screen.getByPlaceholderText('Rechercher un coach…'));
    fireEvent.click(screen.getByText('Lucas Moreau'));
  }

  it('capacité à 0 : message précis, création désactivée', () => {
    startCourse();
    fireEvent.change(screen.getByLabelText('Capacité (élèves max)'), { target: { value: '0' } });
    expect(screen.getByText('Doit être un entier ≥ 1.')).toBeInTheDocument();
    expect(screen.getByRole('button', CREATE)).toBeDisabled();
  });

  it('capacité valide : pas de message, création active', () => {
    startCourse();
    fireEvent.change(screen.getByLabelText('Capacité (élèves max)'), { target: { value: '6' } });
    expect(screen.queryByText('Doit être un entier ≥ 1.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', CREATE)).not.toBeDisabled();
  });
});

describe('CreateEventModal — conflit', () => {
  it('affiche un avertissement et désactive la création quand le créneau choisi chevauche une résa existante', () => {
    setup({
      prefill: { resourceId: 'court-1', startHour: 17 },
      reservationsOfDay: [busyResa()], // 17:00-18:00
    });
    expect(screen.getByText(/Chevauche/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ })).toBeDisabled();
  });

  it('« Créneau libre » et bouton actif quand rien ne chevauche', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    expect(screen.getByText('Créneau libre ✓')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ })).not.toBeDisabled();
  });
});

describe('CreateEventModal — prix', () => {
  // ⚠️ Le tarif n'est plus « suggéré » à côté d'un champ vide : il est PRÉ-REMPLI. Ce qui est
  // affiché est ce qui sera écrit (`priceSet`), sinon « offert » se refacture à la lecture.
  it('pré-remplit le champ prix au tarif du terrain et le rappelle en repère', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    expect(screen.getByLabelText('Prix')).toHaveValue('26,00');
    expect(screen.getByText(/Tarif du club : 26 €/)).toBeInTheDocument();
  });
});

describe('CreateEventModal — soumission', () => {
  it('appelle onSubmit avec le formulaire composé (type/terrain/jour/début/durée)', async () => {
    const { onSubmit } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    // ⚠️ Une LISTE de terrains, même à un élément : un seul chemin, mono comme multi.
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      type: 'COURT', resourceIds: ['court-1'], date: '2026-07-12', startTime: '17:00', durationMin: 90,
    }));
  });

  it('récurrence : affiche le jour de semaine et transmet recurring+endDate à la soumission', () => {
    const { onSubmit } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('switch', { name: /Répéter ce créneau/ }));
    expect(screen.getAllByText(/dimanche/).length).toBeGreaterThan(0); // 2026-07-12 est un dimanche
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ recurring: true }));
  });

  it('récurrence : ajouter une période d\'exclusion la transmet à la soumission', () => {
    const { onSubmit } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('switch', { name: /Répéter ce créneau/ }));
    fireEvent.click(screen.getByRole('button', { name: /Début de la période exclue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /Exclure cette période/i }));
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      recurrence: expect.objectContaining({ excludedPeriods: [{ start: expect.any(String), end: expect.any(String) }] }),
    }));
  });

  it('sans récurrence, excludedPeriods est un tableau vide à la soumission', () => {
    const { onSubmit } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ recurrence: expect.objectContaining({ excludedPeriods: [] }) }));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Plusieurs terrains d'un geste (lot 2). Un tournoi sur six courts, c'était six
// saisies : le `<select>` mono-terrain cède la place aux puces partagées avec la
// section « Terrains » d'une épreuve (`CourtPills`).
// ─────────────────────────────────────────────────────────────────────────────
describe('CreateEventModal — plusieurs terrains', () => {
  const THREE = [
    resource(),
    resource({ id: 'court-2', name: 'Terrain 2' }),
    resource({ id: 'court-3', name: 'Terrain 3' }),
  ];
  const openThree = (over = {}) =>
    setup({ resources: THREE, prefill: { resourceId: 'court-1', startHour: 17 }, ...over });

  it('offre une puce par terrain, celle du préremplissage cochée', () => {
    openThree();
    expect(screen.getByRole('button', { name: 'Terrain 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Terrain 2' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('cocher un second terrain les envoie tous les deux', () => {
    const { onSubmit } = openThree();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 3' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 2 créneaux/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      resourceIds: ['court-1', 'court-3'],
    }));
  });

  // ⚠️ L'ordre suit les TERRAINS, jamais l'ordre des clics : sinon le compte rendu se réordonne
  // sous les yeux à chaque coche.
  it('la sélection suit l ordre des terrains, pas celui des clics', () => {
    const { onSubmit } = setup({ resources: THREE, prefill: { resourceId: 'court-3', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 2 créneaux/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      resourceIds: ['court-1', 'court-3'],
    }));
  });

  it('le bouton dit combien de créneaux il va créer', () => {
    openThree();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 3' }));
    expect(screen.getByRole('button', { name: 'Créer 3 créneaux' })).toBeInTheDocument();
  });

  it('décocher le dernier terrain empêche la création', () => {
    openThree();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 1' })); // plus aucun coché
    expect(screen.getByRole('button', { name: /Créer l'événement/ })).toBeDisabled();
  });

  // ⚠️ Quatre joueurs sur six terrains n'a pas de sens, et le serveur le refuse
  // (MULTI_COURT_NO_PLAYERS) : l'écran retire les deux blocs plutôt que de laisser saisir
  // quelque chose qui sera rejeté.
  it('à plusieurs terrains, ni joueurs ni encaissement', () => {
    openThree();
    expect(screen.getByText('Joueurs')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    expect(screen.queryByText('Joueurs')).not.toBeInTheDocument();
    expect(screen.queryByText(/Prix & encaissement/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enchaîner/ })).not.toBeInTheDocument();
  });

  it('les deux blocs reviennent dès qu on redescend à un seul terrain', () => {
    openThree();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    expect(screen.getByText('Joueurs')).toBeInTheDocument();
  });

  // ⚠️ L'information que le `<select>` ne donnait pas : le terrain occupé se voit AVANT le clic.
  it('un terrain occupé à l heure visée le dit sur sa puce', () => {
    openThree({ reservationsOfDay: [busyResa({ resourceId: 'court-2', resource: { id: 'court-2', name: 'Terrain 2' } } as never)] });
    // La résa occupe 17:00-18:00 sur Terrain 2, et le préremplissage vise 17:00.
    expect(screen.getByRole('button', { name: 'Terrain 2 — occupé' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Terrain 1' })).toBeInTheDocument();
  });

  it('« Tous les libres » ne coche que les terrains libres', () => {
    const { onSubmit } = openThree({
      reservationsOfDay: [busyResa({ resourceId: 'court-2', resource: { id: 'court-2', name: 'Terrain 2' } } as never)],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tous les libres' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer 2 créneaux/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      resourceIds: ['court-1', 'court-3'],
    }));
  });

  // ⚠️ En multi, un terrain occupé ne bloque PAS le geste : le serveur pose ce qui est libre et
  // nomme ce qui est pris. Bloquer priverait le club des terrains libres à cause d'un seul.
  it('un terrain occupé parmi plusieurs n empêche pas de créer', () => {
    openThree({ reservationsOfDay: [busyResa({ resourceId: 'court-2', resource: { id: 'court-2', name: 'Terrain 2' } } as never)] });
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2 — occupé' }));
    expect(screen.getByRole('button', { name: 'Créer 2 créneaux' })).not.toBeDisabled();
  });
});

// ⚠️ La modale lisait `openHour`/`closeHour`, l'héritage que `AdminResource` annote pourtant
// « plus lu par la grille ». Un club ouvert jusqu'à minuit ne pouvait pas créer un créneau de
// 23 h : `endTimeFrom` rabotait la fin en SILENCE sur l'ancienne fermeture.
describe('CreateEventModal — les horaires viennent de la page, pas de l héritage', () => {
  it('un club ouvert jusqu à minuit laisse créer un créneau de 23 h', () => {
    setup({
      prefill: { resourceId: 'court-1', startHour: 17 },
      // Le terrain porte encore 22 h en héritage ; la semaine résolue dit minuit.
      dayRange: () => ({ open: 7, close: 24 }),
    });
    const input = screen.getByDisplayValue('17:00');
    fireEvent.change(input, { target: { value: '2300' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    // « 24:00 » = minuit SUIVANT, la convention du projet (cf. les horaires d'ouverture).
    expect(screen.getByText(/23:00.*24:00/)).toBeInTheDocument();
  });

  it('sans la plage résolue, la fin reste rabotée sur l héritage — le défaut d avant', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    const input = screen.getByDisplayValue('17:00');
    fireEvent.change(input, { target: { value: '2300' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    // closeHour = 22 → la fin est écrasée à 22:00, c'est exactement ce que la prop corrige.
    expect(screen.getByText(/23:00.*22:00/)).toBeInTheDocument();
  });

  // ⚠️ Un avertissement, pas un refus : un club pose légitimement un créneau d'entretien un jour
  // de fermeture. Mais il doit le SAVOIR — rien ne le disait.
  it('un jour fermé est signalé, sans empêcher la création', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 }, dayRange: () => null });
    expect(screen.getByText(/fermé le/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Créer l'événement/ })).not.toBeDisabled();
  });

  it('un jour ouvert ne dit rien', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 }, dayRange: () => ({ open: 8, close: 22 }) });
    expect(screen.queryByText(/fermé le/)).not.toBeInTheDocument();
  });
});

// ⚠️ Cette modale était la SEULE du back-office à jeter une saisie sans un mot : Échap, le voile
// et ✕ fermaient sec, alors que tous les autres dialogues passent par la garde du `DialogShell`.
describe('CreateEventModal — la garde de saisie', () => {
  const escape = () => fireEvent.keyDown(window, { key: 'Escape' });

  it('rien de tapé : Échap ferme tout de suite', () => {
    const { onClose } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    escape();
    expect(onClose).toHaveBeenCalled();
  });

  it('un intitulé tapé : Échap demande confirmation au lieu de fermer', () => {
    const { onClose } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.change(screen.getByPlaceholderText(/Maintenance/), { target: { value: 'Entretien' } });
    escape();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('une note interne compte aussi comme une saisie', () => {
    const { onClose } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.change(screen.getByLabelText('Note interne'), { target: { value: 'clé au comptoir' } });
    escape();
    expect(onClose).not.toHaveBeenCalled();
  });

  // ⚠️ « Annuler » passe par la même garde que ✕ : sinon le geste d'annulation le plus évident
  // jette la saisie pendant que la croix, à 30 px, demande confirmation.
  it('« Annuler » passe par la garde, comme la croix', () => {
    const { onClose } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.change(screen.getByPlaceholderText(/Maintenance/), { target: { value: 'Entretien' } });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('« Annuler » ferme directement quand rien n a été tapé', () => {
    const { onClose } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onClose).toHaveBeenCalled();
  });
});

// ⚠️ Bloquer un terrain de 8h à 20h demandait « Autre… » puis 46 clics sur « +15 ». La FIN est
// tapable : taper la fin fixe la durée, choisir une durée fixe la fin — un seul état, deux
// façons de l'atteindre.
describe('CreateEventModal — l heure de fin', () => {
  const openAt17 = (over = {}) => setup({ prefill: { resourceId: 'court-1', startHour: 17 }, ...over });

  it('affiche la fin calculée depuis la durée', () => {
    openAt17();
    expect(screen.getByLabelText('Heure de fin')).toHaveValue('18:30'); // 17:00 + 1h30
  });

  it('taper la fin fixe la durée, et le récap suit', () => {
    openAt17({ dayRange: () => ({ open: 7, close: 24 }) });
    const end = screen.getByLabelText('Heure de fin');
    fireEvent.change(end, { target: { value: '2000' } });
    fireEvent.blur(end);
    expect(screen.getByText(/17:00.*20:00/)).toBeInTheDocument();
    // 3 h ne correspond à aucun raccourci : le pavé bascule sur « Autre… ».
    expect(screen.getByRole('button', { name: 'Autre…' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('la fin soumise devient une durée, jamais un champ de plus', () => {
    const { onSubmit } = openAt17({ dayRange: () => ({ open: 7, close: 24 }) });
    const end = screen.getByLabelText('Heure de fin');
    fireEvent.change(end, { target: { value: '2000' } });
    fireEvent.blur(end);
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ durationMin: 180 }));
  });

  // ⚠️ Une fin ≤ début est une frappe en cours, pas une intention : le champ revient à sa
  // valeur plutôt que d'écrire une durée négative.
  it('une fin avant le début est refusée en silence', () => {
    openAt17();
    const end = screen.getByLabelText('Heure de fin');
    fireEvent.change(end, { target: { value: '1600' } });
    fireEvent.blur(end);
    expect(end).toHaveValue('18:30');
  });

  it('choisir une durée met à jour le champ de fin', () => {
    openAt17();
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    expect(screen.getByLabelText('Heure de fin')).toHaveValue('18:00');
  });
});

// ⚠️ Offert aux seuls types qui occupent un terrain ENTIER : une réservation de comptoir « toute
// la journée » n'existe pas, et la proposer inviterait à bloquer un court par mégarde.
describe('CreateEventModal — toute la journée', () => {
  const withRange = () =>
    setup({ prefill: { resourceId: 'court-1', startHour: 17 }, dayRange: () => ({ open: 8, close: 20 }) });

  it('absente sur un créneau de terrain ordinaire', () => {
    withRange();
    expect(screen.queryByRole('button', { name: 'Toute la journée' })).not.toBeInTheDocument();
  });

  it('offerte sur un tournoi, et couvre la plage RÉSOLUE du jour', () => {
    withRange();
    fireEvent.click(screen.getByRole('button', { name: 'Tournoi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toute la journée' }));
    expect(screen.getByText(/08:00.*20:00/)).toBeInTheDocument();
  });

  it('absente quand la page ne fournit pas la plage — on ne sait pas ce que « la journée » veut dire', () => {
    setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    fireEvent.click(screen.getByRole('button', { name: 'Tournoi' }));
    expect(screen.queryByRole('button', { name: 'Toute la journée' })).not.toBeInTheDocument();
  });
});

// ⚠️ Trois mensonges au singulier, repérés en CAPTURE et invisibles des tests : le hero nommait
// « Terrain 1 » avec deux terrains cochés, le total annonçait le prix d'un seul, et le verdict
// « Chevauche X » se lisait comme un refus alors que le bouton restait actif.
describe('CreateEventModal — la modale parle au pluriel', () => {
  const THREE = [
    resource(),
    resource({ id: 'court-2', name: 'Terrain 2' }),
    resource({ id: 'court-3', name: 'Terrain 3' }),
  ];
  const open3 = (over = {}) =>
    setup({ resources: THREE, prefill: { resourceId: 'court-1', startHour: 17 }, ...over });

  it('le hero compte les terrains au lieu de nommer le premier', () => {
    open3();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    const hero = screen.getByTestId('create-sentence');
    expect(hero).toHaveTextContent('2 terrains');
    expect(hero).not.toHaveTextContent('Terrain 1');
  });

  it('le total est celui de TOUS les terrains, pas d un seul', () => {
    open3();
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    // 26 € le terrain → 52 € pour deux, et le pied dit d'où vient le total.
    // `fmtEuros` omet les centimes quand ils sont nuls.
    // Le total se lit à la hero ET au pied, comme en mono-terrain.
    expect(screen.getAllByText(/^52\s?€$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/2 × 26\s?€/)).toBeInTheDocument();
  });

  it('un terrain pris parmi plusieurs annonce qu il sera SAUTÉ, pas qu il bloque', () => {
    open3({ reservationsOfDay: [busyResa({ resourceId: 'court-2', resource: { id: 'court-2', name: 'Terrain 2' } } as never)] });
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2 — occupé' }));
    expect(screen.getByTestId('create-sentence')).toHaveTextContent(/1 terrain déjà pris — il sera sauté/);
    expect(screen.getByRole('button', { name: 'Créer 2 créneaux' })).not.toBeDisabled();
  });

  it('sur un seul terrain, le verdict reste « Chevauche X » et bloque', () => {
    open3({ reservationsOfDay: [busyResa()] }); // court-1, préselectionné
    expect(screen.getByTestId('create-sentence')).toHaveTextContent(/Chevauche/);
    expect(screen.getByRole('button', { name: /Créer l'événement/ })).toBeDisabled();
  });
});

describe('CreateEventModal — le mot de la ressource', () => {
  const sim = resource({
    id: 'sim-1', name: 'Simulateur 1',
    clubSport: { id: 'cs2', slotStepMin: null, durationsMin: [60], sport: { key: 'golf-sim', name: 'Simulateur de golf', resourceNoun: 'simulateur', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
  });

  it('un simulateur est nommé « Simulateur », jamais « Terrain »', () => {
    setup({ resources: [resource(), sim], prefill: { resourceId: 'sim-1', startHour: 10 } });
    expect(screen.getAllByText('Simulateur').length).toBeGreaterThan(0);
    expect(screen.queryByText('Terrain')).toBeNull();
  });
});

describe('CreateEventModal — simple ou double', () => {
  const tennis = () => resource({
    clubSport: { id: 'cs-t', slotStepMin: null, durationsMin: [60], sport: { key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
  } as Partial<AdminResource>);

  it('au tennis : Simple par défaut, Double émis quand on le choisit', () => {
    const { onSubmit } = setup({ resources: [tennis()], prefill: { resourceId: 'court-1', startHour: 17 } });
    const simple = screen.getByRole('button', { name: 'Simple · 2 joueurs' });
    expect(simple).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Double · 4 joueurs' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ playFormat: 'DOUBLE' }));
  });

  it('au padel : aucun choix, rien d’émis', () => {
    const { onSubmit } = setup({ prefill: { resourceId: 'court-1', startHour: 17 } });
    expect(screen.queryByRole('group', { name: 'Simple ou double' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Créer l'événement|Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ playFormat: null }));
  });
});
