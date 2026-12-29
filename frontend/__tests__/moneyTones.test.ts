import { ACCENTS, BACKGROUND_TINTS, SETTLED_TINT, blend, contrastRatio, inkOn, makeTheme } from '@/lib/theme/theme';
import type { BackgroundTint, Theme, ThemeMode } from '@/lib/theme/theme';

/**
 * Garde des DEUX encres d'argent de la caisse (`th.settled`, `th.due`).
 *
 * Le bug que ce test ferme : la caisse écrivait ses montants avec les teintes VIVES
 * (`ACCENTS.emerald` en « réglé », `ACCENTS.coral` en « reste dû »), qui font 2,69:1 et
 * 2,58:1 sur du blanc — le seuil texte est 4,5:1. Le chiffre le plus important de la page,
 * ce que le client doit payer, était donc le moins lisible de l'écran en mode jour.
 *
 * Même modèle que `helpTints.test.ts` : 4 ambiances × 2 modes, seuil 4,5:1, et une garde
 * non-vacante qui prouve que le test aurait attrapé l'état d'avant.
 */

const MODES: ThemeMode[] = ['daylight', 'floodlit'];
const TINTS = Object.keys(BACKGROUND_TINTS) as BackgroundTint[];

/** Les 4 fonds sur lesquels un montant est réellement posé : page, carte, creux, creux appuyé. */
const grounds = (th: Theme) => [th.bg, th.surface, th.surface2, th.surfaceHi];

const themes = (mode: ThemeMode) => TINTS.map((tint) => makeTheme(mode, { tint }));

/** Distance RVB² — voisine de celle qu'utilise `auditAccent` pour flairer un accent-erreur. */
function rgbDistance(a: string, b: string): number {
  const p = (h: string) => parseInt(h.replace('#', ''), 16);
  const [x, y] = [p(a), p(b)];
  const d = (s: number) => (((x >> s) & 255) - ((y >> s) & 255)) ** 2;
  return d(16) + d(8) + d(0);
}

describe('encres d’argent de la caisse', () => {
  it.each(MODES)('th.settled tient 4,5:1 sur les 4 ambiances × 4 fonds en %s', (mode) => {
    for (const th of themes(mode)) {
      for (const ground of grounds(th)) expect(contrastRatio(th.settled, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(MODES)('th.due tient 4,5:1 sur les 4 ambiances × 4 fonds en %s', (mode) => {
    for (const th of themes(mode)) {
      for (const ground of grounds(th)) expect(contrastRatio(th.due, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  // La tuile réglée et le bandeau « Soldé » posent l'encre sur un lavis de sa PROPRE teinte
  // (`${SETTLED_TINT}14`, soit 8 %) : le fond n'est plus neutre, il tire vers le vert.
  it.each(MODES)('l’encre soldé tient 4,5:1 sur son propre lavis à 8 %% en %s', (mode) => {
    for (const th of themes(mode)) {
      expect(contrastRatio(th.settled, blend(SETTLED_TINT, th.surface, 0.078))).toBeGreaterThanOrEqual(4.5);
    }
  });

  /**
   * ⚠️ PAS de garde à 3:1 sur le remplissage de jauge, et c'est délibéré : mesuré, il fait
   * 2,22:1 sur `surfaceHi` en mode clair. Le seuil non-texte de WCAG 1.4.11 vise les objets
   * graphiques « nécessaires à la compréhension » — or chaque jauge de la caisse est doublée
   * du montant écrit en toutes lettres à côté d'elle (« encaissé X / reste Y », « Payé X sur
   * Y »). L'exiger ici obligerait à assombrir les jauges de tout le back-office pour une
   * information qui n'est portée par aucune d'elles seule.
   * ⇒ Si un jour une jauge devient le SEUL porteur d'une information, ce test doit revenir.
   */

  /**
   * Les pastilles pleines (✓ d'une tuile réglée, initiales du planning) posent une encre SUR
   * `th.settled`. ⚠️ Elle doit venir d'`inkOn`, jamais d'un `#fff` en dur : en mode nuit
   * `settled` redevient le vert vif, où le blanc retombe au 2,69:1 qu'on vient de corriger.
   */
  it.each(MODES)('une pastille pleine « soldé » porte une encre lisible en %s', (mode) => {
    for (const th of themes(mode)) expect(contrastRatio(inkOn(th.settled), th.settled)).toBeGreaterThanOrEqual(4.5);
  });

  it('vérification non-vacante : le blanc en dur échouait sur la pastille en mode nuit', () => {
    expect(contrastRatio('#ffffff', makeTheme('floodlit').settled)).toBeLessThan(4.5);
  });

  /**
   * ⚠️ Le CONTRASTE ne sert PAS à vérifier que les deux encres se distinguent l'une de
   * l'autre : `contrastRatio(settled, due)` vaut 1,11:1 en clair, parce que deux encres de
   * luminance voisine n'ont par construction aucun contraste entre elles. C'est une distance
   * de TEINTE qu'il faut ici — doublée, dans le produit, du ✓ et du mot, qui portent le sens
   * quand la couleur ne le peut pas (un club à accent vert, par exemple).
   */
  it.each(MODES)('soldé et dû restent deux teintes distinctes en %s', (mode) => {
    const th = makeTheme(mode);
    expect(rgbDistance(th.settled, th.due)).toBeGreaterThanOrEqual(5000);
  });

  it('vérification non-vacante : les teintes vives échouaient en mode clair', () => {
    expect(contrastRatio(ACCENTS.emerald, '#ffffff')).toBeLessThan(4.5);
    expect(contrastRatio(ACCENTS.coral, '#ffffff')).toBeLessThan(4.5);
  });
});
