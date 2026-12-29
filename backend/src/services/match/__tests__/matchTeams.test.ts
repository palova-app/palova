import {
  effectiveTeams, applyTeams, assertOpenMatchGender, assertRosterGender,
  admitToGenderedMatch, assertMixedTeams,
} from '../matchTeams';

const p = (team: number | null, slot: number | null = null) => ({ team, slot });

describe('effectiveTeams', () => {
  it('remplit les null côté 1 puis côté 2 dans l\'ordre (double, 4 joueurs)', () => {
    const out = effectiveTeams([p(null), p(null), p(null), p(null)], 4);
    expect(out.map((x) => x.team)).toEqual([1, 1, 2, 2]);
  });

  it('honore les team explicites et complète les null (double)', () => {
    // A=2 explicite, B=null, C=null, D=null → A:2 ; puis remplissage 1,1,2
    const out = effectiveTeams([p(2), p(null), p(null), p(null)], 4);
    expect(out.map((x) => x.team)).toEqual([2, 1, 1, 2]);
  });

  it('clampe un côté sur-rempli et bascule le surplus (double)', () => {
    // trois joueurs demandent le côté 1 : le 3e est repoussé côté 2
    const out = effectiveTeams([p(1), p(1), p(1), p(2)], 4);
    expect(out.map((x) => x.team)).toEqual([1, 1, 2, 2]);
  });

  it('gère le single (2 joueurs, un par côté)', () => {
    const out = effectiveTeams([p(null), p(null)], 2);
    expect(out.map((x) => x.team)).toEqual([1, 2]);
  });

  it('préserve l\'ordre d\'entrée et propage les autres champs', () => {
    const out = effectiveTeams([{ team: null, userId: 'a' }, { team: null, userId: 'b' }], 4);
    expect(out).toEqual([
      { team: 1, slot: 0, userId: 'a' },
      { team: 1, slot: 1, userId: 'b' },
    ]);
  });

  describe('slot (place G/D au sein de l\'équipe)', () => {
    it('honore les slots explicites valides (double, 2 par côté)', () => {
      // Côté 1 : a slot 1 (D), b slot 0 (G) — ordre inverse de joinedAt.
      const out = effectiveTeams([
        { team: 1, slot: 1, userId: 'a' },
        { team: 1, slot: 0, userId: 'b' },
      ], 4);
      expect(out).toEqual([
        { team: 1, slot: 1, userId: 'a' },
        { team: 1, slot: 0, userId: 'b' },
      ]);
    });

    it('ignore un slot hors plage et le fait combler par le remplissage ascendant', () => {
      // half=2 (double) : slot 5 est invalide → traité comme non assigné.
      const out = effectiveTeams([
        { team: 1, slot: 5, userId: 'a' },
        { team: 1, slot: 0, userId: 'b' },
      ], 4);
      // b a pris slot 0 explicitement ; a (invalide) se rabat sur le slot libre restant (1).
      expect(out).toEqual([
        { team: 1, slot: 1, userId: 'a' },
        { team: 1, slot: 0, userId: 'b' },
      ]);
    });

    it('collision de slot : le premier arrivé (ordre du tableau) gagne, le second est replacé', () => {
      const out = effectiveTeams([
        { team: 1, slot: 0, userId: 'a' },
        { team: 1, slot: 0, userId: 'b' },
      ], 4);
      expect(out[0]).toEqual({ team: 1, slot: 0, userId: 'a' });
      expect(out[1]).toEqual({ team: 1, slot: 1, userId: 'b' }); // rabattu sur le slot libre restant
    });

    it('slots null : remplissage ascendant dans l\'ordre d\'entrée, par équipe', () => {
      const out = effectiveTeams([
        { team: null, slot: null, userId: 'a' },
        { team: null, slot: null, userId: 'b' },
        { team: null, slot: null, userId: 'c' },
        { team: null, slot: null, userId: 'd' },
      ], 4);
      // team : 1,1,2,2 (remplissage habituel) ; slot : 0,1 par équipe dans l'ordre d'entrée.
      expect(out).toEqual([
        { team: 1, slot: 0, userId: 'a' },
        { team: 1, slot: 1, userId: 'b' },
        { team: 2, slot: 0, userId: 'c' },
        { team: 2, slot: 1, userId: 'd' },
      ]);
    });

    it('régression : un joueur seul avec team:1, slot:1 reste en D (slot:1)', () => {
      const out = effectiveTeams([{ team: 1, slot: 1, userId: 'a' }], 4);
      expect(out).toEqual([{ team: 1, slot: 1, userId: 'a' }]);
    });
  });
});

describe('applyTeams', () => {
  // Fake tx minimal : applyTeams n'appelle que findMany + update sur reservationParticipant.
  const fakeTx = (parts: Array<{ id: string; userId: string }>) => ({
    reservationParticipant: {
      findMany: jest.fn().mockResolvedValue(parts),
      update: jest.fn().mockResolvedValue({}),
    },
  });

  const parts = [
    { id: 'p1', userId: 'user-1' },
    { id: 'p2', userId: 'user-2' },
  ];

  it('persiste team seul quand slotsByUserId est omis (comportement inchangé)', async () => {
    const tx = fakeTx(parts);
    await applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 2 }, 4);

    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { team: 1 } });
    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p2' }, data: { team: 2 } });
  });

  it('persiste team + slot quand slotsByUserId est fourni', async () => {
    const tx = fakeTx(parts);
    await applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 1 }, 4, { 'user-1': 1, 'user-2': 0 });

    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { team: 1, slot: 1 } });
    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p2' }, data: { team: 1, slot: 0 } });
  });

  it('TEAM_INVALID si un slot est manquant', async () => {
    const tx = fakeTx(parts);
    await expect(
      applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 1 }, 4, { 'user-1': 0 }),
    ).rejects.toThrow('TEAM_INVALID');
  });

  it('TEAM_INVALID si un slot est hors plage', async () => {
    const tx = fakeTx(parts);
    await expect(
      applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 1 }, 4, { 'user-1': 0, 'user-2': 5 }),
    ).rejects.toThrow('TEAM_INVALID');
  });

  it('TEAM_SLOT_TAKEN si deux joueurs de la même équipe demandent le même slot', async () => {
    const tx = fakeTx(parts);
    await expect(
      applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 1 }, 4, { 'user-1': 0, 'user-2': 0 }),
    ).rejects.toThrow('TEAM_SLOT_TAKEN');
  });

  it('même slot mais équipes différentes : autorisé (pas de collision)', async () => {
    const tx = fakeTx(parts);
    await applyTeams(tx as any, 'res-1', { 'user-1': 1, 'user-2': 2 }, 4, { 'user-1': 0, 'user-2': 0 });

    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { team: 1, slot: 0 } });
    expect(tx.reservationParticipant.update).toHaveBeenCalledWith({ where: { id: 'p2' }, data: { team: 2, slot: 0 } });
  });
});

describe('assertOpenMatchGender (join unitaire)', () => {
  it('null = aucune contrainte', () => {
    expect(() => assertOpenMatchGender(null, null, 3)).not.toThrow();
  });
  it('WOMEN : femme OK, homme refusé, sexe manquant refusé', () => {
    expect(() => assertOpenMatchGender('WOMEN', 'FEMALE', 0)).not.toThrow();
    expect(() => assertOpenMatchGender('WOMEN', 'MALE', 0)).toThrow('GENDER_NOT_FEMALE');
    expect(() => assertOpenMatchGender('WOMEN', null, 0)).toThrow('SEX_REQUIRED');
  });
  it('MIXED : sexe requis ; côté saturé pour ce sexe refusé', () => {
    expect(() => assertOpenMatchGender('MIXED', null, 0)).toThrow('SEX_REQUIRED');
    expect(() => assertOpenMatchGender('MIXED', 'MALE', 0)).not.toThrow();
    expect(() => assertOpenMatchGender('MIXED', 'MALE', 1)).toThrow('GENDER_TEAM_FULL');
  });
});

describe('assertRosterGender (création / ouverture)', () => {
  it('null = aucune contrainte', () => {
    expect(() => assertRosterGender(null, [{ sex: 'MALE', team: 1 }])).not.toThrow();
  });
  it('WOMEN : roster 100% féminin OK, un homme refusé', () => {
    expect(() => assertRosterGender('WOMEN', [{ sex: 'FEMALE', team: 1 }, { sex: 'FEMALE', team: 2 }])).not.toThrow();
    expect(() => assertRosterGender('WOMEN', [{ sex: 'MALE', team: 1 }])).toThrow('GENDER_PARTICIPANTS_CONFLICT');
  });
  it('WOMEN : sexe manquant refusé', () => {
    expect(() => assertRosterGender('WOMEN', [{ sex: null, team: 1 }])).toThrow('GENDER_PARTICIPANTS_CONFLICT');
  });
  it('MIXED : 1H+1F par équipe OK, 2H sur une équipe refusé', () => {
    expect(() => assertRosterGender('MIXED', [
      { sex: 'MALE', team: 1 }, { sex: 'FEMALE', team: 1 },
      { sex: 'MALE', team: 2 }, { sex: 'FEMALE', team: 2 },
    ])).not.toThrow();
    expect(() => assertRosterGender('MIXED', [
      { sex: 'MALE', team: 1 }, { sex: 'MALE', team: 1 },
    ])).toThrow('GENDER_PARTICIPANTS_CONFLICT');
  });
});

// « Les joueurs déjà présents ne correspondent pas à ce type de partie » est
// incompréhensible quand le joueur en cause est l'organisateur lui-même — cas le plus
// fréquent : un homme qui crée une partie Féminine, seul sur sa réservation.
describe('assertRosterGender — l\'organisateur a droit à un message qui le vise', () => {
  it('WOMEN : organisateur homme → code dédié, pas le conflit générique', () => {
    expect(() => assertRosterGender('WOMEN', [{ sex: 'MALE', team: 1, isOrganizer: true }]))
      .toThrow('GENDER_ORGANIZER_NOT_FEMALE');
  });

  it('WOMEN : organisateur sans sexe renseigné → SEX_REQUIRED (action possible côté joueur)', () => {
    expect(() => assertRosterGender('WOMEN', [{ sex: null, team: 1, isOrganizer: true }]))
      .toThrow('SEX_REQUIRED');
  });

  it('WOMEN : organisatrice OK, c\'est un partenaire homme qui bloque → conflit générique', () => {
    expect(() => assertRosterGender('WOMEN', [
      { sex: 'FEMALE', team: 1, isOrganizer: true }, { sex: 'MALE', team: 1 },
    ])).toThrow('GENDER_PARTICIPANTS_CONFLICT');
  });

  it('WOMEN : organisatrice seule → aucune erreur', () => {
    expect(() => assertRosterGender('WOMEN', [{ sex: 'FEMALE', team: 1, isOrganizer: true }])).not.toThrow();
  });

  it('MIXED : l\'organisateur n\'est jamais visé (le mixte ne dépend pas de son sexe)', () => {
    expect(() => assertRosterGender('MIXED', [
      { sex: 'MALE', team: 1, isOrganizer: true }, { sex: 'MALE', team: 1 },
    ])).toThrow('GENDER_PARTICIPANTS_CONFLICT');
  });
});


// Les deux gardes partagées par TOUS les chemins d'entrée sur un terrain genré. Elles existent
// parce que les surfaces côté réservation (Mon agenda, écran de succès, comptoir) ne validaient
// rien du tout jusqu'au 2026-08-18, pendant que leurs jumelles de /parties refusaient déjà le
// même geste : deux hommes pouvaient donc se retrouver dans l'équipe d'une partie mixte.
describe('admitToGenderedMatch', () => {
  const M = { team: 1 as const, sex: 'MALE' as const };
  const F2 = { team: 2 as const, sex: 'FEMALE' as const };

  it('partie sans genre : aucune équipe imposée, jamais de refus', () => {
    expect(admitToGenderedMatch(null, null, [], 2)).toBeNull();
  });

  it("mixte : rend l'équipe où le sexe de l'entrant manque", () => {
    expect(admitToGenderedMatch('MIXED', 'MALE', [M], 2)).toBe(2);
    expect(admitToGenderedMatch('MIXED', 'FEMALE', [M], 2)).toBe(1);
  });

  it('mixte : aucune équipe possible → GENDER_TEAM_FULL', () => {
    expect(() => admitToGenderedMatch('MIXED', 'MALE', [M, { team: 2, sex: 'MALE' }], 2))
      .toThrow('GENDER_TEAM_FULL');
  });

  it("mixte : une équipe PLEINE n'accueille personne, même de l'autre sexe", () => {
    expect(() => admitToGenderedMatch('MIXED', 'MALE', [M, F2, { team: 2, sex: 'FEMALE' }], 2))
      .toThrow('GENDER_TEAM_FULL');
  });

  it("mixte : sexe non renseigné → SEX_REQUIRED, jamais un refus d'équipe", () => {
    expect(() => admitToGenderedMatch('MIXED', null, [M], 2)).toThrow('SEX_REQUIRED');
  });

  // Une place TAPÉE impose déjà l'équipe : le helper la valide au lieu d'en choisir une.
  it('mixte : place visée occupée par le même sexe → GENDER_TEAM_FULL', () => {
    expect(() => admitToGenderedMatch('MIXED', 'MALE', [M], 2, 1)).toThrow('GENDER_TEAM_FULL');
  });

  it('mixte : place visée compatible → aucune équipe à imposer (le tap décide)', () => {
    expect(admitToGenderedMatch('MIXED', 'FEMALE', [M], 2, 1)).toBeNull();
  });

  it('féminine : un homme est refusé, une joueuse passe sans équipe imposée', () => {
    expect(() => admitToGenderedMatch('WOMEN', 'MALE', [], 2)).toThrow('GENDER_NOT_FEMALE');
    expect(admitToGenderedMatch('WOMEN', 'FEMALE', [], 2)).toBeNull();
  });
});

describe('assertMixedTeams', () => {
  const roster = [
    { userId: 'a', sex: 'MALE' as const },
    { userId: 'b', sex: 'FEMALE' as const },
    { userId: 'c', sex: 'MALE' as const },
    { userId: 'd', sex: 'FEMALE' as const },
  ];

  it('1 homme + 1 femme par équipe : accepté', () => {
    expect(() => assertMixedTeams('MIXED', roster, { a: 1, b: 1, c: 2, d: 2 })).not.toThrow();
  });

  it('deux hommes dans la même équipe : GENDER_TEAM_FULL', () => {
    expect(() => assertMixedTeams('MIXED', roster, { a: 1, c: 1, b: 2, d: 2 })).toThrow('GENDER_TEAM_FULL');
  });

  it('deux femmes dans la même équipe : GENDER_TEAM_FULL', () => {
    expect(() => assertMixedTeams('MIXED', roster, { b: 1, d: 1, a: 2, c: 2 })).toThrow('GENDER_TEAM_FULL');
  });

  // WOMEN n'a pas de contrainte d'ÉQUIPE : tout le monde y est déjà du même sexe.
  it("féminine et parties sans genre : aucune contrainte d'équipe", () => {
    expect(() => assertMixedTeams('WOMEN', roster, { b: 1, d: 1, a: 2, c: 2 })).not.toThrow();
    expect(() => assertMixedTeams(null, roster, { a: 1, c: 1, b: 2, d: 2 })).not.toThrow();
  });
});
