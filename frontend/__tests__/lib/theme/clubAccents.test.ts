import { CLUB_ACCENT_FAMILIES, CLUB_ACCENT_HEXES, auditAccent } from '../../../lib/theme/clubAccents';
import { inkOn, contrastRatio, relativeLuminance, ACCENTS, makeTheme } from '../../../lib/theme/theme';

describe('catalogue de teintes club', () => {
  it('compte 6 familles de 4 crans', () => {
    expect(CLUB_ACCENT_FAMILIES).toHaveLength(6);
    for (const f of CLUB_ACCENT_FAMILIES) expect(f.shades).toHaveLength(4);
    expect(CLUB_ACCENT_HEXES).toHaveLength(24);
  });

  it('toutes les teintes sont des hex #rrggbb distincts', () => {
    for (const hex of CLUB_ACCENT_HEXES) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(CLUB_ACCENT_HEXES).size).toBe(24);
  });

  // LA garantie du lot : chaque teinte porte du texte lisible et reste visible en thème sombre.
  it('chaque teinte passe 4,5:1 sur son encre et 3:1 sur surface sombre', () => {
    const surfaceDark = makeTheme('floodlit').surface;
    for (const hex of CLUB_ACCENT_HEXES) {
      expect(contrastRatio(hex, inkOn(hex))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex, surfaceDark)).toBeGreaterThanOrEqual(3);
    }
  });

  it('aucune teinte dans la bande morte 0,166-0,206', () => {
    for (const hex of CLUB_ACCENT_HEXES) {
      const l = relativeLuminance(hex);
      expect(l < 0.1655 || l > 0.2062).toBe(true);
    }
  });

  it('chaque teinte porte un nom lisible unique', () => {
    const names = CLUB_ACCENT_FAMILIES.flatMap((f) => f.shades.map((s) => s.name));
    expect(new Set(names).size).toBe(24);
    for (const n of names) expect(n).toMatch(/^[A-ZÀ-Ÿ]/);
  });

  it('le bleu de marque fait partie du catalogue', () => {
    expect(CLUB_ACCENT_HEXES).toContain(ACCENTS.blue);
  });
});

describe('auditAccent', () => {
  it('accepte les 24 teintes du catalogue sans avertissement', () => {
    for (const hex of CLUB_ACCENT_HEXES) {
      const a = auditAccent(hex);
      expect(a.warnings).toEqual([]);
      expect(a.ok).toBe(true);
    }
  });

  it('signale un hex mal formé', () => {
    for (const bad of ['', 'bleu', '#12345', '#gggggg', '5e93da']) {
      const a = auditAccent(bad);
      expect(a.ok).toBe(false);
      expect(a.warnings).toContain('INVALID');
    }
  });

  it('accepte la forme #RGB courte et la casse majuscule', () => {
    expect(auditAccent('#09C').ok).toBe(true);
    expect(auditAccent('#096ACA').ok).toBe(true);
  });

  // #767676 a une luminance de 0,1812 : en pleine bande morte, le meilleur contraste
  // atteignable est 4,20:1.
  it('signale une teinte de la bande morte (aucune encre à 4,5:1)', () => {
    expect(auditAccent('#767676').warnings).toContain('LOW_CONTRAST');
  });

  it('signale le blanc et le noir, qui se confondent avec le fond d’un des deux thèmes', () => {
    expect(auditAccent('#ffffff').warnings).toContain('INVISIBLE_ON_SURFACE');
    expect(auditAccent('#000000').warnings).toContain('INVISIBLE_ON_SURFACE');
  });

  it('signale une teinte quasi identique à la couleur d’erreur', () => {
    expect(auditAccent('#ff7b4e').warnings).toContain('LOOKS_LIKE_ERROR');
  });

  // Garde-fou : la famille Braise est proposée EXPRÈS. L'avertissement ne doit se
  // déclencher que sur une quasi-copie du coral, jamais sur une orange légitime.
  it('ne signale aucune teinte Braise du catalogue', () => {
    for (const hex of ['#be3e1e', '#e15e3f', '#ff8162', '#ffb5a3']) {
      expect(auditAccent(hex).warnings).not.toContain('LOOKS_LIKE_ERROR');
    }
  });

  it('propose toujours une teinte du catalogue comme repli', () => {
    for (const hex of ['#ffffff', '#000000', '#ff7b4e', 'nawak']) {
      expect(CLUB_ACCENT_HEXES).toContain(auditAccent(hex).nearest);
    }
  });

  it('la teinte proposée est la plus proche du catalogue', () => {
    expect(auditAccent('#0a6bcb').nearest).toBe('#096aca');
    expect(auditAccent('#5bdf87').nearest).toBe('#5ae088');
  });

  // Cohérence produit : le bouton « Revenir au thème Palova par défaut » ne doit pas poser
  // une couleur que l'audit signale aussitôt. L'ancien défaut lime (#d6ff3f) échouait ici
  // (1,15:1 face à une surface claire) — d'où le passage au bleu de marque.
  it('le défaut de marque ne déclenche aucun avertissement', () => {
    expect(auditAccent(ACCENTS.blue).warnings).toEqual([]);
  });
});
