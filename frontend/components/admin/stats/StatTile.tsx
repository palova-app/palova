'use client';
import { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, shade, tintInk } from '@/lib/theme/theme';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * LA tuile de chiffre du back-office fiche membre. Les trois onglets du détail en posaient
 * chacun une rangée avec la même `StatCard` plate (libellé gris, gros nombre, indice) : rien
 * n'y distinguait un compteur d'un montant, et aucune ne disait si le chiffre MONTE.
 *
 * Elle porte donc, en plus du chiffre : une teinte de notion (pastille + glyphe), un indice,
 * une variation signée, et une micro-courbe optionnelle.
 *
 * ⚠️ **La couleur ne porte jamais seule le sens** : la variation s'écrit avec son signe
 * (↑ +23 %, ↓ −12 %) et son texte, exactement comme les jetons de la caisse s'accompagnent
 * du ✓ ou du mot « Soldé ». Un club peut choisir un accent vert ou rouge.
 * ⚠️ **Le chiffre est du TEXTE, il prend une encre de texte** (`th.text`, `th.danger`,
 * `th.accent`), jamais la teinte décorative de la pastille — `ACCENTS.emerald` fait 2,7:1
 * sur blanc, `ACCENTS.coral` 2,6:1.
 * ⚠️ `data-tile` est l'ancre des tests : le libellé vit dans une rangée d'en-tête, donc
 * `closest('div')` depuis le libellé ne contient PAS la valeur.
 */
/**
 * ⚠️ `due` et `danger` ont la même valeur aujourd'hui mais restent DISTINCTS (règle de la
 * caisse) : devoir de l'argent n'est pas une erreur, et `grep 'due'` doit dire où vit l'argent.
 */
export type TileTone = 'neutral' | 'accent' | 'danger' | 'good' | 'due';

export interface TileTrend {
  /** Variation déjà formatée, sans le signe (« 23 % », « 40 € »). */
  value: string;
  /** Sens : positif = en hausse. `null` = variation non calculable (on n'écrit alors rien). */
  up: boolean | null;
  /** Ce à quoi on compare (« vs 90 j précédents »). */
  since: string;
  /** Une hausse n'est pas toujours une bonne nouvelle (annulations, reste dû). */
  goodWhenUp?: boolean;
}

export function StatTile({
  label, value, unit, hint, tone = 'neutral', icon, tint, trend, chart, compact,
}: {
  label: string;
  value: string | number;
  unit?: string;
  hint?: ReactNode;
  tone?: TileTone;
  icon?: IconName;
  /** Teinte de repérage (pastille + glyphe). Défaut : l'accent du club. */
  tint?: string;
  trend?: TileTrend;
  /** Micro-graphe posé en pied de tuile (sparkline, bande de semaines…). */
  chart?: ReactNode;
  compact?: boolean;
}) {
  const { th } = useTheme();
  const t = tint ?? th.accent;
  const ink = tone === 'danger' ? th.danger : tone === 'due' ? th.due
    : tone === 'good' ? th.settled : tone === 'accent' ? th.accentInk : th.text;

  return (
    <div
      data-tile
      style={{
        flex: 1, minWidth: compact ? 0 : 168, background: th.surface, borderRadius: 18,
        padding: compact ? '13px 15px' : '15px 17px',
        boxShadow: `${th.shadow}, inset 0 0 0 1px ${th.line}`,
        display: 'flex', flexDirection: 'column', gap: compact ? 8 : 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon && (
          <span aria-hidden style={{
            width: 24, height: 24, borderRadius: 8, flexShrink: 0, background: `${t}24`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name={icon} size={14} color={tintInk(th.mode, t)} />
          </span>
        )}
        <span style={{
          fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.5,
          textTransform: 'uppercase', color: th.textMute, lineHeight: 1.25,
        }}>{label}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, flexWrap: 'wrap' }}>
        <span style={{
          fontFamily: th.fontDisplay, fontWeight: 700, fontSize: compact ? 24 : 30, lineHeight: 0.95,
          color: ink, letterSpacing: -0.5, fontVariantNumeric: 'tabular-nums',
        }}>{value}</span>
        {unit && <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, fontWeight: 600 }}>{unit}</span>}
        {trend && trend.up != null && <TrendChip trend={trend} />}
      </div>

      {hint != null && (
        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, lineHeight: 1.35 }}>{hint}</div>
      )}
      {chart != null && <div style={{ marginTop: 'auto', paddingTop: 4 }}>{chart}</div>}
    </div>
  );
}

/** Pastille de variation : glyphe + signe + valeur, puis la période en petit sous la tuile. */
function TrendChip({ trend }: { trend: TileTrend }) {
  const { th } = useTheme();
  const good = trend.up === (trend.goodWhenUp ?? true);
  const tintColor = good ? ACCENTS.emerald : ACCENTS.coral;
  return (
    <span
      title={`${trend.up ? 'en hausse' : 'en baisse'} ${trend.since}`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 3, borderRadius: 999,
        padding: '2px 8px', background: `${tintColor}22`,
        fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700,
        color: th.mode === 'daylight' ? shade(tintColor, 0.58) : tintColor,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span aria-hidden>{trend.up ? '↑' : '↓'}</span>
      {trend.up ? '+' : '−'}{trend.value}
    </span>
  );
}

/**
 * Rangée de tuiles.
 * ⚠️ **Une GRILLE, jamais un `flex-wrap`** : en flex, les tuiles de la dernière ligne s'étirent
 * pour la remplir — sept tuiles sur une rangée de six donnaient une septième tuile large de
 * toute la page, son chiffre perdu à gauche de 1 200 px de vide.
 * ⚠️ **`auto-fill`, jamais `auto-fit`** : `auto-fit` replie les pistes vides et ramène le même
 * étirement. La largeur d'une tuile ne doit jamais dépendre du nombre de tuiles (même raison
 * qu'au catalogue d'offres).
 * ⚠️ **Un seul plancher, pas de media query** : 158 px tient deux colonnes sur un téléphone et
 * en donne huit sur un écran large — et surtout, ça reste un style inline. Une règle ajoutée à
 * `globals.css` n'était pas reprise par le chunk CSS de Turbopack sans redémarrer le serveur
 * de dev (piège déjà rencontré) : invisible en test, visible en capture.
 */
export function TileRow({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))', gap: 12, ...style,
    }}>{children}</div>
  );
}
