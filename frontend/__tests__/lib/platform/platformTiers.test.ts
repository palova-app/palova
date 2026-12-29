import { PLATFORM_TIERS, tierFor, tierPriceCents, tierLabel, freeTierMaxMembers } from '@/lib/platform/platformTiers';

describe('freeTierMaxMembers', () => {
  it('renvoie la borne du palier gratuit', () => {
    expect(freeTierMaxMembers()).toBe(50);
  });

  // ⚠️ Le test qui compte : sans lui, une valeur codée en dur passerait aussi. On mute la grille
  // et on exige que la fonction suive — c'est la garantie que l'écran de création et /tarifs ne
  // pourront pas afficher deux seuils différents.
  it('suit la grille si elle change', () => {
    const original = PLATFORM_TIERS[0].maxMembers;
    PLATFORM_TIERS[0].maxMembers = 42;
    try {
      expect(freeTierMaxMembers()).toBe(42);
    } finally {
      PLATFORM_TIERS[0].maxMembers = original;
    }
  });

  it('renvoie null si plus aucun palier n’est gratuit', () => {
    const original = PLATFORM_TIERS[0].monthlyCents;
    PLATFORM_TIERS[0].monthlyCents = 900;
    try {
      expect(freeTierMaxMembers()).toBeNull();
    } finally {
      PLATFORM_TIERS[0].monthlyCents = original;
    }
  });
});

describe('platformTiers (miroir front — garder synchro avec backend/src/services/platformBilling/tiers.ts)', () => {
  it('bornes des paliers', () => {
    expect([0, 50, 51, 150, 151, 400, 401, 800, 801].map(tierFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4]);
  });
  it('prix mensuels et annuels', () => {
    expect(PLATFORM_TIERS.map((t) => t.monthlyCents)).toEqual([0, 2900, 5900, 9900, 14900]);
    expect(tierPriceCents(4, 'year')).toBe(152000);
  });
  it('libellés', () => {
    expect(tierLabel(2)).toBe('151 – 400 membres actifs');
    expect(tierLabel(4)).toBe('801+ membres actifs');
  });
});
