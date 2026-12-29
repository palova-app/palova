import { planHistory, levelTrail, withGuests, guestSlot, OWNER_SLOT, SHOWCASE_SLOT } from '../historyPlan';
import { RECORD_WINDOW_DAYS } from '../../match/matchWindow';
import { validateMatchSets } from '../../rating/score';
import { CONFIRM_WINDOW_HOURS } from '../../match/match.service';

const PLAN = planHistory(88);

describe('planHistory', () => {
  it('produit les trois familles', () => {
    expect(PLAN.filter((e) => e.family === 'PLAYED').length).toBe(150);
    expect(PLAN.filter((e) => e.family === 'TO_RECORD').length).toBe(3);
    expect(PLAN.filter((e) => e.family === 'TO_CONFIRM').length).toBe(2);
  });

  it('met QUATRE joueurs distincts sur chaque entrée', () => {
    // ⚠️ `listToRecord` exige `participants.length === 4` : une partie à 3 ne remonte jamais,
    // et la carte reste muette sans que rien ne l'explique.
    for (const e of PLAN) {
      expect(e.players).toHaveLength(4);
      expect(new Set(e.players).size).toBe(4);
    }
  });

  it('pose « à saisir » et « à confirmer » DANS la fenêtre de saisie', () => {
    // ⚠️ Le raccord : la fenêtre vient du même module que `listToRecord`. Une partie posée à
    // J−8 n'apparaîtrait sur aucune carte.
    for (const e of PLAN.filter((x) => x.family !== 'PLAYED')) {
      expect(e.daysAgo).toBeGreaterThanOrEqual(1);
      expect(e.daysAgo).toBeLessThan(RECORD_WINDOW_DAYS);
    }
  });

  it('étale l’historique joué de J−1 à J−140', () => {
    // ⚠️ Il s'arrêtait à J−8 : la semaine écoulée du planning n'était qu'une file de
    // réservations à UN joueur, sans le moindre score. C'est l'écran que le prospect ouvre
    // en cliquant « ‹ ».
    const joues = PLAN.filter((x) => x.family === 'PLAYED');
    for (const e of joues) {
      expect(e.daysAgo).toBeGreaterThanOrEqual(1);
      expect(e.daysAgo).toBeLessThanOrEqual(140);
    }
    expect(Math.min(...joues.map((e) => e.daysAgo))).toBe(1);
    expect(Math.max(...joues.map((e) => e.daysAgo))).toBe(140);
  });

  it('porte un score sur TOUT match joué de la fenêtre de saisie', () => {
    // ⚠️ Ce qui distingue un match JOUÉ d'un « à saisir » n'est pas sa date mais son SCORE :
    // `listToRecord` ne retient que les parties ouvertes passées SANS `Match`. C'est la règle
    // réelle, et c'est elle qui autorise l'historique à descendre dans la fenêtre.
    for (const e of PLAN.filter((x) => x.family === 'PLAYED' && x.daysAgo < RECORD_WINDOW_DAYS)) {
      expect(e.sets.length).toBeGreaterThan(0);
      expect(e.winner).toBeDefined();
    }
  });

  it('ne pose jamais deux entrées sur le MÊME terrain au MÊME créneau', () => {
    // ⚠️ `populate` écrit l'historique SANS rien vérifier : c'est la grille d'occupation qui
    // s'écarte de lui, jamais l'inverse. Deux entrées sur la même case donneraient deux
    // réservations superposées dans le planning du club — et l'historique est maintenant assez
    // dense (150 entrées sur 140 jours) pour que ça arrive tout seul au prochain réglage.
    const cases = PLAN.map((e) => `${e.daysAgo}:${e.hour}:${e.courtIndex}`);
    expect(new Set(cases).size).toBe(PLAN.length);
  });

  it('porte les trois familles sur le gérant ET sur le joueur vitrine', () => {
    // ⚠️ Le prospect navigue sans compte : ces surfaces sont par joueur. Si une seule des deux
    // adresses les portait, la démonstration ne marcherait qu'à moitié.
    for (const family of ['PLAYED', 'TO_RECORD', 'TO_CONFIRM'] as const) {
      const fam = PLAN.filter((e) => e.family === family);
      expect(fam.some((e) => e.players.includes(OWNER_SLOT))).toBe(true);
      expect(fam.some((e) => e.players.includes(SHOWCASE_SLOT))).toBe(true);
    }
  });

  it('sert « à saisir » sur des PARTIES OUVERTES remplies', () => {
    for (const e of PLAN.filter((x) => x.family === 'TO_RECORD')) {
      expect(e.visibility).toBe('PUBLIC');
      expect(e.sets).toEqual([]);
    }
  });

  it('fait saisir « à confirmer » par un TIERS, pas par nos deux comptes', () => {
    // Sinon leur propre MatchPlayer serait CONFIRMED et la carte resterait vide pour eux.
    for (const e of PLAN.filter((x) => x.family === 'TO_CONFIRM')) {
      expect(e.visibility).toBe('PUBLIC');
      const author = e.players[e.authorIndex!];
      expect(author).not.toBe(OWNER_SLOT);
      expect(author).not.toBe(SHOWCASE_SLOT);
    }
  });

  it('ne produit que des scores que le serveur accepterait', () => {
    // ⚠️ Un score forgé produit un niveau NaN, que Postgres accepte et qui classe au-dessus de
    // tout le monde. Le seed passe par la même porte que la saisie joueur.
    for (const e of PLAN.filter((x) => x.family !== 'TO_RECORD')) {
      expect(() => validateMatchSets(e.sets)).not.toThrow();
    }
  });

  it('concentre les matchs sur un noyau d’actifs', () => {
    // 60 matchs × 4 places réparties sur 88 membres ne donneraient à personne une fiche
    // fournie. Un vrai club a un noyau.
    const joues = PLAN.filter((e) => e.family === 'PLAYED').flatMap((e) => e.players);
    const distincts = new Set(joues.filter((p) => p >= 0));
    expect(distincts.size).toBeLessThanOrEqual(Math.ceil(88 / 3));
  });

  it('est déterministe (deux appels, même plan)', () => {
    expect(planHistory(88)).toEqual(PLAN);
  });
});

describe('levelTrail', () => {
  // Niveaux du même ordre que ceux du décor (les 30 classés y vont de 4,5 à 7).
  const FINAL = (slot: number) => (slot === OWNER_SLOT ? 5 : 4.5 + (slot % 6) * 0.5);
  const trail = levelTrail(PLAN, FINAL);
  const key = (i: number, slot: number) => `${i}:${slot}`;

  /** Les entrées PLAYED d'un slot, de la plus ANCIENNE à la plus récente. */
  const matchsDe = (slot: number) => PLAN
    .map((e, i) => ({ e, i }))
    .filter((x) => x.e.family === 'PLAYED' && x.e.players.includes(slot))
    .sort((a, b) => b.e.daysAgo - a.e.daysAgo);

  it('fait ATTERRIR chaque joueur sur le niveau que porte sa fiche', () => {
    // ⚠️ C'est l'invariant central : la trajectoire est construite À REBOURS depuis le niveau
    // affiché. Sans ça, la courbe d'un joueur finirait ailleurs que son propre niveau — une
    // contradiction visible sur le même écran.
    for (const slot of [OWNER_SLOT, SHOWCASE_SLOT, 3, 7]) {
      const ms = matchsDe(slot);
      expect(ms.length).toBeGreaterThan(0);
      const dernier = ms[ms.length - 1];
      expect(trail.get(key(dernier.i, slot))!.after).toBeCloseTo(FINAL(slot), 5);
    }
  });

  it('enchaîne sans trou : le niveau d’arrivée d’un match est celui de départ du suivant', () => {
    for (const slot of [SHOWCASE_SLOT, 5]) {
      const ms = matchsDe(slot);
      for (let n = 1; n < ms.length; n++) {
        expect(trail.get(key(ms[n].i, slot))!.before)
          .toBeCloseTo(trail.get(key(ms[n - 1].i, slot))!.after, 5);
      }
    }
  });

  it('monte quand on gagne, descend quand on perd', () => {
    for (const { e, i } of PLAN.map((e, i) => ({ e, i })).filter((x) => x.e.family === 'PLAYED')) {
      for (const slot of e.players) {
        const t = trail.get(key(i, slot))!;
        const gagne = (e.players.indexOf(slot) < 2 ? 1 : 2) === e.winner;
        expect(gagne ? t.after > t.before : t.after < t.before).toBe(true);
      }
    }
  });

  it('n’atteint JAMAIS le plancher avec des niveaux comme ceux du décor', () => {
    // ⚠️ Ce test est ce qui empêche l'exception « sauf au plancher » de devenir la règle : si un
    // jour le décor allongeait l'historique ou baissait les niveaux au point d'aplatir des
    // trajectoires, « monte quand on gagne » deviendrait faux sans que rien ne le signale.
    for (const v of trail.values()) expect(v.before).toBeGreaterThan(1);
  });

  it('s’aplatit au plancher plutôt que de passer sous l’échelle', () => {
    // Cas limite volontaire : tout le club à 1,2, donc le plancher mord au bout de 4 matchs.
    const bas = levelTrail(PLAN, () => 1.2);
    for (const v of bas.values()) {
      expect(v.before).toBeGreaterThanOrEqual(1);
      expect(v.after).toBeGreaterThanOrEqual(1);
    }
    // Et il mord vraiment — sinon ce test ne prouverait rien.
    expect([...bas.values()].some((v) => v.before === 1)).toBe(true);
  });

  it('ne pose RIEN sur les familles qui n’ont pas de niveau appliqué', () => {
    // ⚠️ TO_RECORD n'a pas de match du tout, TO_CONFIRM en a un mais PENDING : `finalize` ne
    // pose les niveaux qu'à la confirmation, le décor doit dire la même chose.
    for (const { e, i } of PLAN.map((e, i) => ({ e, i })).filter((x) => x.e.family !== 'PLAYED')) {
      for (const slot of e.players) expect(trail.get(key(i, slot))).toBeUndefined();
    }
  });

  it('ne descend jamais sous le plancher de l’échelle', () => {
    // Un joueur très actif reculerait sinon jusqu'à un niveau négatif au fond de l'historique.
    for (const v of trail.values()) {
      expect(v.before).toBeGreaterThanOrEqual(1);
      expect(v.after).toBeGreaterThanOrEqual(1);
    }
  });

  it('ne fait pas une ligne droite — les pas varient', () => {
    // ⚠️ À pas constant, la courbe de progression de la fiche joueur est une droite parfaite et
    // chaque match affiche le même delta. Un vrai Glicko bouge de façon irrégulière.
    const pas = new Set([...trail.values()].map((v) => Math.abs(Math.round((v.after - v.before) * 100))));
    expect(pas.size).toBeGreaterThanOrEqual(3);
  });

  it('reste sur un centième — arrondir au dixième aplatirait les petits pas', () => {
    for (const v of trail.values()) {
      expect(Math.round(v.before * 100) / 100).toBeCloseTo(v.before, 9);
      expect(Math.round(v.after * 100) / 100).toBeCloseTo(v.after, 9);
    }
  });
});

describe('bilan des deux comptes de démonstration', () => {
  const PLAYED = PLAN.filter((e) => e.family === 'PLAYED');
  const bilan = (slot: number) => {
    const m = PLAYED.filter((e) => e.players.includes(slot));
    const v = m.filter((e) => (e.players.indexOf(slot) < 2 ? 1 : 2) === e.winner).length;
    return { joues: m.length, victoires: v, taux: v / m.length };
  };

  // ⚠️ Les DEUX comptes, pas seulement le joueur vitrine : `playersFor` les met tous deux en
  // tête (donc en équipe 1) et tous les scores font gagner l'équipe 1. Un premier correctif
  // échangeait les paires en `i % 3`, exactement la période qui décide si le gérant joue —
  // il restait donc à 100 % de victoires, le défaut simplement déplacé d'un compte à l'autre.
  it.each([['joueur vitrine', SHOWCASE_SLOT], ['gérant', OWNER_SLOT]])(
    'le %s gagne souvent, mais perd aussi', (_nom, slot) => {
      const b = bilan(slot as number);
      expect(b.joues).toBeGreaterThan(10);
      expect(b.taux).toBeGreaterThan(0.5);   // c'est un bon joueur…
      expect(b.taux).toBeLessThan(0.8);      // …pas un imbattable, ce qui ne trompe personne
    },
  );

  it('ne répète pas deux scores en boucle', () => {
    // Sur 35 matchs affichés, la fiche joueur montrait « 6 6 / 3 4 » et « 7 3 10 / 5 6 8 » en
    // alternance : un club qui fait défiler l'historique le voit tout de suite.
    const distincts = new Set(PLAYED.map((e) => JSON.stringify(e.sets)));
    expect(distincts.size).toBeGreaterThanOrEqual(6);
  });

  it('ne fait pas jouer nos deux comptes tous les deux jours', () => {
    // ⚠️ 150 entrées : à une sur deux, le joueur vitrine en jouerait 75 sur 140 jours. Sa
    // fiche est la première qu'on ouvre pendant la démonstration — un rythme que personne ne
    // tient la décrédibilise aussi sûrement qu'un taux de victoire de 97 %.
    for (const slot of [SHOWCASE_SLOT, OWNER_SLOT]) {
      expect(PLAYED.filter((e) => e.players.includes(slot)).length).toBeLessThanOrEqual(55);
    }
  });

  it('ne met pas le gérant et le joueur vitrine TOUJOURS dans le même match', () => {
    // ⚠️ Les deux comptes sont choisis par un reste modulo 3. Un même reste les ferait jouer
    // ensemble à CHAQUE fois : deux fiches jumelles, et aucun des deux n'aurait d'adversaire
    // ni de partenaire propre à montrer.
    const ensemble = PLAYED.filter(
      (e) => e.players.includes(OWNER_SLOT) && e.players.includes(SHOWCASE_SLOT),
    ).length;
    const duVitrine = PLAYED.filter((e) => e.players.includes(SHOWCASE_SLOT)).length;
    expect(ensemble).toBeLessThan(duVitrine / 2);
  });
});

// ⚠️ Même raccord que celui de RECORD_WINDOW_DAYS : une échéance posée au-delà de la fenêtre
// est un mensonge à l'écran (« il vous reste 2 jours » sur un système qui en donne un), et une
// échéance passée éteint la carte au premier tick du cron.
describe('le décor tient dans la fenêtre de confirmation', () => {
  it('toutes les échéances « à confirmer » sont devant nous et sous la fenêtre', () => {
    const rows = planHistory(88).filter((e) => e.family === 'TO_CONFIRM');
    expect(rows.length).toBeGreaterThan(0);
    for (const e of rows) {
      expect(e.deadlineInHours).toBeGreaterThan(0);
      expect(e.deadlineInHours!).toBeLessThanOrEqual(CONFIRM_WINDOW_HOURS);
    }
  });

  it('tous les scores du décor passent la règle de validation', () => {
    for (const e of planHistory(88)) {
      if (e.sets.length) expect(() => validateMatchSets(e.sets)).not.toThrow();
    }
  });
});

describe('withGuests — les comptes donnés aux clubs démarchés', () => {
  const plan = planHistory(88);
  const slotsOf = (p: typeof plan, s: number) => p.filter((e) => e.players.includes(s));

  it('sans invité, le plan est rendu tel quel', () => {
    expect(withGuests(plan, 0)).toBe(plan);
  });

  it('ne déplace AUCUNE case : mêmes jours, heures, terrains, familles', () => {
    const g = withGuests(plan, 2);
    expect(g.map(({ daysAgo, hour, courtIndex, family }) => ({ daysAgo, hour, courtIndex, family })))
      .toEqual(plan.map(({ daysAgo, hour, courtIndex, family }) => ({ daysAgo, hour, courtIndex, family })));
  });

  it('ne touche jamais aux fiches du gérant ni du joueur vitrine', () => {
    const g = withGuests(plan, 4);
    expect(slotsOf(g, OWNER_SLOT).length).toBe(slotsOf(plan, OWNER_SLOT).length);
    expect(slotsOf(g, SHOWCASE_SLOT).length).toBe(slotsOf(plan, SHOWCASE_SLOT).length);
  });

  it.each([1, 2])('chacun des %i invités a un vrai historique, gagné ET perdu', (n) => {
    const g = withGuests(plan, n);
    for (let j = 0; j < n; j++) {
      const played = slotsOf(g, guestSlot(j)).filter((e) => e.family === 'PLAYED');
      expect(played.length).toBeGreaterThanOrEqual(10);
      expect(played.length).toBeLessThanOrEqual(30);
      const won = played.filter((e) => (e.players.indexOf(guestSlot(j)) < 2 ? 1 : 2) === e.winner).length;
      expect(won).toBeGreaterThan(0);
      expect(won).toBeLessThan(played.length);
    }
  });

  it('un invité seul a des scores à saisir ET à confirmer, jamais comme auteur', () => {
    const g = withGuests(plan, 1);
    const mine = slotsOf(g, guestSlot(0));
    expect(mine.some((e) => e.family === 'TO_RECORD')).toBe(true);
    const toConfirm = mine.filter((e) => e.family === 'TO_CONFIRM');
    expect(toConfirm.length).toBeGreaterThan(0);
    for (const e of toConfirm) expect(e.players[e.authorIndex!]).not.toBe(guestSlot(0));
  });

  it('jamais deux fois le même joueur dans une entrée', () => {
    for (const e of withGuests(plan, 4)) expect(new Set(e.players).size).toBe(4);
  });
});
