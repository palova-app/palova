import { splitSharesCents, payableCents, nominalShareCents, shareDivisor } from '../matchShares';

const org = { isOrganizer: true };
const joueur = { isOrganizer: false };

describe('splitSharesCents', () => {
  describe('partie ouverte (part gelée sur la capacité)', () => {
    const gele = (n: number) =>
      splitSharesCents([org, ...Array(n - 1).fill(joueur)], 2500, { frozen: true, capacity: 4 });

    it('organisateur seul : il doit le terrain entier', () => {
      expect(gele(1)).toEqual([2500]);
    });

    it('un joueur rejoint : sa part est le quart, l’organisateur absorbe le reste', () => {
      expect(gele(2)).toEqual([1875, 625]);
    });

    it('deux joueurs rejoignent : leurs parts ne bougent pas', () => {
      expect(gele(3)).toEqual([1250, 625, 625]);
    });

    it('partie complète : tout le monde au quart', () => {
      expect(gele(4)).toEqual([625, 625, 625, 625]);
    });

    it('la part d’un joueur est la MÊME quel que soit le nombre de présents', () => {
      const parts = [gele(2)[1], gele(3)[1], gele(4)[1]];
      expect(new Set(parts).size).toBe(1);
    });

    it('l’organisateur absorbe l’arrondi (20 € sur 3 places)', () => {
      // 2000 / 3 = 666,66… → 666 par joueur, 668 pour l'organisateur.
      expect(splitSharesCents([org, joueur, joueur], 2000, { frozen: true, capacity: 3 }))
        .toEqual([668, 666, 666]);
    });

    it('la part de l’organisateur ne devient jamais négative à capacité pleine', () => {
      expect(gele(4)[0]).toBeGreaterThanOrEqual(0);
    });
  });

  describe('réservation privée (partage entre présents) — comportement historique', () => {
    it('deux amis sur un padel double partagent en deux, pas en quatre', () => {
      expect(splitSharesCents([org, joueur], 2500, { frozen: false, capacity: 4 }))
        .toEqual([1250, 1250]);
    });

    it('l’organisateur garde le reste au centime', () => {
      // 2000 / 3 = 666,66… → 666 aux deux partenaires, 668 à l'organisateur.
      expect(splitSharesCents([org, joueur, joueur], 2000, { frozen: false, capacity: 4 }))
        .toEqual([668, 666, 666]);
    });
  });

  describe('invariant : la somme des parts vaut EXACTEMENT le prix', () => {
    it.each([1, 2, 3, 4])('gelé, %i présent(s)', (n) => {
      const parts = [org, ...Array(n - 1).fill(joueur)];
      const total = splitSharesCents(parts, 2500, { frozen: true, capacity: 4 })
        .reduce((a, b) => a + b, 0);
      expect(total).toBe(2500);
    });

    it.each([2001, 2500, 3333, 999])('partagé, prix %i centimes à 3 présents', (prix) => {
      const total = splitSharesCents([org, joueur, joueur], prix, { frozen: false, capacity: 4 })
        .reduce((a, b) => a + b, 0);
      expect(total).toBe(prix);
    });
  });

  describe('cas dégénérés', () => {
    it('aucun participant : aucune part', () => {
      expect(splitSharesCents([], 2500, { frozen: true, capacity: 4 })).toEqual([]);
    });

    it('aucun organisateur : le premier porte le reste', () => {
      expect(splitSharesCents([joueur, joueur], 2001, { frozen: false, capacity: 4 }))
        .toEqual([1001, 1000]);
    });

    it('capacité nulle ou absurde : on ne divise jamais par zéro', () => {
      expect(splitSharesCents([org], 2500, { frozen: true, capacity: 0 })).toEqual([2500]);
    });
  });
});

describe('nominalShareCents — prix d UNE place, source unique de la division', () => {
  it('divise par les places et TRONQUE (l organisateur absorbe le reste)', () => {
    expect(nominalShareCents(3800, 4)).toBe(950);
    expect(nominalShareCents(2500, 4)).toBe(625);
    // 10,01 € à 3 : 333 et non 334 — arrondir au plus proche ferait dépasser le prix.
    expect(nominalShareCents(1001, 3)).toBe(333);
  });

  it('est EXACTEMENT la part de base de splitSharesCents (pas de jumeau qui dérive)', () => {
    // ⚠️ Le vrai objet du test : les deux doivent tomber sur le même centime, sinon le montant
    // affiché et le montant réclamé divergent au comptoir.
    for (const [prix, places] of [[3800, 4], [2500, 4], [1001, 3], [2000, 2], [999, 7]] as const) {
      const parts = splitSharesCents(
        [{ isOrganizer: true }, { isOrganizer: false }], prix, { frozen: true, capacity: places },
      );
      expect(parts[1]).toBe(nominalShareCents(prix, places));
    }
  });

  it('ne rend jamais NaN ni Infinity sur une capacité absurde', () => {
    expect(nominalShareCents(2500, 0)).toBe(2500);
    expect(nominalShareCents(2500, -3)).toBe(2500);
    expect(nominalShareCents(Number.NaN, 4)).toBe(0);
    expect(nominalShareCents(2500, Number.NaN)).toBe(0);
  });
});

describe('payableCents — plafond au reste dû', () => {
  it('rend la part quand le reste dû est plus grand', () => {
    expect(payableCents(1000, 3000)).toBe(1000);
  });

  it('rend 0 quand le terrain est déjà soldé', () => {
    // L'organisateur a réglé les 40 € : un arrivant ne doit RIEN.
    expect(payableCents(1000, 0)).toBe(0);
  });

  it('rabat sur le reste dû quand il est plus petit que la part', () => {
    expect(payableCents(1000, 400)).toBe(400);
  });

  it('rend 0 sur une part négative (joueur déjà en trop-payé)', () => {
    expect(payableCents(-500, 3000)).toBe(0);
  });

  it('rend 0 sur un reste dû négatif (club en trop-perçu)', () => {
    expect(payableCents(1000, -200)).toBe(0);
  });

  it('rend 0 sur une entrée non finie plutôt que NaN', () => {
    // Un NaN écrit en base passerait les contraintes Postgres et se propagerait.
    expect(payableCents(NaN, 3000)).toBe(0);
    expect(payableCents(1000, NaN)).toBe(0);
  });

  it('arrondit au centime, jamais de fraction de centime', () => {
    expect(payableCents(999.6, 3000)).toBe(1000);
  });
});

describe('loué en entier (simulateur de golf)', () => {
  const parts = [{ isOrganizer: false }, { isOrganizer: true }, { isOrganizer: false }];

  it("l'organisateur porte tout, les autres rien", () => {
    expect(splitSharesCents(parts, 4500, { frozen: false, capacity: 4, whole: true })).toEqual([0, 4500, 0]);
  });

  it('la somme des parts vaut toujours le prix (invariant), gelé ou non', () => {
    for (const frozen of [false, true]) {
      const s = splitSharesCents(parts, 4501, { frozen, capacity: 4, whole: true });
      expect(s.reduce((a, b) => a + b, 0)).toBe(4501);
    }
  });

  it("sans organisateur dans la liste, c'est le premier qui porte (comme en partage)", () => {
    expect(splitSharesCents([{ isOrganizer: false }, { isOrganizer: false }], 3000, { frozen: false, capacity: 4, whole: true })).toEqual([3000, 0]);
  });

  it('whole absent ou faux : rien ne change (non-régression)', () => {
    expect(splitSharesCents(parts, 4000, { frozen: false, capacity: 4 })).toEqual(splitSharesCents(parts, 4000, { frozen: false, capacity: 4, whole: false }));
  });

  it('le diviseur de la part nominale vaut 1 en entier, la capacité sinon', () => {
    expect(shareDivisor(true, 4)).toBe(1);
    expect(shareDivisor(false, 4)).toBe(4);
  });
});
