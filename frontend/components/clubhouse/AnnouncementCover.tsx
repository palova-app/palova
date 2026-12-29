'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import type { Cover, CoverMotif } from '@/lib/club/announcementCover';

// Le motif de fond d'une diapo sans affiche. Décoratif : toutes les décisions viennent de
// `coverFor` (lib/club/announcementCover.ts), ce composant ne fait que les dessiner.
//
// Le tracé est ANALYTIQUE dans un viewBox fixe et posé en `slice` : rien n'est mesuré, donc
// aucun ResizeObserver ni recalage — le motif déborde le cadre par construction, comme la balle
// en filigrane de ClubShowcase.

const VIEW_W = 400;
const VIEW_H = 340;

/** Densité 0..2 → nombre de répétitions du motif. */
const REPEATS = [4, 5, 7];

function bracket(): string[] {
  // Arbre 8→4→2→1, mêmes coudes que DrawConnectors. Colonnes à 30 / 130 / 230 / 330.
  return [
    'M30 20 H80 V40 H130', 'M30 60 H80 V40',
    'M30 100 H80 V120 H130', 'M30 140 H80 V120',
    'M30 180 H80 V200 H130', 'M30 220 H80 V200',
    'M30 260 H80 V280 H130', 'M30 300 H80 V280',
    'M130 40 H180 V80 H230', 'M130 120 H180 V80',
    'M130 200 H180 V240 H230', 'M130 280 H180 V240',
    'M230 80 H280 V160 H330', 'M230 240 H280 V160',
    'M330 160 H400',
  ];
}

function arcs(n: number): string[] {
  // Trajectoires de balle : arcs concentriques depuis le coin bas-gauche.
  return Array.from({ length: n }, (_, i) => {
    const r = 90 + i * 46;
    return `M-20 ${VIEW_H} A${r} ${r} 0 0 1 ${-20 + r} ${VIEW_H - r}`;
  });
}

function stripes(n: number): string[] {
  // Obliques régulières, débordant des deux côtés.
  const step = 78;
  return Array.from({ length: n + 3 }, (_, i) => {
    const x = -140 + i * step;
    return `M${x} ${VIEW_H + 40} L${x + 220} -40`;
  });
}

const MOTIF_PATHS: Record<CoverMotif, (n: number) => string[]> = {
  bracket: () => bracket(),
  arcs,
  stripes,
  grid: () => [],   // la trame est en <circle>, pas en <path>
};

export function AnnouncementCover({ cover }: { cover: Cover }) {
  const { th } = useTheme();
  const color = cover.tint === 'accent' ? th.accent : cover.tint === 'coral' ? ACCENTS.coral : ACCENTS.apricot;
  const n = REPEATS[cover.density];
  const paths = MOTIF_PATHS[cover.motif](n);

  // Trame de points : une grille régulière + un grand cercle, en <circle> plutôt qu'en tracé.
  const dots = cover.motif === 'grid'
    ? Array.from({ length: 8 * 6 }, (_, i) => ({ cx: 18 + (i % 8) * 52, cy: 22 + Math.floor(i / 8) * 56 }))
    : [];

  return (
    <svg
      data-motif={cover.motif}
      aria-hidden="true"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMaxYMid slice"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 0, pointerEvents: 'none' }}
    >
      <g transform={`rotate(${cover.rotate} ${VIEW_W / 2} ${VIEW_H / 2})`}>
        {paths.length > 0 && (
          <g fill="none" stroke={color} strokeOpacity={cover.motif === 'stripes' ? 0.14 : 0.17}
            strokeWidth={cover.motif === 'stripes' ? 7 : 2} strokeLinecap="round">
            {paths.map((d, i) => <path key={i} d={d} />)}
          </g>
        )}
        {dots.length > 0 && (
          <g fill={color} fillOpacity={0.26}>
            {dots.map((p, i) => <circle key={i} cx={p.cx} cy={p.cy} r={2.4} />)}
            <circle cx={318} cy={82} r={92} fill="none" stroke={color} strokeOpacity={0.3} strokeWidth={2} />
          </g>
        )}
        {cover.motif === 'bracket' && <circle cx={330} cy={160} r={7} fill={color} fillOpacity={0.22} />}
      </g>
    </svg>
  );
}
