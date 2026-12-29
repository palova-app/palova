import { PANEL_COPY, CLUB_PANEL_LINE, clubPanelWash, clubPanelCoverScrim } from '../../../lib/session/authShell';

describe('authShell helpers', () => {
  describe('clubPanelCoverScrim', () => {
    it('le voile part transparent et devient OPAQUE avant le premier texte', () => {
      const bg = clubPanelCoverScrim('#7a4dd8');
      // Haut du panneau : photo nue.
      expect(bg).toContain('rgba(255,255,255,0) 0%');
      // ⚠️ Le fondu doit être terminé (couleur pleine, sans alpha) au plus tard à 45% :
      // au-delà commence le bloc nom + accroche, en encre sombre fixe.
      // Le dernier arrêt AVANT la borne basse du lavis : c'est là que le voile devient plein.
      // (Ne pas viser la 1ʳᵉ occurrence : elle est imbriquée dans le color-mix du fondu.)
      const plein = bg.match(/#fdfdfc\) (\d+)%, color-mix\(in srgb, #7a4dd8 30%/);
      expect(plein).not.toBeNull();
      expect(Number(plein![1])).toBeLessThanOrEqual(45);
    });

    it('⚠️ fondu depuis du BLANC transparent, jamais le mot-clé `transparent`', () => {
      // `transparent` = rgba(0,0,0,0) : le dégradé passerait par du gris sale
      // avant d'atteindre un lavis quasi blanc.
      const bg = clubPanelCoverScrim('#7a4dd8');
      expect(bg).not.toMatch(/[ ,(]transparent[ ,)]/);
    });
  });

  it('clubPanelWash : dégradé clair contenant l\'accent (jamais de panneau sombre)', () => {
    const wash = clubPanelWash('#7a4dd8');
    expect(wash).toMatch(/^linear-gradient\(115deg,/);
    expect(wash).toContain('color-mix');
    // L'accent apparaît deux fois (les deux bornes du dégradé), toujours mixé vers le blanc.
    expect(wash.match(/#7a4dd8/g)).toHaveLength(2);
  });

  it('PANEL_COPY : les deux audiences ont headline, ligne et 3 chips icônés', () => {
    for (const audience of ['player', 'club'] as const) {
      const copy = PANEL_COPY[audience];
      expect(copy.headline.length).toBeGreaterThan(0);
      expect(copy.line.length).toBeGreaterThan(0);
      expect(copy.chips).toHaveLength(3);
      for (const chip of copy.chips) {
        expect(chip.icon.length).toBeGreaterThan(0);
        expect(chip.label.length).toBeGreaterThan(0);
      }
    }
  });

  it('CLUB_PANEL_LINE : ligne dédiée à l\'identité club', () => {
    expect(CLUB_PANEL_LINE).toContain('tournois');
  });
});
