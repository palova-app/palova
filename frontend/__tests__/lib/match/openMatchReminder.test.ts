import { nextTodayOrTomorrow, reminderLabel } from '@/lib/match/openMatchReminder';

const TZ = 'Europe/Paris';
const m = (id: string, startTime: string, resourceName = 'Court 2') => ({ id, startTime, resourceName });

// 2026-06-16 est un mardi ; 12:00 UTC = 14h00 à Paris (UTC+2).
const NOW = new Date('2026-06-16T12:00:00Z').getTime();

describe('nextTodayOrTomorrow', () => {
  it('retourne null sans partie', () => {
    expect(nextTodayOrTomorrow([], NOW, TZ)).toBeNull();
  });

  it('retient la partie du jour', () => {
    const found = nextTodayOrTomorrow([m('a', '2026-06-16T17:00:00Z')], NOW, TZ);
    expect(found?.id).toBe('a');
  });

  it('retient la partie de demain', () => {
    const found = nextTodayOrTomorrow([m('b', '2026-06-17T09:00:00Z')], NOW, TZ);
    expect(found?.id).toBe('b');
  });

  it('ignore après-demain — le rappel ne couvre que le très proche', () => {
    expect(nextTodayOrTomorrow([m('c', '2026-06-18T09:00:00Z')], NOW, TZ)).toBeNull();
  });

  it('ignore une partie déjà commencée', () => {
    expect(nextTodayOrTomorrow([m('d', '2026-06-16T10:00:00Z')], NOW, TZ)).toBeNull();
  });

  it('retient la PLUS PROCHE quand plusieurs qualifient, quel que soit l ordre d entrée', () => {
    const found = nextTodayOrTomorrow(
      [m('tard', '2026-06-17T09:00:00Z'), m('tot', '2026-06-16T17:00:00Z')],
      NOW, TZ,
    );
    expect(found?.id).toBe('tot');
  });

  it('ignore une date invalide sans planter', () => {
    const found = nextTodayOrTomorrow([m('ko', 'pas-une-date'), m('ok', '2026-06-16T17:00:00Z')], NOW, TZ);
    expect(found?.id).toBe('ok');
  });

  it('juge le jour dans le fuseau du CLUB, pas celui du lecteur', () => {
    // 22h30 UTC le 16 = 00h30 le 17 à Paris → « demain » côté club, encore le 16 en UTC.
    const found = nextTodayOrTomorrow([m('nuit', '2026-06-16T22:30:00Z')], NOW, TZ);
    expect(found?.id).toBe('nuit');
    expect(reminderLabel(found!, NOW, TZ)).toContain('demain');
  });

  it('reste juste la veille du passage à l heure d hiver (la journée ne fait pas 24 h)', () => {
    // Nuit du 25 au 26 octobre 2026 à Paris : 03h00 → 02h00. Une comparaison en
    // « now + 86 400 000 ms » ferait tomber cette partie du mauvais côté.
    const eve = new Date('2026-10-24T20:00:00Z').getTime();      // 22h00 à Paris, samedi 24
    const found = nextTodayOrTomorrow([m('dst', '2026-10-25T21:30:00Z')], eve, TZ); // 22h30 le 25 (UTC+1)
    expect(found?.id).toBe('dst');
    expect(reminderLabel(found!, eve, TZ)).toContain('demain');
  });
});

describe('reminderLabel', () => {
  it('formate heure du club + terrain', () => {
    expect(reminderLabel(m('a', '2026-06-16T17:00:00Z', 'Court 2'), NOW, TZ))
      .toBe("Vous jouez aujourd'hui à 19h00 · Court 2");
  });

  it('dit « demain » quand la partie est le lendemain', () => {
    expect(reminderLabel(m('b', '2026-06-17T07:30:00Z', 'Piste 1'), NOW, TZ))
      .toBe('Vous jouez demain à 09h30 · Piste 1');
  });
});
