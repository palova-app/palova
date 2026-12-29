import { CODE_ALPHABET, generateProspectCode, normalizeProspectCode } from '../prospectCode';

describe('prospectCode', () => {
  it('génère 6 caractères pris dans un alphabet sans ambiguïté', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateProspectCode();
      expect(code).toHaveLength(6);
      expect(code).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    }
  });

  it("l'alphabet exclut les caractères qu'on confond (O/0, I/1)", () => {
    expect(CODE_ALPHABET).not.toMatch(/[O0I1]/);
  });

  it('deux codes consécutifs diffèrent', () => {
    const codes = new Set(Array.from({ length: 100 }, () => generateProspectCode()));
    expect(codes.size).toBeGreaterThan(95);
  });

  it('normalise la casse et les espaces collés par un copier-coller', () => {
    expect(normalizeProspectCode(' k7m2qx ')).toBe('K7M2QX');
    expect(normalizeProspectCode('K7M2-QX')).toBe('K7M2QX');
  });

  it('rejette ce qui ne peut pas être un code', () => {
    expect(normalizeProspectCode('K7M2Q')).toBeNull();       // trop court
    expect(normalizeProspectCode('K7M2QXX')).toBeNull();     // trop long
    expect(normalizeProspectCode('K7M2Q0')).toBeNull();      // hors alphabet
    expect(normalizeProspectCode('')).toBeNull();
  });
});
