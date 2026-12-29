import { localDays, blocksSummary, MAX_LOCAL_DAYS, weekdayNoun, recurringBlocksSummary } from '../../../lib/booking/courtBlocks';

describe('localDays', () => {
  it('rend les dates de debut a fin, bornes incluses', () => {
    expect(localDays('2026-03-14T09:00', '2026-03-16T18:00'))
      .toEqual(['2026-03-14', '2026-03-15', '2026-03-16']);
  });

  it('un seul jour quand debut et fin sont le meme jour', () => {
    expect(localDays('2026-03-14T09:00', '2026-03-14T18:00')).toEqual(['2026-03-14']);
  });

  it('traverse un changement de mois et une annee bissextile', () => {
    expect(localDays('2028-02-28T09:00', '2028-03-01T18:00'))
      .toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('rend un tableau vide sans heure de fin', () => {
    expect(localDays('2026-03-14T09:00', null)).toEqual([]);
    expect(localDays('2026-03-14T09:00', '')).toEqual([]);
  });

  it('rend un tableau vide si la fin precede le debut, ou si une date est illisible', () => {
    expect(localDays('2026-03-16T09:00', '2026-03-14T18:00')).toEqual([]);
    expect(localDays('', '2026-03-14T18:00')).toEqual([]);
    expect(localDays('pas-une-date', '2026-03-14T18:00')).toEqual([]);
  });

  it('rend un tableau vide au-dela du plafond (saisie aberrante)', () => {
    expect(localDays('2026-01-01T09:00', '2028-01-01T18:00')).toEqual([]);
    expect(MAX_LOCAL_DAYS).toBe(366);
  });
});

describe('blocksSummary', () => {
  it('nomme les deux jours d une epreuve de deux jours', () => {
    expect(blocksSummary(['2026-03-14', '2026-03-15'], 3, '09:00', '18:00'))
      .toBe('6 blocages · sam. 14 et dim. 15 mars, 9h → 18h');
  });

  it('un seul jour, un seul terrain : le singulier', () => {
    expect(blocksSummary(['2026-03-14'], 1, '09:00', '18:00'))
      .toBe('1 blocage · sam. 14 mars, 9h → 18h');
  });

  it('trois jours ou plus : du premier au dernier', () => {
    expect(blocksSummary(['2026-03-14', '2026-03-15', '2026-03-16'], 2, '08:30', '22:00'))
      .toBe('6 blocages · du sam. 14 au lun. 16 mars, 8h30 → 22h');
  });

  it('« 24:00 » se lit minuit', () => {
    expect(blocksSummary(['2026-03-14'], 1, '20:00', '24:00'))
      .toBe('1 blocage · sam. 14 mars, 20h → minuit');
  });

  it('aucun terrain coche : le dit, sans compter de blocage', () => {
    expect(blocksSummary(['2026-03-14', '2026-03-15'], 0, '09:00', '18:00'))
      .toBe('Aucun terrain bloqué.');
  });

  it('aucun jour connu : le dit', () => {
    expect(blocksSummary([], 3, '09:00', '18:00')).toBe('Aucun terrain bloqué.');
  });
});

describe('weekdayNoun', () => {
  it('rend le nom du jour en minuscules', () => {
    expect(weekdayNoun(1)).toBe('lundi');
    expect(weekdayNoun(2)).toBe('mardi');
    expect(weekdayNoun(7)).toBe('dimanche');
  });
});

describe('recurringBlocksSummary', () => {
  it('nomme le jour, la plage, le nombre de terrains et la fin', () => {
    expect(recurringBlocksSummary(2, 2, '20:00', '22:00', '2026-06-30'))
      .toBe('2 terrains · chaque mardi, 20h → 22h, jusqu’au 30 juin 2026');
  });

  it('singulier a un seul terrain', () => {
    expect(recurringBlocksSummary(2, 1, '20:00', '22:00', '2026-06-30'))
      .toBe('1 terrain · chaque mardi, 20h → 22h, jusqu’au 30 juin 2026');
  });

  it('sans date de fin choisie : le dit, sans terrain compte', () => {
    expect(recurringBlocksSummary(2, 2, '20:00', '22:00', '')).toBe('Choisissez une date de fin.');
  });

  it('aucun terrain coche : le dit', () => {
    expect(recurringBlocksSummary(2, 0, '20:00', '22:00', '2026-06-30')).toBe('Aucun terrain bloqué.');
  });
});
