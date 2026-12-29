'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { PALETTE_KEYS, TOURNOI_PALETTES, resolvePaletteKey, type TournoiPaletteKey } from '@/lib/tournament/tournamentPalette';
import { RADIUS_TAP, figure, signatureMark, tintsFor } from '@/lib/tournament/tournamentTheme';

/**
 * **Le choix de la couleur de l'épreuve.**
 *
 * ⚠️ **Chaque choix se montre par ses COULEURS, pas par son nom.** « Framboise » ne dit rien de
 * ce que le juge-arbitre verra sur son tableau huit heures durant : la pastille porte donc les
 * teintes réelles du jeu — la couleur de tête en pavé, et les trois notions qu'elle réassigne
 * (prêt, terrain, tête de série) en points. Le nom reste, pour pouvoir en parler.
 *
 * ⚠️ **La couleur de tête passe par `signatureMark`**, comme partout : brute le jour,
 * éclaircie la nuit. Une pastille qui montrerait la teinte assombrie de `notionInk` mentirait
 * sur ce qu'on va obtenir.
 */
export function PalettePicker({ value, onChange }: {
  value: string | null | undefined;
  onChange: (k: TournoiPaletteKey) => void;
}) {
  const { th } = useTheme();
  const current = resolvePaletteKey(value);

  return (
    <div role="radiogroup" aria-label="Couleur du tournoi" style={{ display: 'flex', gap: 6 }}>
      {PALETTE_KEYS.map((k) => {
        const p = TOURNOI_PALETTES[k];
        const t = tintsFor(p);
        const on = k === current;
        const head = signatureMark(th.mode, p.signature);
        return (
          <button key={k} type="button" role="radio" aria-checked={on} onClick={() => onChange(k)}
            className="pl-sheet-tap"
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, flex: '1 1 auto', whiteSpace: 'nowrap', cursor: 'pointer',
              border: 'none', borderRadius: RADIUS_TAP, padding: '8px 8px',
              // ⚠️ Le choix actif est un aplat de SA couleur : c'est le seul endroit du produit
              // où la pastille peut se peindre elle-même sans mentir — elle EST son sujet.
              background: on ? head : th.surface2,
              boxShadow: on ? 'none' : `inset 0 0 0 1px ${th.line}`,
              fontFamily: th.fontUI, fontSize: 13, fontWeight: on ? 650 : 550,
              color: on ? inkOn(head) : th.text,
            }}>
            {/* Les trois notions que ce jeu réassigne, en points. Elles disent ce qui change
                réellement d'une palette à l'autre — le reste (vert, or, corail) ne bouge pas. */}
            <span aria-hidden="true" style={{ display: 'inline-flex', gap: 2 }}>
              {[t.ready, t.court, t.seed].map((c) => (
                <span key={c} style={{ width: 7, height: 7, borderRadius: 999, background: c }} />
              ))}
            </span>
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

/** Le rappel de ce que la palette courante peint — posé sous le sélecteur, en une ligne. */
export function PaletteLegend({ value }: { value: string | null | undefined }) {
  const { th } = useTheme();
  const t = tintsFor(TOURNOI_PALETTES[resolvePaletteKey(value)]);
  const items: [string, string][] = [
    ['prêt à lancer', t.ready], ['terrain', t.court], ['tête de série', t.seed],
  ];
  return (
    <p style={{ ...figure(th, 12), fontFamily: th.fontUI, color: th.textMute, margin: '8px 0 0', lineHeight: 1.6 }}>
      {items.map(([label, c], i) => (
        <span key={label}>
          {i > 0 && ' · '}
          <span aria-hidden="true" style={{
            display: 'inline-block', width: 8, height: 8, borderRadius: 999,
            background: c, marginRight: 5,
          }} />
          {label}
        </span>
      ))}
    </p>
  );
}
