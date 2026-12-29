import { WIZ } from '@/components/onboarding/wizardUi';
import { HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';

describe('palette du wizard', () => {
  // Emil a fait retirer les grands aplats sombres de la vitrine le 2026-07-06. Le wizard était le
  // dernier — et il est en plus la PREMIÈRE impression du produit, juste avant un admin clair.
  it('n’est plus un aplat sombre : l’encre est celle des surfaces « moment »', () => {
    expect(WIZ.text).toBe(HERO_INK);
    expect(WIZ.mute).toBe(HERO_INK_MUTED);
    expect(WIZ.bg).not.toBe('#0d1017');
  });

  // ⚠️ Contour et texte discret étaient des BLANCS translucides, calibrés pour du texte blanc sur
  // fond sombre. Sur un lavis clair ils seraient invisibles : ce doivent être des encres.
  it('contour et texte discret sont des encres, plus des blancs translucides', () => {
    for (const token of [WIZ.line, WIZ.faint]) {
      expect(token).not.toMatch(/rgba\(255,\s*255,\s*255/);
      expect(token).toMatch(/rgba\(24,\s*21,\s*14/);
    }
  });

  // La SURFACE d'un champ, elle, doit rester plus claire que le fond pour ressortir : sur un
  // lavis clair c'est bien un blanc translucide qu'il faut, pas une encre.
  it('la surface des champs éclaircit le lavis', () => {
    expect(WIZ.card).toMatch(/rgba\(255,\s*255,\s*255/);
  });

  // ⚠️ Le message d'erreur était une pêche pâle (#ffb59d), lisible sur noir et invisible sur un
  // lavis clair. Un message d'erreur illisible est pire que pas de message : c'est l'encre
  // d'erreur du thème CLAIR qu'il faut ici, le wizard étant une surface claire fixe.
  it('l’encre d’erreur est lisible sur fond clair', () => {
    expect(WIZ.danger).toBe('#b23c17');
  });
});
