import {
  SETTINGS_TABS, parseTab, buildUpdateBody, isDirty, offPeakChipLabel,
  DAY_PRESETS_PUBLIC, DAY_PRESETS_MEMBER, BOOKING_RELEASE_MODE_HELP,
  toSportsDraft, addSportDraft, toggleDurationDraft, sportsDirty, buildSportsBatchBody,
  removeSportDraft, buildSportsRemovedIds, sportBlockersLabel,
} from '@/lib/admin/adminSettings';
import type { ClubAdminDetail, AdminClubSport } from '@/lib/api';

const CLUB: ClubAdminDetail = {
  id: 'c1', slug: 'demo', name: 'Démo', description: '', address: 'a', city: '', country: '',
  timezone: 'Europe/Paris', logoUrl: '', logoWideUrl: null, logoWideDarkUrl: null, coverImageUrl: null, accentColor: '#5e93da', defaultThemeMode: 'daylight',
  backgroundTint: 'sable', titleFont: 'sport', tagline: null,
  status: 'ACTIVE', sitePublished: true, closedReason: 'COMING_SOON', closedBadge: null, closedMessage: null,
  listedInDirectory: true, showPlatformLinks: true, warnOtherClubBookings: true, listTournamentsNationally: false, showOffersPublicly: false,
  publicBookingDays: 7, memberBookingDays: 14, bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8, memberReleaseHour: 8,
  offPeakHours: null, weeklyHours: null, bookingQuotas: null, playerChangeCutoffHours: 2, cancellationCutoffHours: 2,
  showOtherClubsReservations: false, refundOnCancelWithinCutoff: false, matchLeaveRefund: 'ALWAYS', levelSystemEnabled: true,
  stripeAccountId: null, stripeAccountStatus: 'ACTIVE', requireOnlinePayment: true, requireCardFingerprint: true,
  quickPaymentMethods: ['CARD'], payAtClubOnly: false,
  legalEntityName: '', legalForm: '', siret: '', siretLegalName: null, vatNumber: '', legalRepresentative: '', legalEmail: '', legalPhone: '',
  mediatorName: '', mediatorUrl: '',
};

describe('adminSettings helpers', () => {
  it('exposes 7 tabs in order (Horaires after Sports)', () => {
    expect(SETTINGS_TABS.map((t) => t.key))
      .toEqual(['identite', 'sports', 'horaires', 'reservation', 'tarifs', 'caisse', 'visibilite']);
  });

  it('parseTab reads ?tab= and defaults/sanitizes to identite', () => {
    expect(parseTab('?tab=caisse')).toBe('caisse');
    expect(parseTab('?foo=1')).toBe('identite');
    expect(parseTab('?tab=bogus')).toBe('identite');
    expect(parseTab('')).toBe('identite');
  });

  it('buildUpdateBody omits showOtherClubsReservations (la portée de Mon agenda est un choix joueur)', () => {
    // Le réglage club a disparu de l'UI : l'inclure ici pèserait sur `isDirty` sans champ associé.
    const body = buildUpdateBody({ ...CLUB, showOtherClubsReservations: true });
    expect('showOtherClubsReservations' in body).toBe(false);
  });

  it('le mur « Palova sur votre site » part dans le corps de mise à jour', () => {
    // ⚠️ buildUpdateBody est la source de vérité UNIQUE des champs enregistrés : absent d'ici,
    // le réglage ne serait jamais envoyé, `isDirty` ne le verrait pas, et la bascule
    // disparaîtrait au rechargement sans le moindre message.
    expect(buildUpdateBody({ ...CLUB, showPlatformLinks: false }))
      .toEqual(expect.objectContaining({ showPlatformLinks: false }));
    expect(buildUpdateBody({ ...CLUB, warnOtherClubBookings: false }))
      .toEqual(expect.objectContaining({ warnOtherClubBookings: false }));
    expect(isDirty(CLUB, { ...CLUB, showPlatformLinks: false })).toBe(true);
  });

  // ⚠️ Même règle : un champ éditable absent de `buildUpdateBody` n'est jamais envoyé,
  // `isDirty` ne le voit pas, et la saisie disparaît au rechargement sans un message.
  it('les trois champs de la page fermée sont enregistrés', () => {
    const club = { ...CLUB, closedReason: 'MAINTENANCE', closedBadge: 'Fermé', closedMessage: 'À bientôt' };
    expect(buildUpdateBody(club)).toEqual(expect.objectContaining({
      closedReason: 'MAINTENANCE', closedBadge: 'Fermé', closedMessage: 'À bientôt',
    }));
    expect(isDirty(CLUB, { ...CLUB, closedReason: 'SEASONAL' })).toBe(true);
  });

  it('le réglage de remboursement au départ part dans le corps de mise à jour', () => {
    const club = { ...CLUB, matchLeaveRefund: 'WITHIN_CUTOFF' as const };
    expect(buildUpdateBody(club)).toEqual(
      expect.objectContaining({ matchLeaveRefund: 'WITHIN_CUTOFF' }),
    );
  });

  it('buildUpdateBody includes listOpenMatchesNationally (défaut false si absent) et isDirty le détecte', () => {
    expect(buildUpdateBody(CLUB).listOpenMatchesNationally).toBe(false);
    expect(buildUpdateBody({ ...CLUB, listOpenMatchesNationally: true }).listOpenMatchesNationally).toBe(true);
    expect(isDirty(CLUB, { ...CLUB, listOpenMatchesNationally: true })).toBe(true);
  });

  it('BOOKING_RELEASE_MODE_HELP has one distinct explanation per mode', () => {
    const modes: (keyof typeof BOOKING_RELEASE_MODE_HELP)[] = ['DAY_AT_HOUR', 'ROLLING_SLOT', 'WINDOW_SHIFT'];
    for (const m of modes) expect(BOOKING_RELEASE_MODE_HELP[m].length).toBeGreaterThan(0);
    expect(new Set(modes.map((m) => BOOKING_RELEASE_MODE_HELP[m])).size).toBe(3);
  });

  it('buildUpdateBody sends offPeakHours=null when the map is empty', () => {
    expect(buildUpdateBody({ ...CLUB, offPeakHours: {} }).offPeakHours).toBeNull();
    expect(buildUpdateBody({ ...CLUB, offPeakHours: { 1: [{ start: 9, end: 12 }] } }).offPeakHours)
      .toEqual({ 1: [{ start: 9, end: 12 }] });
  });

  it('isDirty is false for identical draft and true after any saved-field change', () => {
    expect(isDirty(CLUB, { ...CLUB })).toBe(false);
    expect(isDirty(CLUB, { ...CLUB, name: 'Autre' })).toBe(true);
    expect(isDirty(CLUB, { ...CLUB, bookingQuotas: { model: 'WEEKLY', subscriber: { peak: null, offPeak: null }, nonSubscriber: { peak: null, offPeak: null } } })).toBe(true);
  });

  it('offPeakChipLabel formats a range as "9h00 → 12h30"', () => {
    expect(offPeakChipLabel({ start: 9, end: 12 })).toBe('9h00 → 12h00');
    expect(offPeakChipLabel({ start: 9, startMin: 30, end: 12, endMin: 15 })).toBe('9h30 → 12h15');
  });

  it('exposes independent day presets for public and members', () => {
    expect(DAY_PRESETS_PUBLIC).toEqual([7, 14, 30]);
    expect(DAY_PRESETS_MEMBER).toEqual([14, 28, 60]);
  });
});

const PADEL_CS: AdminClubSport = {
  id: 'cs-padel', slotStepMin: null, durationsMin: [90],
  sport: { id: 'padel', key: 'padel', name: 'Padel', resourceNoun: 'Court', defaultDurationsMin: [90], surfaces: [], hasLighting: false },
};

describe('adminSettings — brouillon Sports', () => {
  it('toSportsDraft convertit la liste serveur en brouillon éditable', () => {
    expect(toSportsDraft([PADEL_CS])).toEqual([{ sportId: 'padel', clubSportId: 'cs-padel', durationsMin: [90] }]);
  });

  it('addSportDraft ajoute un sport absent, idempotent si déjà présent', () => {
    const draft = toSportsDraft([PADEL_CS]);
    const withTennis = addSportDraft(draft, 'tennis');
    expect(withTennis).toEqual([...draft, { sportId: 'tennis', clubSportId: null, durationsMin: [] }]);
    expect(addSportDraft(withTennis, 'tennis')).toBe(withTennis); // idempotent, pas de doublon
  });

  it('toggleDurationDraft bascule une durée et refuse de tout décocher', () => {
    const draft = toSportsDraft([PADEL_CS]); // durationsMin: [90]
    const toggled = toggleDurationDraft(draft, 'padel', [90], 60); // ajoute 60
    expect(toggled[0].durationsMin).toEqual([60, 90]);

    const oneLeft = toggleDurationDraft(toggled, 'padel', [90], 60); // retire 60
    expect(oneLeft[0].durationsMin).toEqual([90]);

    const refused = toggleDurationDraft(oneLeft, 'padel', [90], 90); // tenter de retirer la dernière
    expect(refused[0].durationsMin).toEqual([90]); // refusé : au moins une durée
  });

  it('sportsDirty est faux pour un brouillon identique, vrai après ajout ou changement de durées', () => {
    const server = [PADEL_CS];
    expect(sportsDirty(server, toSportsDraft(server))).toBe(false);
    expect(sportsDirty(server, addSportDraft(toSportsDraft(server), 'tennis'))).toBe(true);
    expect(sportsDirty(server, toggleDurationDraft(toSportsDraft(server), 'padel', [90], 60))).toBe(true);
  });

  it('buildSportsBatchBody ne renvoie que les lignes modifiées', () => {
    const server = [PADEL_CS];
    expect(buildSportsBatchBody(server, toSportsDraft(server))).toEqual([]); // rien de modifié

    const withTennis = addSportDraft(toSportsDraft(server), 'tennis');
    expect(buildSportsBatchBody(server, withTennis)).toEqual([{ sportId: 'tennis', durationsMin: [] }]);

    const toggled = toggleDurationDraft(toSportsDraft(server), 'padel', [90], 60);
    expect(buildSportsBatchBody(server, toggled)).toEqual([{ sportId: 'padel', durationsMin: [60, 90] }]);
  });
});

describe('adminSettings — retrait d\'un sport', () => {
  const TENNIS_CS: AdminClubSport = {
    id: 'cs-tennis', slotStepMin: null, durationsMin: [60],
    sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false },
  };

  it('removeSportDraft sort le sport du brouillon, et ne fait rien s\'il n\'y est pas', () => {
    const draft = toSportsDraft([PADEL_CS, TENNIS_CS]);
    expect(removeSportDraft(draft, 'tennis')).toEqual([
      { sportId: 'padel', clubSportId: 'cs-padel', durationsMin: [90] },
    ]);
    expect(removeSportDraft(draft, 'squash')).toBe(draft); // rien à retirer, même référence
  });

  it('buildSportsRemovedIds nomme les sports du serveur absents du brouillon', () => {
    const server = [PADEL_CS, TENNIS_CS];
    expect(buildSportsRemovedIds(server, toSportsDraft(server))).toEqual([]);
    expect(buildSportsRemovedIds(server, removeSportDraft(toSportsDraft(server), 'tennis'))).toEqual(['tennis']);
  });

  it('un sport AJOUTÉ puis retiré avant enregistrement ne part dans aucune des deux listes', () => {
    // Il n'existe pas côté serveur : il n'y a rien à créer, et rien à supprimer.
    const server = [PADEL_CS];
    const added = addSportDraft(toSportsDraft(server), 'squash');
    const backOut = removeSportDraft(added, 'squash');

    expect(buildSportsBatchBody(server, backOut)).toEqual([]);
    expect(buildSportsRemovedIds(server, backOut)).toEqual([]);
    expect(sportsDirty(server, backOut)).toBe(false);
  });

  it('sportsDirty est vrai après un retrait', () => {
    const server = [PADEL_CS, TENNIS_CS];
    expect(sportsDirty(server, removeSportDraft(toSportsDraft(server), 'tennis'))).toBe(true);
  });

  it('sportBlockersLabel nomme ce qui retient, au pluriel, et rend null si rien ne retient', () => {
    expect(sportBlockersLabel({ resources: 0, tournaments: 0, events: 0, series: 0 })).toBeNull();
    expect(sportBlockersLabel({ resources: 1, tournaments: 0, events: 0, series: 0 })).toBe('1 terrain');
    expect(sportBlockersLabel({ resources: 2, tournaments: 1, events: 0, series: 0 })).toBe('2 terrains, 1 tournoi');
    expect(sportBlockersLabel({ resources: 0, tournaments: 0, events: 3, series: 2 })).toBe('3 events, 2 séries');
  });
});

describe('buildUpdateBody — champs de personnalisation', () => {
  it('transporte ambiance, police et baseline', () => {
    const body = buildUpdateBody({ ...CLUB, backgroundTint: 'neige', titleFont: 'classique', tagline: 'Le padel autrement' });
    expect(body.backgroundTint).toBe('neige');
    expect(body.titleFont).toBe('classique');
    expect(body.tagline).toBe('Le padel autrement');
  });

  // Sans cela le champ serait éditable mais jamais enregistré : isDirty le manquerait
  // et la barre d'enregistrement ne s'activerait même pas.
  it('isDirty détecte un changement d’ambiance, de police ou de baseline', () => {
    expect(isDirty(CLUB, { ...CLUB, backgroundTint: 'terre' })).toBe(true);
    expect(isDirty(CLUB, { ...CLUB, titleFont: 'neon' })).toBe(true);
    expect(isDirty(CLUB, { ...CLUB, tagline: 'Nouveau' })).toBe(true);
  });

  it('baseline absente -> null (et non undefined, qui serait ignoré côté service)', () => {
    expect(buildUpdateBody({ ...CLUB, tagline: null }).tagline).toBeNull();
  });
});

describe('pré-inscriptions — email au club', () => {
  it("buildUpdateBody porte preRegistrationEmail (sinon l'interrupteur ne s'enregistre jamais)", () => {
    expect(buildUpdateBody({ ...CLUB, preRegistrationEmail: true }).preRegistrationEmail).toBe(true);
    expect(buildUpdateBody({ ...CLUB }).preRegistrationEmail).toBe(false);
  });

  it('le basculer rend le brouillon « modifié »', () => {
    expect(isDirty(CLUB, { ...CLUB, preRegistrationEmail: true })).toBe(true);
  });
});
