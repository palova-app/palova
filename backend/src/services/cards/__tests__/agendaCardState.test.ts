import {
  agendaCardStateHash,
  canonicalAgendaCardState,
  cardPlacesLabel,
  AGENDA_CARD_RENDER_VERSION,
  AgendaCardState,
} from '../agendaCardState';

const base: AgendaCardState = {
  name: 'Open de printemps',
  startTime: '2026-09-12T07:00:00.000Z',
  endTime: '2026-09-12T17:00:00.000Z',
  registrationDeadline: '2026-09-10T21:59:00.000Z',
  confirmedCount: 12,
  capacity: 16,
  chips: ['P100', 'Mixte'],
  cancelled: false,
  accentColor: '#096aca',
};

describe('agendaCardStateHash', () => {
  it('est déterministe : même état → même hash (12 hex)', () => {
    const a = agendaCardStateHash(base);
    expect(a).toBe(agendaCardStateHash({ ...base }));
    expect(a).toMatch(/^[0-9a-f]{12}$/);
  });

  it('une inscription de plus change le hash', () => {
    expect(agendaCardStateHash({ ...base, confirmedCount: 13 })).not.toBe(agendaCardStateHash(base));
  });

  it("l'annulation et la couleur du club changent le hash", () => {
    expect(agendaCardStateHash({ ...base, cancelled: true })).not.toBe(agendaCardStateHash(base));
    expect(agendaCardStateHash({ ...base, accentColor: '#ff7a4d' })).not.toBe(agendaCardStateHash(base));
  });

  it('chaque champ de rendu entre dans le hash (sinon le cache servirait une carte périmée)', () => {
    const variants: Array<Partial<AgendaCardState>> = [
      { name: 'Autre nom' },
      { startTime: '2026-09-13T07:00:00.000Z' },
      { endTime: null },
      { registrationDeadline: '2026-09-09T21:59:00.000Z' },
      { capacity: null },
      { chips: ['P250', 'Mixte'] },
    ];
    const ref = agendaCardStateHash(base);
    for (const v of variants) {
      expect(agendaCardStateHash({ ...base, ...v })).not.toBe(ref);
    }
  });

  it('la version de rendu est dans la forme canonique (bump = invalidation globale)', () => {
    // Garde-fou : si quelqu'un sort `v` de la forme canonique, bumper la constante
    // n'invaliderait plus ni le cache disque ni les aperçus WhatsApp déjà crawlés.
    expect(canonicalAgendaCardState(base)).toContain(AGENDA_CARD_RENDER_VERSION);
  });

  it('le hash est bien celui de la forme canonique', () => {
    expect(agendaCardStateHash(base)).toHaveLength(12);
    expect(canonicalAgendaCardState({ ...base })).toBe(canonicalAgendaCardState(base));
  });

  it('la version de rendu est v3 (barre de remplissage, 2026-08-05)', () => {
    // Sans ce bump, tout tournoi déjà rendu garderait son ancienne carte en cache,
    // indéfiniment — le changement de visuel serait invisible là où il compte.
    expect(AGENDA_CARD_RENDER_VERSION).toBe('v3');
  });
});

describe('cardPlacesLabel', () => {
  it('capacité illimitée → null (jamais « ∞ places »)', () => {
    expect(cardPlacesLabel(4, null)).toBeNull();
  });

  it('complet, presque complet, large', () => {
    expect(cardPlacesLabel(16, 16)).toEqual({ text: 'Complet', urgent: false });
    expect(cardPlacesLabel(17, 16)).toEqual({ text: 'Complet', urgent: false }); // surbooking défensif
    expect(cardPlacesLabel(15, 16)).toEqual({ text: 'Plus que 1 place', urgent: true });
    expect(cardPlacesLabel(14, 16)).toEqual({ text: 'Plus que 2 places', urgent: true });
    expect(cardPlacesLabel(4, 16)).toEqual({ text: '12 places restantes', urgent: false });
  });
});
