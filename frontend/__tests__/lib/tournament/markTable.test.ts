import { nextPresence, presenceLabel, teamState, presenceCounts, registrationMatches, MARK_TABLE_ERRORS, markTableErrorLabel, isMarkTableRoute, isCompositionAllowed, buildSubstitutes, buildOpenSlots, contactDraft } from '@/lib/tournament/markTable';
import type { MarkTableRegistration, MarkTablePresence } from '@/lib/api';

const player = (firstName: string, lastName: string, presence: MarkTablePresence, membershipNo: string | null = null) =>
  ({ userId: `${firstName}-id`, firstName, lastName, avatarUrl: null, phone: null, membershipNo, presence, sex: null });

const team = (captain: ReturnType<typeof player>, partner: ReturnType<typeof player>, status = 'CONFIRMED'): MarkTableRegistration =>
  ({ id: `${captain.userId}-r`, status, paymentStatus: 'NONE', waitlistPosition: null, captain, partner });

describe('markTable helpers', () => {
  it('nextPresence cycle pas vu → présent → absent → pas vu', () => {
    expect(nextPresence('UNSEEN')).toBe('PRESENT');
    expect(nextPresence('PRESENT')).toBe('ABSENT');
    expect(nextPresence('ABSENT')).toBe('UNSEEN');
  });

  it('presenceLabel : libellé FR (nom accessible de la ligne, la pastille étant dessinée)', () => {
    expect(presenceLabel('UNSEEN')).toBe('pas encore pointé');
    expect(presenceLabel('PRESENT')).toBe('présent');
    expect(presenceLabel('ABSENT')).toBe('absent');
  });

  describe('teamState — la couleur que le J/A lit à distance', () => {
    it('les deux présents → READY', () => {
      expect(teamState(team(player('A', 'A', 'PRESENT'), player('B', 'B', 'PRESENT')))).toBe('READY');
    });

    it('un absent → INCOMPLETE, même si le second est présent (c\'est ce binôme qui demande une action)', () => {
      expect(teamState(team(player('A', 'A', 'PRESENT'), player('B', 'B', 'ABSENT')))).toBe('INCOMPLETE');
      expect(teamState(team(player('A', 'A', 'ABSENT'), player('B', 'B', 'ABSENT')))).toBe('INCOMPLETE');
    });

    it('rien d\'absent mais pas complet → PENDING', () => {
      expect(teamState(team(player('A', 'A', 'UNSEEN'), player('B', 'B', 'UNSEEN')))).toBe('PENDING');
      expect(teamState(team(player('A', 'A', 'PRESENT'), player('B', 'B', 'UNSEEN')))).toBe('PENDING');
    });

    it('la liste d\'attente prime sur le pointage (elle n\'est pas dans le tableau)', () => {
      expect(teamState(team(player('A', 'A', 'PRESENT'), player('B', 'B', 'PRESENT'), 'WAITLISTED'))).toBe('WAITING');
    });
  });

  describe('presenceCounts', () => {
    it('détaille présents / absents / non pointés — un absent EST pointé, mais il manque', () => {
      const regs = [
        team(player('A', 'A', 'PRESENT'), player('B', 'B', 'PRESENT')),
        team(player('C', 'C', 'ABSENT'), player('D', 'D', 'UNSEEN')),
      ];
      expect(presenceCounts(regs)).toEqual({ present: 2, absent: 1, unseen: 1, slots: 4 });
    });

    it('exclut la liste d\'attente, comme totalSlots côté serveur', () => {
      const regs = [
        team(player('A', 'A', 'PRESENT'), player('B', 'B', 'PRESENT')),
        team(player('C', 'C', 'PRESENT'), player('D', 'D', 'PRESENT'), 'WAITLISTED'),
      ];
      expect(presenceCounts(regs)).toEqual({ present: 2, absent: 0, unseen: 0, slots: 2 });
    });
  });

  describe('registrationMatches', () => {
    const reg = team(player('Hugo', 'Lefèvre', 'UNSEEN', '123456'), player('Inès', 'Morel', 'UNSEEN'));

    it('trouve par nom sans se soucier des accents ni de la casse (on épelle « Lefevre »)', () => {
      expect(registrationMatches(reg, 'lefevre')).toBe(true);
      expect(registrationMatches(reg, 'INES')).toBe(true);
    });

    it('trouve aussi par numéro de licence — sans que le pliage d\'accents mange les chiffres', () => {
      expect(registrationMatches(reg, '123456')).toBe(true);
      expect(registrationMatches(reg, '1234')).toBe(true);
    });

    it('correspond si l\'UN des deux joueurs correspond, et une requête vide garde tout', () => {
      expect(registrationMatches(reg, 'Morel')).toBe(true);
      expect(registrationMatches(reg, '   ')).toBe(true);
      expect(registrationMatches(reg, 'Dupont')).toBe(false);
    });
  });

  it('markTableErrorLabel : mappe un code connu, sinon renvoie le message brut', () => {
    expect(markTableErrorLabel(new Error('ALREADY_ON_BENCH'))).toBe(MARK_TABLE_ERRORS.ALREADY_ON_BENCH);
    expect(markTableErrorLabel(new Error('PARTNER_IS_SELF'))).toBe(MARK_TABLE_ERRORS.PARTNER_IS_SELF);
    expect(markTableErrorLabel(new Error('UNKNOWN_CODE'))).toBe('UNKNOWN_CODE');
  });

  describe('isMarkTableRoute', () => {
    it('vrai sur les 2 pages plein écran de la table de marque', () => {
      expect(isMarkTableRoute('/me/refereeing/abc123')).toBe(true);
      expect(isMarkTableRoute('/admin/tournaments/xyz/table')).toBe(true);
    });

    it('faux sur les pages liste (mêmes préfixes, pas la console plein écran)', () => {
      expect(isMarkTableRoute('/me/refereeing')).toBe(false);
      expect(isMarkTableRoute('/admin/tournaments')).toBe(false);
    });

    it('faux sur des routes sans rapport', () => {
      expect(isMarkTableRoute('/')).toBe(false);
      expect(isMarkTableRoute('/me/profile')).toBe(false);
    });
  });
});

describe('isChromelessRoute', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isChromelessRoute } = require('../../../lib/tournament/markTable');

  it('couvre la table de marque, les tableaux TMC et l’écran TV', () => {
    expect(isChromelessRoute('/me/refereeing/t1')).toBe(true);
    expect(isChromelessRoute('/admin/tournaments/t1/table')).toBe(true);
    expect(isChromelessRoute('/me/refereeing/t1/tableaux')).toBe(true);
    expect(isChromelessRoute('/admin/tournaments/t1/tableaux')).toBe(true);
    expect(isChromelessRoute('/tournois/t1/ecran')).toBe(true);
  });

  it('reste faux ailleurs', () => {
    expect(isChromelessRoute('/me/refereeing')).toBe(false);
    expect(isChromelessRoute('/tournois/t1')).toBe(false);
    expect(isChromelessRoute('/admin/tournaments')).toBe(false);
  });
});

describe('isCompositionAllowed', () => {
  it('refuse toujours un sexe non renseigne (le serveur leve SEX_REQUIRED avant assertGender)', () => {
    expect(isCompositionAllowed('MEN', true, null, 'MALE')).toBe(false);
    expect(isCompositionAllowed('MIXED', false, 'MALE', null)).toBe(false);
  });
  it('tableau Messieurs ouvert aux femmes : toute composition passe', () => {
    expect(isCompositionAllowed('MEN', true, 'FEMALE', 'MALE')).toBe(true);
  });
  it('tableau Messieurs ferme : deux hommes seulement', () => {
    expect(isCompositionAllowed('MEN', false, 'MALE', 'MALE')).toBe(true);
    expect(isCompositionAllowed('MEN', false, 'FEMALE', 'MALE')).toBe(false);
  });
  it('tableau Dames : deux femmes seulement', () => {
    expect(isCompositionAllowed('WOMEN', false, 'FEMALE', 'FEMALE')).toBe(true);
    expect(isCompositionAllowed('WOMEN', false, 'MALE', 'FEMALE')).toBe(false);
  });
  it('tableau Mixte : un de chaque, dans les deux sens', () => {
    expect(isCompositionAllowed('MIXED', false, 'MALE', 'FEMALE')).toBe(true);
    expect(isCompositionAllowed('MIXED', false, 'FEMALE', 'MALE')).toBe(true);
    expect(isCompositionAllowed('MIXED', false, 'MALE', 'MALE')).toBe(false);
  });
});

describe('buildSubstitutes', () => {
  // Helper local au bloc (nom `player` déjà pris au niveau du fichier par un helper à
  // signature différente) : masque volontairement le `player` de portée module ci-dessus.
  const player = (userId: string, firstName: string, sex: 'MALE' | 'FEMALE' | null, presence = 'UNSEEN') =>
    ({ userId, firstName, lastName: 'T', avatarUrl: null, phone: null, membershipNo: null, sex, presence }) as never;

  const view = {
    tournament: { gender: 'MEN', openToWomen: false },
    registrations: [
      { id: 'r1', status: 'CONFIRMED', waitlistPosition: null, captain: player('c1', 'Bernard', 'MALE', 'ABSENT'), partner: player('p1', 'Andre', 'MALE') },
      { id: 'rw', status: 'WAITLISTED', waitlistPosition: 1, captain: player('w1', 'Lea', 'FEMALE'), partner: player('w2', 'Marc', 'MALE') },
      { id: 'rw2', status: 'WAITLISTED', waitlistPosition: 2, captain: player('x1', 'Hugo', 'MALE'), partner: player('x2', 'Theo', 'MALE') },
    ],
    bench: [
      { userId: 'b1', firstName: 'Kevin', lastName: 'V', avatarUrl: null, phone: null, membershipNo: null, sex: 'MALE', source: 'WALK_IN' },
      { userId: 'b2', firstName: 'Leo', lastName: 'M', avatarUrl: null, phone: null, membershipNo: null, sex: 'MALE', source: 'FORFEIT' },
    ],
  } as never;

  it('ordonne : banc forfait, banc autres, puis attente par position', () => {
    const out = buildSubstitutes(view, 'r1', 'CAPTAIN');
    expect(out.map((c) => c.userId)).toEqual(['b2', 'b1', 'w1', 'w2', 'x1', 'x2']);
  });

  it('un candidat de la liste d\'attente porte l\'inscription a liberer et le partenaire banni au banc', () => {
    const out = buildSubstitutes(view, 'r1', 'CAPTAIN');
    const lea = out.find((c) => c.userId === 'w1')!;
    expect(lea.origin).toBe('WAITLIST');
    expect(lea.release).toEqual({ regId: 'rw', partnerName: 'Marc T', waitlistPosition: 1 });
  });

  it('un candidat du banc n\'a rien a liberer', () => {
    const out = buildSubstitutes(view, 'r1', 'CAPTAIN');
    expect(out.find((c) => c.userId === 'b1')!.release).toBeNull();
  });

  it('marque ineligible sans masquer : Lea (F) sur un tableau Messieurs ferme', () => {
    const out = buildSubstitutes(view, 'r1', 'CAPTAIN');
    expect(out.find((c) => c.userId === 'w1')!.ineligible).toMatch(/Messieurs/);
    expect(out.find((c) => c.userId === 'w2')!.ineligible).toBeNull();
  });

  it('exclut les deux joueurs du binome cible', () => {
    const out = buildSubstitutes(view, 'r1', 'CAPTAIN');
    expect(out.map((c) => c.userId)).not.toContain('c1');
    expect(out.map((c) => c.userId)).not.toContain('p1');
  });

  it('l\'eligibilite est jugee contre le partenaire QUI RESTE, pas contre le remplace', () => {
    const mixed = { ...(view as any), tournament: { gender: 'MIXED', openToWomen: false } } as never;
    // On remplace Bernard (H) ; le partenaire restant est Andre (H) => il faut une femme.
    const out = buildSubstitutes(mixed, 'r1', 'CAPTAIN');
    expect(out.find((c) => c.userId === 'w1')!.ineligible).toBeNull();   // Lea, F : OK
    expect(out.find((c) => c.userId === 'b1')!.ineligible).toMatch(/Mixte/); // Kevin, H : non
  });
});

describe('buildOpenSlots', () => {
  // Helper local (nom `player` déjà pris au niveau du fichier par un helper à signature
  // différente) : même forme que le helper local de buildSubstitutes (userId, firstName, sex, presence).
  const player = (userId: string, firstName: string, sex: 'MALE' | 'FEMALE' | null, presence = 'UNSEEN') =>
    ({ userId, firstName, lastName: 'T', avatarUrl: null, phone: null, membershipNo: null, sex, presence }) as never;

  const view = {
    tournament: { gender: 'MEN', openToWomen: true },
    registrations: [
      { id: 'r1', status: 'CONFIRMED', waitlistPosition: null, captain: player('c1', 'Bernard', 'MALE', 'PRESENT'), partner: player('p1', 'Andre', 'MALE', 'ABSENT') },
      { id: 'r2', status: 'CONFIRMED', waitlistPosition: null, captain: player('c2', 'Hugo', 'MALE', 'UNSEEN'), partner: player('p2', 'Theo', 'MALE', 'PRESENT') },
      { id: 'rw', status: 'WAITLISTED', waitlistPosition: 1, captain: player('w1', 'Lea', 'FEMALE'), partner: player('w2', 'Marc', 'MALE') },
    ],
    bench: [],
  } as never;

  it('trie ABSENT, puis UNSEEN, puis PRESENT', () => {
    const out = buildOpenSlots(view, 'MALE');
    expect(out.map((s) => s.playerName)).toEqual(['Andre T', 'Hugo T', 'Bernard T', 'Theo T']);
  });

  it('ignore les binomes en liste d\'attente (on ne remplace pas dans l\'attente)', () => {
    expect(buildOpenSlots(view, 'MALE').map((s) => s.regId)).not.toContain('rw');
  });

  it('nomme le coequipier qui reste, pour lever l\'ambiguite entre deux places', () => {
    const first = buildOpenSlots(view, 'MALE')[0];
    expect(first).toMatchObject({ regId: 'r1', side: 'PARTNER', partnerName: 'Bernard T', presence: 'ABSENT' });
  });

  describe('message d\'ineligibilite', () => {
    // Tableau Dames fermé : seule une composition FEMALE/FEMALE est autorisée, pour forcer
    // un vrai conflit de genre (le fixture principal, Messieurs ouvert aux femmes, ne peut
    // jamais produire d'ineligible).
    const closedView = {
      tournament: { gender: 'WOMEN', openToWomen: false },
      registrations: [
        { id: 'r1', status: 'CONFIRMED', waitlistPosition: null, captain: player('c1', 'Alice', 'FEMALE'), partner: player('p1', 'Bea', 'FEMALE') },
      ],
      bench: [],
    } as never;

    it('conflit de genre reel : nomme le tableau, ne repete pas le partenaire (deja nomme par partnerName)', () => {
      const out = buildOpenSlots(closedView, 'MALE');
      expect(out[0].ineligible).toBe('ne convient pas à ce tableau (Dames)');
      expect(out[0].ineligible).not.toMatch(/Alice|Bea/);
    });

    it('sexe non renseigne sur le joueur a placer : message profil, pas conflit de genre', () => {
      const out = buildOpenSlots(closedView, null);
      expect(out[0].ineligible).toBe('sexe non renseigné dans son profil');
    });
  });
});

describe('contactDraft', () => {
  const base = { firstName: 'Kevin', tournamentName: 'Open de printemps', startLabel: '8h30' };

  it('joueur du tableau non pointe : on demande s\'il arrive', () => {
    expect(contactDraft({ ...base, context: 'DRAW', presence: 'UNSEEN' }))
      .toBe('Bonjour Kevin, on ne vous a pas encore vu pour Open de printemps (début 8h30). Vous arrivez ?');
  });

  it('joueur du tableau deja present : aucun brouillon impose', () => {
    expect(contactDraft({ ...base, context: 'DRAW', presence: 'PRESENT' })).toBeUndefined();
  });

  it('joueur en liste d\'attente : on annonce la place qui se libere', () => {
    expect(contactDraft({ ...base, context: 'WAITLIST', presence: null }))
      .toBe('Bonjour Kevin, une place se libère sur Open de printemps. Vous êtes toujours disponible ?');
  });

  it('heure inconnue : la parenthese disparait, la phrase reste correcte', () => {
    expect(contactDraft({ ...base, startLabel: null, context: 'DRAW', presence: 'ABSENT' }))
      .toBe('Bonjour Kevin, on ne vous a pas encore vu pour Open de printemps. Vous arrivez ?');
  });
});
