import { finalizesOnConfirm } from '../matchConfirmation';

describe('finalizesOnConfirm', () => {
  it('une voix ADVERSE tranche', () => {
    expect(finalizesOnConfirm(1, 2)).toBe(true);
    expect(finalizesOnConfirm(2, 1)).toBe(true);
  });

  // ⚠️ Le partenaire de l'auteur n'est pas contradictoire : sa confirmation vaut son accord
  // mais ne peut pas valider un score que son propre camp a saisi.
  it('le partenaire de l auteur ne tranche pas', () => {
    expect(finalizesOnConfirm(1, 1)).toBe(false);
    expect(finalizesOnConfirm(2, 2)).toBe(false);
  });
});
