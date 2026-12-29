'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { BracketTree as Tree } from '@/lib/tournament/tournamentDraw';
import { GOLD, heading } from '@/lib/tournament/tournamentTheme';
import { MatchCard, matchMetrics } from './MatchCard';
import type { AnyDrawMatch } from './DrawMatchCard';

/**
 * Mesures de colonne d'un arbre. Exportées parce qu'un empilement d'arbres (les blocs de
 * classement) doit poser SA ligne de titres sur la même grille de colonnes — sans réinventer
 * des nombres qui dériveraient au premier réglage.
 *
 * `minCol` : largeur plancher d'une colonne. En dessous, un nom de binôme n'a plus la place
 * d'exister ; l'arbre déborde alors son cadre et DÉFILE plutôt que de se comprimer — à 390 px,
 * comprimer ne laissait que les numéros de série et les scores.
 * `maxCol` : plafond, sans lequel un bloc large étirait ses lignes sur 500 px pour deux noms.
 */
export function bracketMetrics(compact?: boolean): { gutter: number; minCol: number; maxCol: number } {
  return compact
    ? { gutter: 20, minCol: 190, maxCol: 330 }
    : { gutter: 26, minCol: 225, maxCol: 440 };
}

/** La largeur naturelle d'un arbre de `n` colonnes — au-delà, il ne s'étire plus, il se cale. */
export function bracketNaturalWidth(nCols: number, compact?: boolean): number {
  const { gutter, maxCol } = bracketMetrics(compact);
  return nCols * maxCol + Math.max(0, nCols - 1) * gutter;
}

/**
 * UN TABLEAU CLASSIQUE — la forme en arbre des feuilles imprimées : les matchs d'un tour se
 * réduisent de moitié au tour suivant, chaque match se centre entre ses deux matchs amont, et un
 * coude les relie.
 *
 * La géométrie est ANALYTIQUE, jamais mesurée. Avec un pas `P₀ = BOX + GAP` au premier tour :
 *   pas du tour r        Pᵣ = 2ʳ · P₀        (l'espacement double à chaque tour)
 *   décalage haut        Tᵣ = (2ʳ − 1) · P₀/2
 *   centre du match j    Tᵣ + BOX/2 + j · Pᵣ
 * Le centre d'un match tombe alors au milieu de ses deux amonts *par construction* : les coudes
 * sont symétriques sans `ResizeObserver` ni recalage.
 *
 * Ne s'applique QU'À un arbre de `bracketTrees()` : le plateau entier n'est pas un arbre (chaque
 * match a deux sorties), seule la chaîne des vainqueurs en est un.
 *
 * ⚠️ **L'ENCRE TRACE L'AVANCEMENT.** Un coude dont le match amont est joué est repassé à l'encre
 * pleine ; les autres restent un filet gris. Sur un plateau en cours, on lit donc d'un coup d'œil
 * jusqu'où le tournoi est allé — c'est ce que fait un juge-arbitre au stylo sur la planche
 * punaisée, et c'est la raison d'être de toute la refonte du 2026-09-21. Ne pas remplacer ça par
 * une couleur de fond sur les matchs joués : c'est exactement ce qui a été enlevé.
 */
export function BracketTree({ tree, all, onTapMatch, litIds, dim, onTapTeam, compact, offsetRounds, hideHeader, noScroll }: {
  tree: Tree;
  /** Tous les matchs du tableau — nécessaire pour numéroter et nommer les provenances. */
  all: AnyDrawMatch[];
  onTapMatch?: (m: AnyDrawMatch) => void;
  /** Ids des matchs du parcours suivi ; vide = personne n'est suivi. */
  litIds: Set<string>;
  /** Estompe les matchs hors parcours (vrai dès qu'une paire est suivie). */
  dim: boolean;
  onTapTeam?: (key: string | null) => void;
  /** Blocs de classement : mêmes règles, échelle réduite. */
  compact?: boolean;
  /**
   * Colonnes vides à réserver à gauche. Sert à empiler plusieurs arbres qui n'entrent pas au
   * même tour en les gardant CALÉS sur la même grille de colonnes — un arbre qui démarre au
   * tour 3 laisse la colonne du tour 2 vide, exactement comme sur la planche FFT.
   */
  offsetRounds?: number;
  /** Masque les titres de colonnes (un empilement d'arbres n'en porte qu'un, tout en haut). */
  hideHeader?: boolean;
  /**
   * L'appelant possède déjà le défilement horizontal. Indispensable dès qu'on empile plusieurs
   * arbres : un scroller par arbre les désynchronise, et la ligne de titres commune, elle, ne
   * défile pas du tout.
   */
  noScroll?: boolean;
}) {
  const { th } = useTheme();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const h = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(h);
  }, []);

  const { gutter: GUTTER, minCol: MIN_COL, maxCol: MAX_COL } = bracketMetrics(compact);
  const GAP = compact ? 10 : 12;    // respiration entre deux matchs du 1er tour
  const { box: BOX, join: JOIN } = matchMetrics(compact);
  const P0 = BOX + GAP;

  const R = tree.rounds.length;
  const n0 = tree.rounds[0].length;
  const pitch = (r: number) => 2 ** r * P0;
  const top = (r: number) => (2 ** r - 1) * P0 / 2;
  // ⚠️ Le coude touche le filet ENTRE les deux paires (`join`), jamais le milieu de la boîte.
  const centre = (r: number, j: number) => top(r) + JOIN + j * pitch(r);
  const height = (n0 - 1) * P0 + BOX;

  const off = offsetRounds ?? 0;
  const nCols = off + R;
  const minWidth = nCols * MIN_COL + (nCols - 1) * GUTTER;

  /**
   * ⚠️ **Colonnes et couloirs sont des FRÈRES, jamais un couloir imbriqué dans sa colonne.**
   *
   * C'était le bug le plus visible de l'écran : chaque tour était un bloc `flex: 1` contenant sa
   * colonne (plafonnée à `maxCol`) PUIS son couloir. Sur un plateau large et peu profond — un
   * tableau de 4 affiché sur 1900 px — le bloc recevait 950 px, la colonne s'arrêtait à 440 et le
   * couloir se posait juste derrière : le coude partait dans le vide, à 480 px de la finale qu'il
   * était censé rejoindre. À plat, toutes les colonnes reçoivent exactement la même largeur et
   * chaque couloir touche ses deux colonnes, quelle que soit la largeur disponible.
   *
   * Le `maxWidth` fait le reste : au-delà de sa largeur naturelle l'arbre ne s'étire plus, il se
   * cale à gauche. Un tableau de 4 n'a aucune raison d'occuper 1900 px.
   */
  const colStyle: React.CSSProperties = { flex: '1 1 0', minWidth: 0, maxWidth: MAX_COL };
  const laneStyle: React.CSSProperties = { width: GUTTER, flexShrink: 0 };

  /** La grille, à plat : colonne, couloir, colonne, couloir… `render` dessine une colonne. */
  const lay = (render: (r: number) => React.ReactNode, tall: boolean) => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < off; i += 1) {
      out.push(<div key={`off${i}`} style={colStyle} />);
      out.push(<div key={`offlane${i}`} style={laneStyle} />);
    }
    for (let r = 0; r < R; r += 1) {
      out.push(<div key={`c${r}`} style={colStyle}>{render(r)}</div>);
      if (r < R - 1) {
        out.push(
          <div key={`l${r}`} style={{ ...laneStyle, position: 'relative', ...(tall ? { alignSelf: 'stretch' } : {}) }}>
            {tall && lane(r)}
          </div>,
        );
      }
    }
    return out;
  };

  /** Les coudes d'un couloir : deux entrées, une sortie, et l'encre qui suit l'avancement. */
  const lane = (r: number) => (
    <svg aria-hidden="true" width={GUTTER} height={height}
      style={{ position: 'absolute', top: 0, left: 0, overflow: 'visible' }}>
      {tree.rounds[r + 1].map((target, j) => {
        const a = tree.rounds[r][2 * j];
        const b = tree.rounds[r][2 * j + 1];
        if (!a || !b) return null;
        const y1 = centre(r, 2 * j);
        const y2 = centre(r, 2 * j + 1);
        const ym = centre(r + 1, j);
        const x = GUTTER / 2;
        // Allumé seulement si la paire suivie a réellement emprunté ce trajet.
        const onA = litIds.has(a.id) && litIds.has(target.id);
        const onB = litIds.has(b.id) && litIds.has(target.id);
        // Encré dès que le match amont est joué : c'est le stylo du J/A sur la planche.
        const inkA = a.winner != null;
        const inkB = b.winner != null;
        const hair = { stroke: th.line, strokeWidth: 1 };
        const inked = { stroke: th.text, strokeWidth: 2 };
        const lit = { stroke: th.accent, strokeWidth: 2.5 };
        const pick = (on: boolean, ink: boolean) => (on ? lit : ink ? inked : hair);
        return (
          <g key={target.id} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path d={`M 0 ${y1} H ${x}`} {...pick(onA, inkA)} />
            <path d={`M 0 ${y2} H ${x}`} {...pick(onB, inkB)} />
            <path d={`M ${x} ${y1} V ${y2}`} {...hair} />
            {/* La sortie vers le match suivant n'est encrée que lorsque les DEUX amonts sont
                joués — c'est à ce moment-là seulement que la paire suivante est connue. */}
            <path d={`M ${x} ${ym} H ${GUTTER}`} {...pick(onA || onB, inkA && inkB)} />
          </g>
        );
      })}
    </svg>
  );

  const inner = (
    <div style={{ minWidth: noScroll ? undefined : minWidth, maxWidth: bracketNaturalWidth(nCols, compact) }}>
      {!hideHeader && (
        <div style={{ display: 'flex', marginBottom: 8 }}>
          {lay((r) => {
            const ms = tree.rounds[r];
            const decisive = ms.some((x) => x.winnerRank === 1);
            return (
              <div style={{
                ...heading(th, 'sub'),
                // ⚠️ La colonne qui décide le TITRE porte l'or — le même que le podium et que les
                // points du vainqueur. Une seule couleur pour « c'est là que ça se gagne ».
                ...(decisive ? { color: GOLD, fontWeight: 700 } : null),
                paddingBottom: 6, borderBottom: `1px solid ${decisive ? GOLD : th.line}`,
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>
                {/* Tous les matchs d'une colonne partagent le même enjeu : « Tour 1 », puis
                    « Places 1-8 », « Finale ». Plus parlant qu'un numéro de tour. */}
                {ms[0].label}
              </div>
            );
          }, false)}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'flex-start', minWidth: 0 }}>
        {lay((r) => (
          <div style={{
            paddingTop: top(r), display: 'flex', flexDirection: 'column', gap: pitch(r) - BOX,
          }}>
            {tree.rounds[r].map((m) => (
              <MatchCard key={m.id} m={m} all={all} lit={litIds.has(m.id)}
                dimmed={dim && !litIds.has(m.id)} now={now ?? new Date(0)}
                round={r} rounds={R}
                onTapMatch={onTapMatch} onTapTeam={onTapTeam} compact={compact} />
            ))}
          </div>
        ), true)}
      </div>
    </div>
  );

  if (noScroll) return inner;
  return (
    <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', margin: '0 -2px', padding: '0 2px' }}>
      {inner}
    </div>
  );
}
