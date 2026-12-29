import { levelTrend, playPatternSentence, reliabilityLabel, statsClosedSentence } from '@/lib/level/playerStats';

describe('levelTrend', () => {
  it('delta vs le dernier point antérieur à la fenêtre de 30 j', () => {
    expect(levelTrend([
      { playedAt: '2026-05-01T10:00:00Z', level: 4.0 },
      { playedAt: '2026-05-11T10:00:00Z', level: 4.3 },
      { playedAt: '2026-06-15T10:00:00Z', level: 4.6 },
    ])).toBe(0.3);
  });

  it('historique entièrement dans la fenêtre → delta depuis le premier point', () => {
    expect(levelTrend([
      { playedAt: '2026-06-01T10:00:00Z', level: 4.0 },
      { playedAt: '2026-06-06T10:00:00Z', level: 4.6 },
    ])).toBe(0.6);
  });

  it('moins de 2 points → null', () => {
    expect(levelTrend([{ playedAt: '2026-06-01T10:00:00Z', level: 4.0 }])).toBeNull();
    expect(levelTrend([])).toBeNull();
  });
});

// Le même bilan sert la fiche d'un autre joueur ET mon propre onglet Niveau : c'est la seule
// phrase du bloc qui a un sujet, donc la seule à devoir changer de personne.
describe('playPatternSentence', () => {
  const pattern = { weekday: 4, weekdayShare: 0.5, slot: 'EVENING' as const, slotShare: 0.6 };

  it('parle du sujet à la 3ᵉ personne sur la fiche d’un autre', () => {
    expect(playPatternSentence(pattern)).toBe('Joue surtout le jeudi, en soirée.');
  });

  it('me tutoie sur ma propre page', () => {
    expect(playPatternSentence(pattern, true)).toBe('Vous jouez surtout le jeudi, en soirée.');
  });

  it('rien ne se dégage → aucune phrase', () => {
    expect(playPatternSentence(null, true)).toBeNull();
    expect(playPatternSentence({ weekday: null, weekdayShare: 0, slot: null, slotShare: 0 }, true)).toBeNull();
  });
});

describe('reliabilityLabel', () => {
  it('encore en calibrage', () => {
    expect(reliabilityLabel(true)).toBe('encore en calibrage');
  });
  it('niveau bien établi', () => {
    expect(reliabilityLabel(false)).toBe('niveau bien établi');
  });
});

describe('statsClosedSentence', () => {
  // Le cas qui a motivé le champ : la cible a bien ouvert ses stats, à ses clubs — c'est le
  // lecteur qui n'en partage aucun. L'accuser de n'avoir « rien ouvert » est faux.
  it('un réglage restreint est dit comme un choix, jamais comme un refus', () => {
    expect(statsClosedSentence('CLUB_MEMBERS_ONLY', 'Paul Guérin'))
      .toBe('Paul Guérin réserve ses statistiques aux membres de ses clubs.');
    expect(statsClosedSentence('FRIENDS_ONLY', 'Paul Guérin'))
      .toBe('Paul Guérin réserve ses statistiques à ses amis.');
  });

  it('seul NOBODY dit que rien n’est ouvert', () => {
    expect(statsClosedSentence('NOBODY', 'Paul Guérin')).toBe('Paul Guérin n’a pas ouvert ses statistiques.');
  });

  it('un blocage ne révèle rien du réglage, et ne nomme pas la personne', () => {
    const phrase = statsClosedSentence('BLOCKED', 'Paul Guérin');
    expect(phrase).toBe('Ces statistiques ne sont pas visibles.');
    expect(phrase).not.toContain('Paul');
  });
});
