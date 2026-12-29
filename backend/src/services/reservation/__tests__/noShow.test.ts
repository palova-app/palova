import { noShowChargeable } from '../noShow';

const NOW = new Date('2026-08-24T20:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('noShowChargeable', () => {
  it('un créneau à venir n\'est jamais facturable, même confirmé', () => {
    expect(noShowChargeable(
      { status: 'CONFIRMED', startTime: at('2026-08-24T21:00:00.000Z') }, 24, NOW,
    )).toBe(false);
  });

  it('confirmé et passé : facturable (le cas nominal)', () => {
    expect(noShowChargeable(
      { status: 'CONFIRMED', startTime: at('2026-08-24T18:00:00.000Z') }, 24, NOW,
    )).toBe(true);
  });

  it('en attente de paiement : jamais (une tenue de place n\'est pas une vente)', () => {
    expect(noShowChargeable(
      { status: 'PENDING', startTime: at('2026-08-24T18:00:00.000Z') }, 24, NOW,
    )).toBe(false);
  });

  // ⚠️ Le cœur de la règle : le réflexe du comptoir est de libérer le créneau devant l'absent.
  it('annulée APRÈS la limite : facturable — le joueur n\'avait plus la main', () => {
    expect(noShowChargeable({
      status: 'CANCELLED',
      startTime: at('2026-08-24T18:00:00.000Z'),
      cancelledAt: at('2026-08-24T17:30:00.000Z'), // limite à 24 h → 23/08 18h
    }, 24, NOW)).toBe(true);
  });

  it('annulée AVANT la limite : jamais — le joueur a prévenu dans les temps', () => {
    expect(noShowChargeable({
      status: 'CANCELLED',
      startTime: at('2026-08-24T18:00:00.000Z'),
      cancelledAt: at('2026-08-22T09:00:00.000Z'),
    }, 24, NOW)).toBe(false);
  });

  it('annulation sans date (lignes anciennes) : non, défaut sûr', () => {
    expect(noShowChargeable({
      status: 'CANCELLED', startTime: at('2026-08-24T18:00:00.000Z'), cancelledAt: null,
    }, 24, NOW)).toBe(false);
  });

  it('limite à 0 h : toute annulation avant le début reste dans les temps', () => {
    expect(noShowChargeable({
      status: 'CANCELLED',
      startTime: at('2026-08-24T18:00:00.000Z'),
      cancelledAt: at('2026-08-24T17:59:00.000Z'),
    }, 0, NOW)).toBe(false);
    expect(noShowChargeable({
      status: 'CANCELLED',
      startTime: at('2026-08-24T18:00:00.000Z'),
      cancelledAt: at('2026-08-24T18:30:00.000Z'),
    }, 0, NOW)).toBe(true);
  });

  it('une limite négative est traitée comme 0 (jamais une fenêtre à rallonge)', () => {
    expect(noShowChargeable({
      status: 'CANCELLED',
      startTime: at('2026-08-24T18:00:00.000Z'),
      cancelledAt: at('2026-08-24T17:00:00.000Z'),
    }, -48, NOW)).toBe(false);
  });
});

/**
 * Régression : `listClubReservations` appelle ce module sur CHAQUE réservation de la liste.
 * Une date absente (projection partielle) y levait, et faisait tomber la liste ENTIÈRE du club
 * — pas seulement la ligne fautive. Un module pur ne doit jamais pouvoir faire ça.
 */
describe('noShowChargeable — dates illisibles', () => {
  const cases: [string, unknown][] = [
    ['absente', undefined],
    ['nulle', null],
    ['date invalide', new Date('nope')],
    ['pas une Date', '2026-08-31'],
  ];
  it.each(cases)('ne lève pas et refuse quand startTime est %s', (_label, startTime) => {
    expect(() =>
      noShowChargeable({ status: 'CONFIRMED', startTime } as never, 24),
    ).not.toThrow();
    expect(noShowChargeable({ status: 'CONFIRMED', startTime } as never, 24)).toBe(false);
  });
});
