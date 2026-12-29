'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { type Theme } from '@/lib/theme/theme';
import { formatElapsed, isLive, liveMinutes, matchNumber, matchState, slotSourceLabel } from '@/lib/tournament/tournamentDraw';
import { GOLD, RADIUS_TAP, figure, matchPaint, matchTag, roundBadge, seatInk, signatureMark } from '@/lib/tournament/tournamentTheme';
import { AnyDrawMatch, matchTeamKey, teamLabel } from './DrawMatchCard';

/**
 * Mesures d'un match sur la feuille. Sorties ici parce que les DEUX surfaces qui en posent
 * (l'arbre du tableau principal et la pile des blocs de classement) calculent leur géométrie à
 * partir de la hauteur : elles doivent lire exactement la même.
 */
export function matchMetrics(compact?: boolean): { line: number; head: number; pad: number; box: number; join: number } {
  const line = compact ? 25 : 28;
  const head = compact ? 13 : 15;
  const pad = compact ? 2 : 3;
  return {
    line, head, pad, box: line * 2 + head + pad * 2,
    /**
     * **Où le coude de l'arbre touche le match** : le filet qui sépare ses deux paires, à
     * `pad + head + line` du haut. ⚠️ Jamais `box / 2` : la marge du numéro (« M1 ») décale le
     * milieu de la boîte de 7 px vers le haut, et tous les coudes de l'arbre arrivaient à
     * côté de leur match (2026-09-23). Même décalage pour tous les matchs, donc la géométrie
     * analytique de l'arbre (un match au milieu de ses deux amonts) reste exacte.
     */
    // − 1 : le filet est DANS la ligne (`box-sizing: border-box`), il occupe ses derniers pixels —
    // 44 à 46 pour un vainqueur (2 px). On vise son centre.
    join: pad + head + line - 1,
  };
}

/**
 * **UN MATCH SUR LA PLANCHE** — deux noms posés sur deux lignes, le numéro dans la marge.
 *
 * C'était une carte : fond blanc, bord arrondi, ombre portée, anneau, lavis de vainqueur,
 * pastille de tour teintée. Empilées par trente-deux, ces cartes faisaient du plateau une grille
 * de dalles où rien ne ressortait — et sur un tableau de quatre, trois aplats colorés dans du
 * vide. Sur une vraie feuille de tableau, un match n'est pas un objet : c'est deux noms écrits
 * sur les deux lignes qui entrent dans le même coude.
 *
 * ⚠️ **La ligne du VAINQUEUR est encrée** (deux pixels d'encre pleine contre un filet gris) :
 * c'est le geste du juge-arbitre qui repasse au stylo la ligne qui continue, et c'est ce qui
 * rend le parcours d'une paire lisible sans rien surligner. Le trait EST le mécanisme — ne pas
 * le remplacer par un fond de couleur, c'est ce qu'on vient d'enlever.
 *
 * ⚠️ **Aucun fond, aucune ombre, aucun anneau.** L'état passe par le poids de l'encre
 * (`seatInk`) et, pour le seul match en cours, par un trait dans la marge.
 */
export function MatchCard({ m, all, lit, dimmed, now, round, rounds, onTapMatch, onTapTeam, compact }: {
  m: AnyDrawMatch; all: AnyDrawMatch[]; lit: boolean; dimmed: boolean; now: Date;
  round: number; rounds: number;
  onTapMatch?: (m: AnyDrawMatch) => void;
  onTapTeam?: (key: string | null) => void;
  compact?: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const { line, head, pad, box } = matchMetrics(compact);
  const live = isLive(m);
  const isFinal = m.winnerRank === 1;
  const bye = m.teamABye || m.teamBBye;
  const paint = matchPaint(th.mode, matchState(m), isFinal, th.surface, tints);
  // ⚠️ `th.surface` est le fond RÉEL sous la pastille : sans lui, son encre se tranche sur une
  // couleur qui n'est le fond d'aucune des quatre ambiances de club.
  const { bg, ink: badgeInk } = roundBadge(th.mode, round, rounds, isFinal, th.surface, tints.signature);
  const badge = { background: bg, color: badgeInk };

  const tappable = onTapMatch && m.teamA !== null && m.teamB !== null && !m.walkover;
  const teamKey = matchTeamKey(m.teamA) ?? matchTeamKey(m.teamB);
  const onTap = tappable
    ? () => onTapMatch!(m)
    : teamKey != null && onTapTeam
      ? () => onTapTeam(teamKey)
      : undefined;

  const inner = (
    <>
      {/* La marge haute : le numéro du match, et ce qui ne concerne que CE match. Le nom du
          tour est porté une seule fois par le titre de colonne — le répéter ici, c'est le
          réécrire autant de fois qu'il y a de matchs dans la colonne. */}
      <div style={{ height: head, display: 'flex', alignItems: 'center', gap: 7 }}>
        {/* ⚠️ **La pastille FONCE au fil des tours** — l'idée vient des feuilles FFT, qui
            distinguent les tours par des couleurs franches. Ici c'est une seule teinte qui se
            sature : la progression se lit d'un coup d'œil sans importer trois couleurs
            étrangères. Elle avait été réduite à un numéro nu le 2026-09-21, et Emil l'a
            redemandée le 2026-09-22.
            ⚠️ Son encre vient d'`inkOn(bg)`, pas de l'encre de notion — voir `roundBadge`. */}
        <span style={{
          ...matchTag(th, compact), ...badge, borderRadius: 4,
          padding: compact ? '1px 4px' : '1px 5px',
        }}>M{matchNumber(m, all)}</span>
        {live && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {/* Le point vert est porté par le rail dans la marge ; ici, seulement le chrono. */}
            <span style={{ ...figure(th, compact ? 10 : 11), color: paint.ink }}>
              {formatElapsed(liveMinutes(m.startedAt, now))}{m.courtLabel ? ` · ${m.courtLabel}` : ''}
            </span>
          </span>
        )}
        {!live && bye && (
          <span style={{
            marginLeft: 'auto', fontFamily: th.fontUI, fontSize: compact ? 10 : 11,
            fontWeight: 500, color: th.textFaint,
          }}>exempt</span>
        )}
      </div>
      <TeamLine m={m} slot={1} all={all} h={line} compact={compact} lit={lit} isFinal={isFinal} />
      <TeamLine m={m} slot={2} all={all} h={line} compact={compact} lit={lit} isFinal={isFinal} />
    </>
  );

  const frame: React.CSSProperties = {
    display: 'block', width: '100%', height: box, textAlign: 'left',
    // ⚠️ Marges en LONGHAND : un `padding` raccourci à côté de `paddingLeft` fait râler React
    // dès que la carte change d'échelle (le tableau principal passe en compact à la mesure).
    background: 'transparent', border: 'none', paddingTop: pad, paddingBottom: pad, paddingRight: 0,
    // ⚠️ Le rayon ne dit qu'une chose : « ceci se touche ». Un match non tapable n'en a pas.
    borderRadius: onTap ? RADIUS_TAP : 0,
    // Le trait dans la marge du match en cours — la SEULE couleur du plateau.
    boxShadow: paint.rail ? `inset 3px 0 0 0 ${paint.rail}` : 'none',
    paddingLeft: paint.rail ? 9 : 0,
    opacity: dimmed ? 0.3 : bye ? 0.55 : 1,
    transition: 'opacity .16s ease',
  };

  return onTap ? (
    <button type="button" onClick={onTap} data-match-id={m.id} className="pl-sheet-tap"
      aria-label={tappable
        ? `${m.winner ? 'Corriger' : 'Saisir'} le score : ${teamLabel(m.teamA)} contre ${teamLabel(m.teamB)}`
        : `Voir le parcours de ${teamLabel(m.teamA) || teamLabel(m.teamB)}`}
      style={{ ...frame, cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }}>
      {inner}
    </button>
  ) : (
    <div data-match-id={m.id} style={frame}>{inner}</div>
  );
}

/**
 * Une ligne d'équipe : le rang de série dans la marge, le nom, les manches à droite — le tout
 * POSÉ sur son filet.
 *
 * ⚠️ **C'est le filet qui porte l'état**, pas un fond : gris s'il ne se passe rien, encre pleine
 * et deux pixels sous le vainqueur, or sous le vainqueur de la finale. Un fond de couleur sur la
 * ligne gagnante a existé — il transformait un tableau terminé en damier.
 */
function TeamLine({ m, slot, all, h, compact, lit, isFinal }: {
  m: AnyDrawMatch; slot: 1 | 2; all: AnyDrawMatch[]; h: number; compact?: boolean;
  lit: boolean; isFinal: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const t = slot === 1 ? m.teamA : m.teamB;
  const decided = m.winner != null;
  const isWinner = m.winner === slot;
  const sets = m.sets ?? [];
  const forfeited = m.forfeitTeam === slot;
  const size = compact ? 12.5 : 13.5;
  const ink = seatInk(th, { known: t != null, decided, winner: isWinner });

  /**
   * L'épaisseur et la couleur du filet. ⚠️ L'ordre de décision compte : le parcours surligné
   * l'emporte sur tout (c'est une réponse à un geste), puis la finale, puis le vainqueur.
   */
  const ruleColor = lit && isWinner ? th.accent
    : isWinner && isFinal ? GOLD
      // ⚠️ La signature du tournoi, plus l'encre du thème : c'est ici que la couleur revient sur
      // le plateau (2026-09-22). Un FILET et pas un fond — le lavis de ligne gagnante faisait un
      // damier sur un tableau terminé, c'est pour ça qu'il avait été retiré.
      : isWinner ? signatureMark(th.mode, tints.signature)
        : th.line;
  const ruleWidth = isWinner ? 2 : 1;

  return (
    <div style={{
      height: h, display: 'flex', alignItems: 'center', gap: 8,
      borderBottom: `${ruleWidth}px solid ${ruleColor}`,
      // Le filet du vainqueur est plus épais : sans ce rattrapage la ligne descend d'un pixel
      // et les deux noms d'un match cessent d'être à équidistance de leur coude.
      paddingBottom: isWinner ? 0 : 1,
    }}>
      {t?.seed != null && (
        <SeedBadge seed={t.seed} size={size - 4} style={{ minWidth: 34, textAlign: 'center' }} />
      )}
      <span style={{
        flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontFamily: th.fontUI, fontSize: size, ...ink,
      }}>
        {t ? teamLabel(t) : (slotSourceLabel(m, slot, all) || 'À déterminer')}
        {forfeited && (
          <span style={{ marginLeft: 6, fontSize: size - 2, fontWeight: 600, color: th.textMute }}>forfait</span>
        )}
      </span>
      <span style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
        {sets.map((s, i) => (
          <span key={i} style={{
            ...figure(th, size, isWinner ? 700 : 500),
            // ⚠️ Plus de couleur sur le super tie-break : la 3ᵉ manche n'est pas d'une autre
            // nature, et une teinte de plus rouvrait la porte qu'on vient de fermer.
            color: isWinner ? th.text : th.textMute,
            minWidth: 13, textAlign: 'center',
          }}>{slot === 1 ? s[0] : s[1]}</span>
        ))}
      </span>
    </div>
  );
}

/** Le style de survol d'un match tapable — posé en CSS pour ne pas re-rendre au survol. */
export function matchTapCss(th: Theme): string {
  return `.pl-sheet-tap{transition:background .14s ease}
.pl-sheet-tap:hover{background:${th.surface2}}
.pl-sheet-tap:focus-visible{outline:2px solid ${th.accent};outline-offset:2px}`;
}
