import { SALE_NATURES, saleNature, type SaleNatureInput } from '../saleNature';

/**
 * `saleNature` répond à « d'où vient cet euro ». C'est un module PUR : il ne lit rien, il
 * classe une ligne de paiement déjà chargée.
 *
 * ⚠️ L'ORDRE de décision est la seule chose à protéger ici. Les discriminants sont
 * mutuellement exclusifs dans la base d'aujourd'hui (une inscription tournoi ne porte pas de
 * réservation, une vente de carnet non plus) — sauf `noShow`, qui porte TOUJOURS la
 * réservation qu'on facture. Sans l'ordre, un débit d'absence se compterait en recette de
 * terrain, et le club croirait avoir vendu un créneau qu'il n'a pas vendu.
 */

const base: SaleNatureInput = {
  noShow: false,
  memberPackageId: null,
  subscriptionId: null,
  tournamentRegistrationId: null,
  eventRegistrationId: null,
  reservationType: null,
};

describe('saleNature', () => {
  it('classe une réservation selon son type', () => {
    expect(saleNature({ ...base, reservationType: 'COURT' })).toBe('COURT');
    expect(saleNature({ ...base, reservationType: 'COACHING' })).toBe('COACHING');
    expect(saleNature({ ...base, reservationType: 'TOURNAMENT' })).toBe('TOURNAMENT');
    expect(saleNature({ ...base, reservationType: 'EVENT' })).toBe('EVENT');
  });

  it('distingue la VENTE d’un carnet et celle d’un abonnement', () => {
    expect(saleNature({ ...base, memberPackageId: 'pkg1' })).toBe('PACKAGE_SALE');
    expect(saleNature({ ...base, subscriptionId: 'sub1' })).toBe('SUBSCRIPTION_SALE');
  });

  it('classe les inscriptions tournoi et event', () => {
    expect(saleNature({ ...base, tournamentRegistrationId: 'r1' })).toBe('TOURNAMENT');
    expect(saleNature({ ...base, eventRegistrationId: 'r2' })).toBe('EVENT');
  });

  it('un paiement rattaché à rien tombe dans « Autre »', () => {
    expect(saleNature(base)).toBe('OTHER');
  });

  // ⚠️ LE test de ce module. Un débit d'absence porte la réservation qu'il facture : classé
  // sur le type, il gonflerait la recette de terrain d'un créneau JAMAIS joué.
  it('un débit d’absence l’emporte sur le type de sa réservation', () => {
    expect(saleNature({ ...base, noShow: true, reservationType: 'COURT' })).toBe('NO_SHOW');
    expect(saleNature({ ...base, noShow: true, reservationType: 'COACHING' })).toBe('NO_SHOW');
  });

  // La consommation d'un carnet sur un court EST une recette de terrain (payée d'avance) :
  // `sourcePackageId` n'est volontairement PAS un discriminant, la ligne retombe sur son type.
  it('la consommation d’un carnet garde la nature de ce qu’elle paie', () => {
    expect(saleNature({ ...base, reservationType: 'COURT' })).toBe('COURT');
  });

  it('la vente d’un carnet l’emporte sur une réservation portée par la même ligne', () => {
    expect(saleNature({ ...base, memberPackageId: 'pkg1', reservationType: 'COURT' })).toBe('PACKAGE_SALE');
  });

  it('SALE_NATURES énumère exactement les valeurs que la fonction peut rendre', () => {
    const produced = new Set<string>([
      saleNature({ ...base, noShow: true }),
      saleNature({ ...base, memberPackageId: 'p' }),
      saleNature({ ...base, subscriptionId: 's' }),
      saleNature({ ...base, tournamentRegistrationId: 't' }),
      saleNature({ ...base, eventRegistrationId: 'e' }),
      saleNature({ ...base, reservationType: 'COURT' }),
      saleNature({ ...base, reservationType: 'COACHING' }),
      saleNature(base),
    ]);
    expect([...produced].sort()).toEqual([...SALE_NATURES].sort());
  });
});
