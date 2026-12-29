'use client';
import { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, blend, shade, tintInk } from '@/lib/theme/theme';

/**
 * ── Les primitives graphiques du back-office ────────────────────────────────────────────
 *
 * Un même vocabulaire pour les trois onglets de la fiche membre (et pour qui en aura besoin
 * ailleurs) : colonnes empilées, micro-courbe, barre de répartition, bande de semaines,
 * classement, cadran. Rien d'autre à dessiner à la main dans une page.
 *
 * Les règles tenues ici, une fois pour toutes :
 * ⚠️ **Une valeur non nulle ne rend JAMAIS un mark invisible** — plancher de 3 px : « 1 résa »
 *    dans un mois qui en a vu 12 doit rester une colonne qu'on voit, pas un trait.
 * ⚠️ **Le texte porte une encre de texte**, jamais la teinte de sa série (`tintInk` quand il
 *    faut teinter un libellé) : `ACCENTS.emerald` fait 2,7:1 sur blanc.
 * ⚠️ **Deux séries ⇒ légende**, toujours, et un écart de 2 px entre deux aplats empilés pour
 *    que la frontière se voie sans liseré.
 * ⚠️ **Les colonnes sont du HTML, pas du SVG** : un SVG étiré (`preserveAspectRatio="none"`,
 *    seule façon d'avoir une hauteur fixe et une largeur fluide) déforme les coins arrondis et
 *    les libellés. Les courbes, elles, restent en SVG — c'est leur métier.
 */

// ───────────────────────── Colonnes (mois, jours…) ─────────────────────────

export interface ColumnDatum {
  key: string;
  label: string;
  /** Empilées du bas vers le haut ; la dernière porte les coins arrondis. */
  parts: Array<{ key: string; value: number; color: string; label: string }>;
  /** Infobulle complète de la colonne (repli : composée depuis les parts). */
  title?: string;
}

export function ColumnChart({
  data, height = 132, formatValue, average, averageLabel, highlightMax = true, emptyLabel = 'Rien à afficher.',
}: {
  data: readonly ColumnDatum[];
  height?: number;
  formatValue?: (v: number) => string;
  /** Repère horizontal (moyenne, objectif). Dans l'unité des valeurs. */
  average?: number | null;
  averageLabel?: string;
  highlightMax?: boolean;
  emptyLabel?: string;
}) {
  const { th } = useTheme();
  const fmt = formatValue ?? ((v: number) => String(v));
  const totals = data.map((d) => d.parts.reduce((s, p) => s + p.value, 0));
  const max = totals.reduce((m, v) => Math.max(m, v), 0);

  if (data.length === 0 || max === 0) {
    return <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>{emptyLabel}</p>;
  }

  const maxIdx = totals.indexOf(max);
  // Un axe qui s'arrête pile au maximum colle la plus haute colonne au plafond : 12 % d'air
  // au-dessus, pour que l'étiquette du record ait où se poser.
  const scale = max * 1.12;

  return (
    <div>
      <div style={{ position: 'relative', height, display: 'flex', alignItems: 'flex-end', gap: data.length > 18 ? 2 : 5 }}>
        {average != null && average > 0 && average < scale && (
          <div aria-hidden style={{
            position: 'absolute', left: 0, right: 0, bottom: (average / scale) * height,
            borderTop: `1px dashed ${th.lineStrong}`, pointerEvents: 'none',
          }}>
            {averageLabel && (
              <span style={{
                position: 'absolute', right: 0, top: -15, fontFamily: th.fontUI, fontSize: 10.5,
                color: th.textFaint, background: th.surface, padding: '0 3px', whiteSpace: 'nowrap',
              }}>{averageLabel}</span>
            )}
          </div>
        )}
        {data.map((d, i) => {
          const total = totals[i];
          const title = d.title ?? `${d.label} : ${fmt(total)}`;
          return (
            // ⚠️ La colonne est PLAFONNÉE et centrée dans sa cellule : à quatre mois d'historique,
            // des barres en `flex: 1` nu faisaient 300 px de large — un aplat, plus un graphe.
            <div key={d.key} title={title} style={{
              flex: 1, minWidth: 0, maxWidth: 72, margin: '0 auto', height: '100%',
              display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 2, position: 'relative',
            }}>
              {highlightMax && i === maxIdx && total > 0 && (
                <span style={{
                  position: 'absolute', bottom: (total / scale) * height + 4, left: '50%', transform: 'translateX(-50%)',
                  fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, color: th.textMute, whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}>{fmt(total)}</span>
              )}
              {total === 0 ? (
                <span aria-hidden style={{ height: 3, borderRadius: 2, background: th.surface2 }} />
              ) : (
                [...d.parts].reverse().map((p, ri) => {
                  if (p.value <= 0) return null;
                  const h = Math.max(3, (p.value / scale) * height);
                  const isTop = ri === 0;
                  return (
                    <span
                      key={p.key}
                      style={{
                        height: h, background: p.color, display: 'block',
                        borderRadius: isTop ? '4px 4px 2px 2px' : 2,
                      }}
                    />
                  );
                })
              )}
            </div>
          );
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${data.length}, 1fr)`, gap: data.length > 18 ? 2 : 5, marginTop: 7 }}>
        {data.map((d) => (
          <span key={d.key} style={{
            fontFamily: th.fontMono, fontSize: 10, color: th.textFaint, textAlign: 'center',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{d.label}</span>
        ))}
      </div>
    </div>
  );
}

/** Légende partagée par les graphes à plusieurs séries — identité jamais portée par la seule couleur. */
export function ChartLegend({ items }: { items: ReadonlyArray<{ key: string; label: string; color: string; value?: string }> }) {
  const { th } = useTheme();
  return (
    <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
      {items.map((it) => (
        <li key={it.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
          <span aria-hidden style={{ width: 9, height: 9, borderRadius: 3, background: it.color, flexShrink: 0 }} />
          {it.label}
          {it.value != null && <b style={{ color: th.text, fontVariantNumeric: 'tabular-nums' }}>{it.value}</b>}
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── Micro-courbe ─────────────────────────

/**
 * Sparkline : la forme d'une série, sans axe ni valeur. Posée dans une tuile, elle répond à
 * « ça monte ou ça descend ? » — le chiffre exact, c'est la tuile qui le porte.
 */
export function Sparkline({
  values, color, height = 34, label,
}: { values: readonly number[]; color?: string; height?: number; label: string }) {
  const { th } = useTheme();
  const stroke = color ?? th.accent;
  if (values.length < 2) return null;

  const W = 100, H = height;
  const max = Math.max(...values), min = Math.min(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => H - 3 - ((v - min) / span) * (H - 6);
  const line = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const area = `${line} L${W},${H} L0,${H} Z`;
  const lastX = x(values.length - 1), lastY = y(values[values.length - 1]);
  const gid = `spark-${label.replace(/[^a-z0-9]/gi, '')}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none"
      role="img" aria-label={label} style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
        vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r={2.6} fill={stroke} stroke={th.surface} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ───────────────────────── Répartition ─────────────────────────

export interface SplitSlice { key: string; label: string; value: number; color: string; display?: string }

/**
 * Barre de répartition + légende chiffrée. Répond à « en quelles proportions », jamais à
 * « combien exactement » : chaque part porte donc sa valeur écrite dans la légende.
 */
export function SplitBar({
  slices, height = 12, emptyLabel = 'Rien à répartir.', legend = true,
}: { slices: readonly SplitSlice[]; height?: number; emptyLabel?: string; legend?: boolean }) {
  const { th } = useTheme();
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>{emptyLabel}</p>;

  return (
    <div>
      <div style={{ display: 'flex', gap: 2, height, borderRadius: 999, overflow: 'hidden', background: th.surface2 }}>
        {slices.filter((s) => s.value > 0).map((s) => (
          <span
            key={s.key}
            title={`${s.label} : ${s.display ?? s.value} (${Math.round((s.value / total) * 100)} %)`}
            style={{ flex: s.value, background: s.color, minWidth: 3, borderRadius: 3 }}
          />
        ))}
      </div>
      {legend && (
        <ChartLegend items={slices.filter((s) => s.value > 0).map((s) => ({
          key: s.key, label: s.label, color: s.color,
          value: `${s.display ?? s.value} · ${Math.round((s.value / total) * 100)} %`,
        }))} />
      )}
    </div>
  );
}

// ───────────────────────── Bande de semaines ─────────────────────────

/**
 * Régularité : une case par semaine, du plus ancien au plus récent — le sens de lecture est
 * écrit sous la bande (même règle que la bande de forme du bilan joueur : dix pastilles se
 * lisent dans les deux sens, et « trois semaines vides » à gauche ou à droite ne raconte pas
 * la même histoire).
 */
export function WeekStrip({
  cells, label,
}: { cells: ReadonlyArray<{ index: number; startMs: number; count: number }>; label?: string }) {
  const { th } = useTheme();
  const max = cells.reduce((m, c) => Math.max(m, c.count), 0);
  const fmt = (ms: number) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(ms));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {cells.map((c) => {
          const intensity = max > 0 ? c.count / max : 0;
          return (
            <span
              key={c.index}
              title={c.count === 0 ? `Semaine du ${fmt(c.startMs)} : rien` : `Semaine du ${fmt(c.startMs)} : ${c.count} résa${c.count > 1 ? 's' : ''}`}
              style={{
                flex: 1, minWidth: 12, height: 24, borderRadius: 6,
                background: c.count === 0 ? th.surface2 : blend(th.accent, th.surface, 0.35 + intensity * 0.65),
                boxShadow: c.count === 0 ? `inset 0 0 0 1px ${th.line}` : 'none',
              }}
            />
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: th.fontUI, fontSize: 11, color: th.textFaint }}>
        <span>{label ?? `${cells.length} dernières semaines`}</span>
        <span>cette semaine →</span>
      </div>
    </div>
  );
}

// ───────────────────────── Classement ─────────────────────────

/**
 * Classement à barres (partenaires, terrains, jours) : le nom, la barre, la valeur. Les barres
 * sont relatives au premier, pas au total — on compare des rangs, pas des parts.
 */
export function RankBars({
  rows, color, emptyLabel = 'Rien à classer.',
}: {
  rows: ReadonlyArray<{ key: string; label: string; value: number; display?: string; note?: string; avatar?: ReactNode }>;
  color?: string;
  emptyLabel?: string;
}) {
  const { th } = useTheme();
  const tint = color ?? th.accent;
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  if (rows.length === 0 || max === 0) {
    return <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>{emptyLabel}</p>;
  }
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map((r) => (
        <li key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {r.avatar}
          <span style={{ minWidth: 0, flex: '0 0 34%', display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            {r.note && <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>{r.note}</span>}
          </span>
          <span aria-hidden style={{ flex: 1, height: 8, borderRadius: 999, background: th.surface2, minWidth: 40, overflow: 'hidden' }}>
            <span style={{ display: 'block', width: `${Math.max(4, (r.value / max) * 100)}%`, height: '100%', background: tint, borderRadius: 999 }} />
          </span>
          <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, fontVariantNumeric: 'tabular-nums', flexShrink: 0, minWidth: 30, textAlign: 'right' }}>
            {r.display ?? r.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── Cadran ─────────────────────────

/**
 * Cadran d'une note sur 100. **Jamais seul** : ce qui le compose est rendu à côté de lui
 * (cf. `engagement()`), sinon c'est un chiffre qu'on subit.
 */
export function ScoreDial({ score, color, caption, size = 118 }: { score: number; color: string; caption?: string; size?: number }) {
  const { th } = useTheme();
  const R = size / 2 - 9;
  const C = 2 * Math.PI * R;
  const pct = Math.max(0, Math.min(100, score));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Note d’engagement : ${pct} sur 100`}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke={th.surface2} strokeWidth={9} />
          <circle
            cx={size / 2} cy={size / 2} r={R} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round"
            strokeDasharray={`${((pct / 100) * C).toFixed(2)} ${C.toFixed(2)}`}
          />
        </g>
        <text x={size / 2} y={size / 2 - 2} textAnchor="middle" dominantBaseline="central"
          fontFamily={th.fontDisplay} fontSize={30} fontWeight={700} fill={th.text}>{pct}</text>
        <text x={size / 2} y={size / 2 + 19} textAnchor="middle" dominantBaseline="central"
          fontFamily={th.fontUI} fontSize={10.5} fontWeight={600} fill={th.textFaint}>/ 100</text>
      </svg>
      {caption && (
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: tintInk(th.mode, color), textAlign: 'center' }}>{caption}</span>
      )}
    </div>
  );
}

/** Jauge horizontale nommée — un facteur de la note, avec sa valeur en clair. */
export function FactorBar({ label, pct, detail, color }: { label: string; pct: number; detail: string; color: string }) {
  const { th } = useTheme();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontFamily: th.fontUI, fontSize: 12.5 }}>
        <span style={{ fontWeight: 600, color: th.text }}>{label}</span>
        <span style={{ color: th.textFaint, fontSize: 11.5 }}>{detail}</span>
        <span style={{ marginLeft: 'auto', fontWeight: 700, color: th.textMute, fontVariantNumeric: 'tabular-nums' }}>{pct}</span>
      </div>
      <span aria-hidden style={{ height: 6, borderRadius: 999, background: th.surface2, overflow: 'hidden', display: 'block' }}>
        <span style={{ display: 'block', height: '100%', width: `${Math.max(2, pct)}%`, background: color, borderRadius: 999 }} />
      </span>
    </div>
  );
}

/** Bandeau d'information neutre (phrase de lecture sous un graphe). */
export function ChartNote({ children, tone }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  const { th } = useTheme();
  const tint = tone === 'warn' ? ACCENTS.coral : th.accent;
  const style: CSSProperties = {
    display: 'flex', gap: 8, alignItems: 'flex-start', borderRadius: 12, padding: '9px 12px',
    background: `${tint}14`, boxShadow: `inset 0 0 0 1px ${tint}33`,
    fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.45,
    color: tone === 'warn' ? th.danger : th.mode === 'daylight' ? shade(tint, 0.66) : th.text,
  };
  return <div style={style}>{children}</div>;
}
