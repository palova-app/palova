import { demoSlugFor, validateDefinition } from '../definition';

const VALIDE = {
  name: 'Padel du Lac',
  address: '4 route des Étangs',
  city: 'Annecy',
  postalCode: '74000',
  accent: '#096aca',
  courts: [
    { coverage: 'indoor', price: 28, offPeakPrice: 22 },
    { coverage: 'outdoor', price: 24, offPeakPrice: 18 },
  ],
  weeklyHours: { 1: { open: '07:00', close: '23:00' }, 2: { open: '07:00', close: '23:00' } },
};

describe('demoSlugFor', () => {
  it('préfixe et translittère le nom du club', () => {
    expect(demoSlugFor('Padel du Lac')).toBe('demo-padel-du-lac');
  });

  it('retire les accents et la ponctuation', () => {
    expect(demoSlugFor('Éclair Padel & Co')).toBe('demo-eclair-padel-co');
  });

  it('ne laisse jamais de tiret en fin de slug', () => {
    expect(demoSlugFor('Padel Club !')).toBe('demo-padel-club');
  });

  it('refuse un nom qui ne donne aucun caractère utilisable', () => {
    expect(() => demoSlugFor('!!!')).toThrow('VALIDATION_ERROR');
  });
});

describe('validateDefinition', () => {
  it('accepte une fiche complète et rend le slug préfixé', () => {
    const def = validateDefinition(VALIDE);
    expect(def.slug).toBe('demo-padel-du-lac');
    expect(def.courts).toHaveLength(2);
    expect(def.courts[0].name).toBe('Terrain 1');
  });

  it('nomme les terrains dans l’ordre', () => {
    expect(validateDefinition(VALIDE).courts.map((c) => c.name)).toEqual(['Terrain 1', 'Terrain 2']);
  });

  it('refuse une couleur hors du catalogue des 24 teintes', () => {
    // ⚠️ Le catalogue garantit le contraste : une teinte libre rendrait des libellés illisibles.
    expect(() => validateDefinition({ ...VALIDE, accent: '#ff00ff' })).toThrow('VALIDATION_ERROR');
  });

  it('refuse zéro terrain et plus de douze', () => {
    expect(() => validateDefinition({ ...VALIDE, courts: [] })).toThrow('VALIDATION_ERROR');
    expect(() => validateDefinition({
      ...VALIDE,
      courts: Array.from({ length: 13 }, () => ({ coverage: 'indoor', price: 20, offPeakPrice: 16 })),
    })).toThrow('VALIDATION_ERROR');
  });

  it('refuse un tarif négatif ou non numérique', () => {
    expect(() => validateDefinition({
      ...VALIDE, courts: [{ coverage: 'indoor', price: -1, offPeakPrice: 10 }],
    })).toThrow('VALIDATION_ERROR');
    expect(() => validateDefinition({
      ...VALIDE, courts: [{ coverage: 'indoor', price: 'gratuit', offPeakPrice: 10 }],
    })).toThrow('VALIDATION_ERROR');
  });

  it('refuse une couverture de terrain inconnue', () => {
    expect(() => validateDefinition({
      ...VALIDE, courts: [{ coverage: 'sous-marin', price: 20, offPeakPrice: 16 }],
    })).toThrow('VALIDATION_ERROR');
  });

  it('refuse une semaine entièrement fermée', () => {
    // Sept jours absents = plus un créneau affiché ni réservable, et rien à l'écran ne l'explique.
    expect(() => validateDefinition({ ...VALIDE, weeklyHours: {} })).toThrow('VALIDATION_ERROR');
  });

  it('refuse une heure mal formée', () => {
    expect(() => validateDefinition({
      ...VALIDE, weeklyHours: { 1: { open: '7h', close: '23:00' } },
    })).toThrow('VALIDATION_ERROR');
  });

  it('refuse un nom vide', () => {
    expect(() => validateDefinition({ ...VALIDE, name: '   ' })).toThrow('VALIDATION_ERROR');
  });

  it('refuse une adresse ou une ville vide', () => {
    expect(() => validateDefinition({ ...VALIDE, address: '' })).toThrow('VALIDATION_ERROR');
    expect(() => validateDefinition({ ...VALIDE, city: '' })).toThrow('VALIDATION_ERROR');
  });

  it('accepte une couleur écrite en majuscules', () => {
    expect(validateDefinition({ ...VALIDE, accent: '#096ACA' }).accent).toBe('#096aca');
  });
});
