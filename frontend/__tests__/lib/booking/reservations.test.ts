import {
  isPlayerChangeOpen, isCancellationOpen, cancellationPolicyLabel, cancellationCountdownLabel,
  quotaBites, tightQuotaOnly, isReservationOwner, canLeaveReservation, displayedPrice, displayedPriceLabel,
} from '@/lib/booking/reservations';
import { MyReservation } from '@/lib/api';

const NOW = Date.now();
const r = (startInHours: number, cutoff: number, status: MyReservation['status'] = 'CONFIRMED', refund = false): MyReservation => ({
  id: 'r1',
  startTime: new Date(NOW + startInHours * 3_600_000).toISOString(),
  endTime: new Date(NOW + (startInHours + 1) * 3_600_000).toISOString(),
  status,
  totalPrice: '25',
  resource: { id: 'c1', name: 'Court 1', club: { name: 'Club', slug: 'club', timezone: 'Europe/Paris', playerChangeCutoffHours: cutoff, cancellationCutoffHours: cutoff, refundOnCancelWithinCutoff: refund } },
  capacity: 4,
  viewerIsOrganizer: true,
  participants: [],
});

describe('isReservationOwner', () => {
  it('vrai pour le titulaire, faux pour un joueur invité', () => {
    expect(isReservationOwner(r(5, 0))).toBe(true);
    expect(isReservationOwner({ ...r(5, 0), viewerIsOrganizer: false })).toBe(false);
  });

  it('un champ absent dégrade vers « invité », jamais vers « titulaire »', () => {
    // Les fixtures de test et un vieux payload sont castés : c'est ce `=== true` qui protège.
    // Se tromper en invité fait afficher « Quitter » (refusé serveur) ; se tromper en titulaire
    // offrirait « Annuler » sur la réservation de quelqu'un d'autre.
    const sansChamp = { ...r(5, 0) } as Partial<MyReservation>;
    delete sansChamp.viewerIsOrganizer;
    expect(isReservationOwner(sansChamp as MyReservation)).toBe(false);
    expect(isReservationOwner({ ...r(5, 0), viewerIsOrganizer: undefined as never })).toBe(false);
  });

  it('ne se dérive PAS de participants.isOrganizer (autre flag)', () => {
    const invite = {
      ...r(5, 0),
      viewerIsOrganizer: false,
      participants: [{ id: 'p1', userId: 'moi', isOrganizer: true, firstName: 'E', lastName: 'N', avatarUrl: null }],
    };
    expect(isReservationOwner(invite)).toBe(false);
  });
});

describe('canLeaveReservation', () => {
  const invite = (startInHours: number, status: MyReservation['status'] = 'CONFIRMED') =>
    ({ ...r(startInHours, 0, status), viewerIsOrganizer: false });

  it('un invité peut quitter une partie à venir', () => {
    expect(canLeaveReservation(invite(5), NOW)).toBe(true);
  });

  it('le titulaire ne quitte pas — il annule (le serveur refuse son départ)', () => {
    expect(canLeaveReservation(r(5, 0), NOW)).toBe(false);
  });

  it('plus de départ une fois la partie commencée, ni sur une résa annulée', () => {
    expect(canLeaveReservation(invite(-1), NOW)).toBe(false);
    expect(canLeaveReservation(invite(5, 'CANCELLED'), NOW)).toBe(false);
  });

  it('ignore le délai d annulation du club : quitter sa place n est pas annuler le créneau', () => {
    expect(canLeaveReservation({ ...invite(1), resource: { ...invite(1).resource, club: { ...invite(1).resource.club, cancellationCutoffHours: 24 } } }, NOW)).toBe(true);
  });
});

describe('displayedPriceLabel', () => {
  it('formate à la française : virgule décimale, pas de décimales inutiles', () => {
    expect(displayedPriceLabel(r(5, 0))).toBe('25€');
    expect(displayedPriceLabel({ ...r(5, 0), viewerIsOrganizer: false, myShare: 6.25 })).toBe('6,25€');
    expect(displayedPriceLabel({ ...r(5, 0), viewerIsOrganizer: false, myShare: 7.33 })).toBe('7,33€');
    expect(displayedPriceLabel({ ...r(5, 0), viewerIsOrganizer: false, myShare: 12 })).toBe('12€');
  });

  it('ne rend jamais « NaN€ » sur un total illisible', () => {
    expect(displayedPriceLabel({ ...r(5, 0), totalPrice: 'oups' })).toBe('0€');
  });
});

describe('displayedPrice', () => {
  it('le titulaire voit le total', () => {
    expect(displayedPrice({ ...r(5, 0), myShare: 6.25 })).toBe(25);
  });

  it('un invité voit sa part, pas les 25 € du créneau', () => {
    expect(displayedPrice({ ...r(5, 0), viewerIsOrganizer: false, myShare: 6.25 })).toBe(6.25);
  });

  it('sans part connue, retombe sur le total plutôt que d afficher un vide', () => {
    expect(displayedPrice({ ...r(5, 0), viewerIsOrganizer: false, myShare: null })).toBe(25);
    expect(displayedPrice({ ...r(5, 0), viewerIsOrganizer: false })).toBe(25);
  });

  it('une part à 0 € reste 0 € (offerte), pas un repli sur le total', () => {
    expect(displayedPrice({ ...r(5, 0), viewerIsOrganizer: false, myShare: 0 })).toBe(0);
  });
});

describe('isPlayerChangeOpen / isCancellationOpen', () => {
  it('ouvert quand on est avant la clôture', () => {
    expect(isPlayerChangeOpen(r(5, 2), NOW)).toBe(true);
    expect(isCancellationOpen(r(5, 2), NOW)).toBe(true);
  });
  it('fermé une fois la clôture passée', () => {
    expect(isPlayerChangeOpen(r(1, 2), NOW)).toBe(false);
    expect(isCancellationOpen(r(1, 2), NOW)).toBe(false);
  });
  it('cutoff 0 (ou absent) = ouvert jusqu au début', () => {
    expect(isPlayerChangeOpen(r(1, 0), NOW)).toBe(true);
    expect(isPlayerChangeOpen(r(-1, 0), NOW)).toBe(false); // déjà commencé
  });
  it('fermé si la réservation est annulée / non confirmée', () => {
    expect(isPlayerChangeOpen(r(5, 0, 'CANCELLED'), NOW)).toBe(false);
    expect(isCancellationOpen(r(5, 0, 'CANCELLED'), NOW)).toBe(false);
    expect(isPlayerChangeOpen(r(5, 0, 'PENDING'), NOW)).toBe(false);
  });
});

describe('cancellationPolicyLabel', () => {
  it('cutoff 0 → gratuit jusqu au début', () => {
    expect(cancellationPolicyLabel(0, false)).toBe('Annulation gratuite jusqu’au début.');
    expect(cancellationPolicyLabel(0, true)).toBe('Annulation gratuite jusqu’au début.');
  });
  it('cutoff undefined → gratuit jusqu au début', () => {
    expect(cancellationPolicyLabel(undefined, true)).toBe('Annulation gratuite jusqu’au début.');
  });
  it('cutoff > 0 avec remboursement → mention du remboursement', () => {
    const out = cancellationPolicyLabel(24, true);
    expect(out).toContain('Annulation gratuite jusqu’à 24 h avant le début.');
    expect(out).toContain('Remboursement si vous annulez à temps.');
  });
  it('cutoff > 0 sans remboursement → mention aucun remboursement', () => {
    const out = cancellationPolicyLabel(24, false);
    expect(out).toContain('Annulation gratuite jusqu’à 24 h avant le début.');
    expect(out).toContain('Aucun remboursement passé ce délai.');
  });
});

describe('cancellationCountdownLabel', () => {
  // Le libellé affiche une date absolue : horloge et créneaux figés, sinon l'assertion
  // dépendrait du moment où la suite tourne.
  const FIXED_NOW = Date.parse('2026-07-29T13:00:00.000Z'); // 15h00 à Paris
  const at = (startIso: string, cutoff: number, refund = false, tz = 'Europe/Paris'): MyReservation => {
    const base = r(5, cutoff, 'CONFIRMED', refund);
    return {
      ...base,
      startTime: startIso,
      resource: { ...base.resource, club: { ...base.resource.club, timezone: tz } },
    };
  };

  it('en heures : arrondi supérieur, avec la date et l heure limites, sans mention de remboursement par défaut', () => {
    expect(cancellationCountdownLabel(at('2026-07-29T18:00:00.000Z', 2), FIXED_NOW))
      .toBe('Il vous reste 3 h pour annuler, jusqu’au mer. 29 juil. à 18h00.');
  });

  it('mentionne le remboursement quand le club le pratique', () => {
    expect(cancellationCountdownLabel(at('2026-07-29T18:00:00.000Z', 2, true), FIXED_NOW))
      .toBe('Il vous reste 3 h pour annuler, jusqu’au mer. 29 juil. à 18h00 (avec remboursement).');
  });

  it('en minutes sous 1 h restante', () => {
    expect(cancellationCountdownLabel(at('2026-07-29T15:00:00.000Z', 1.5), FIXED_NOW))
      .toBe('Il vous reste 30 min pour annuler, jusqu’au mer. 29 juil. à 15h30.');
  });

  it('en jours à partir de 48 h restantes', () => {
    expect(cancellationCountdownLabel(at('2026-08-03T15:00:00.000Z', 2), FIXED_NOW))
      .toBe('Il vous reste 5 j pour annuler, jusqu’au lun. 3 août à 15h00.');
  });

  it('cutoff 0/absent : compte à rebours jusqu au début lui-même', () => {
    expect(cancellationCountdownLabel(at('2026-07-29T16:00:00.000Z', 0), FIXED_NOW))
      .toBe('Il vous reste 3 h pour annuler, jusqu’au mer. 29 juil. à 18h00.');
  });

  it('la date limite est exprimée dans le fuseau du club, pas celui du navigateur', () => {
    expect(cancellationCountdownLabel(at('2026-07-29T18:00:00.000Z', 2, false, 'America/New_York'), FIXED_NOW))
      .toBe('Il vous reste 3 h pour annuler, jusqu’au mer. 29 juil. à 12h00.');
  });

  it('null une fois la limite dépassée', () => {
    expect(cancellationCountdownLabel(r(1, 2), NOW)).toBeNull();
  });
});

describe('quotaBites', () => {
  it('false sans statut ou sans compteur pour la classe du créneau', () => {
    expect(quotaBites(null, false)).toBe(false);
    expect(quotaBites(undefined, true)).toBe(false);
    expect(quotaBites({ model: 'WEEKLY', peak: { used: 4, limit: 5 }, offPeak: null }, true)).toBe(false);
  });

  it('true quand il reste ≤ 1 réservation possible pour la classe du créneau', () => {
    expect(quotaBites({ model: 'WEEKLY', peak: { used: 4, limit: 5 }, offPeak: null }, false)).toBe(true);   // reste 1
    expect(quotaBites({ model: 'UPCOMING', peak: { used: 5, limit: 5 }, offPeak: null }, false)).toBe(true); // plafond atteint
    expect(quotaBites({ model: 'WEEKLY', peak: null, offPeak: { used: 2, limit: 3 } }, true)).toBe(true);
  });

  it('false quand il reste ≥ 2 réservations', () => {
    expect(quotaBites({ model: 'WEEKLY', peak: { used: 1, limit: 5 }, offPeak: null }, false)).toBe(false);
    expect(quotaBites({ model: 'WEEKLY', peak: null, offPeak: { used: 0, limit: 2 } }, true)).toBe(false);
  });
});

describe('tightQuotaOnly (affichages permanents : ne garder que les classes qui mordent)', () => {
  it('null sans statut', () => {
    expect(tightQuotaOnly(null)).toBeNull();
    expect(tightQuotaOnly(undefined)).toBeNull();
  });

  it('null quand les deux classes sont confortables (reste ≥ 2) — plus de bruit 0/10', () => {
    expect(tightQuotaOnly({ model: 'WEEKLY', peak: { used: 15, limit: 100 }, offPeak: { used: 0, limit: 67 } })).toBeNull();
  });

  it('ne garde que la classe tendue, met l autre à null', () => {
    expect(tightQuotaOnly({ model: 'WEEKLY', peak: { used: 5, limit: 5 }, offPeak: { used: 0, limit: 10 } }))
      .toEqual({ model: 'WEEKLY', peak: { used: 5, limit: 5 }, offPeak: null }); // pleines au plafond, creuses confortables
    expect(tightQuotaOnly({ model: 'UPCOMING', peak: { used: 0, limit: 4 }, offPeak: { used: 2, limit: 3 } }))
      .toEqual({ model: 'UPCOMING', peak: null, offPeak: { used: 2, limit: 3 } }); // creuses reste 1
  });

  it('garde les deux quand les deux mordent', () => {
    const s = { model: 'WEEKLY' as const, peak: { used: 4, limit: 5 }, offPeak: { used: 3, limit: 3 } };
    expect(tightQuotaOnly(s)).toEqual(s);
  });

  it('une classe illimitée (null) n est jamais tendue', () => {
    expect(tightQuotaOnly({ model: 'WEEKLY', peak: { used: 4, limit: 5 }, offPeak: null }))
      .toEqual({ model: 'WEEKLY', peak: { used: 4, limit: 5 }, offPeak: null });
  });

  it('seuil : reste 1 → tendue, reste 2 → masquée', () => {
    expect(tightQuotaOnly({ model: 'WEEKLY', peak: { used: 4, limit: 5 }, offPeak: null })).not.toBeNull(); // reste 1
    expect(tightQuotaOnly({ model: 'WEEKLY', peak: { used: 3, limit: 5 }, offPeak: null })).toBeNull();      // reste 2
  });
});
