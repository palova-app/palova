import { adminH1, kicker, makeTheme, moneyStyle } from '@/lib/theme/theme';
import type { MoneySize } from '@/lib/theme/theme';

/**
 * Garde des helpers typographiques de la caisse. Ce qu'ils empêchent de revenir : un montant
 * écrit de sept façons, dont deux sans `tabular-nums` là où deux chiffres sont empilés.
 */

const SIZES: MoneySize[] = ['display', 'xl', 'md', 'inline'];
const th = makeTheme('daylight');

describe('moneyStyle', () => {
  it.each(SIZES)('%s est TOUJOURS tabulaire — c’est tout l’intérêt', (size) => {
    expect(moneyStyle(th, size).fontVariantNumeric).toBe('tabular-nums');
  });

  it.each(SIZES)('%s porte fontDisplay (contrat documenté du fichier)', (size) => {
    expect(moneyStyle(th, size).fontFamily).toBe(th.fontDisplay);
  });

  it('les tons piochent les jetons d’argent, jamais une couleur en dur', () => {
    expect(moneyStyle(th, 'md', 'due').color).toBe(th.due);
    expect(moneyStyle(th, 'md', 'settled').color).toBe(th.settled);
    expect(moneyStyle(th, 'md', 'mute').color).toBe(th.textMute);
    expect(moneyStyle(th, 'md').color).toBe(th.text);
  });

  // Un montant dans une phrase ne doit ni grossir ni s'engraisser : il crèverait la phrase.
  it('inline n’impose ni taille ni graisse — il hérite du texte qui le porte', () => {
    const s = moneyStyle(th, 'inline');
    expect(s.fontSize).toBeUndefined();
    expect(s.fontWeight).toBeUndefined();
    expect(s.letterSpacing).toBeUndefined();
  });

  it('l’interlettrage négatif ne va qu’aux GROS nombres', () => {
    expect(moneyStyle(th, 'display').letterSpacing).toBe(-0.5);
    expect(moneyStyle(th, 'xl').letterSpacing).toBe(-0.5);
    expect(moneyStyle(th, 'md').letterSpacing).toBeUndefined();
  });

  it('aucune graisse 800 — la graisse suit le rôle, pas la taille', () => {
    for (const size of SIZES) expect(moneyStyle(th, size).fontWeight).not.toBe(800);
  });
});

describe('kicker', () => {
  it('une seule écriture des capitales : 11 / 700 / 0,5', () => {
    expect(kicker(th)).toMatchObject({ fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' });
  });

  // `QUEUE_TOP_OFFSET` dérive à la main de la hauteur des en-têtes de la file : si `kicker`
  // imposait une hauteur de ligne ou un espacement, les deux colonnes se désaligneraient.
  it('ne pose NI lineHeight NI padding (QUEUE_TOP_OFFSET en dépend)', () => {
    const k = kicker(th) as Record<string, unknown>;
    expect(k.lineHeight).toBeUndefined();
    expect(k.padding).toBeUndefined();
  });
});

describe('adminH1', () => {
  it('codifie le titre de page existant sans le changer', () => {
    expect(adminH1(th)).toMatchObject({ fontSize: 34, fontWeight: 600, letterSpacing: -0.5, color: th.text });
  });
});
