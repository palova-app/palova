'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { type Theme } from '@/lib/theme/theme';
import { bracketTrees, existingMatches, groupByRound, placesLabel, roundLabel } from '@/lib/tournament/tournamentDraw';
import { figure, heading, meta, sectionRule } from '@/lib/tournament/tournamentTheme';
import { BracketTree, bracketMetrics, bracketNaturalWidth } from './BracketTree';
import { AnyDrawMatch, DrawMatchCard, matchTeamKey, teamLabel } from './DrawMatchCard';

/**
 * Le tableau. Partagé par le DrawBoard (J/A + staff, cartes tapables), la fiche publique et
 * l'écran TV (`big` + `highlightRound`).
 *
 * Deux visages, parce que ce sont deux objets différents :
 *  - `highlightRound` fourni (écran TV) → une seule colonne de cartes, sans arbre : sans colonne
 *    voisine il n'y a rien à relier, et l'écran tourne tour par tour ;
 *  - sinon → QUE DES ARBRES, comme sur la feuille imprimée. Le TABLEAU PRINCIPAL d'abord (la
 *    chaîne des vainqueurs, seule partie du plateau qui soit un arbre — cf. `lib/tournament/tournamentDraw.ts`),
 *    puis les MATCHS DE CLASSEMENT : un arbre par paire de places encore à départager, empilés du
 *    podium aux dernières places et tous calés sur la même grille de colonnes. C'est exactement la
 *    disposition des planches « Formule Multi-Chances (suite) » de la FFT.
 *
 * Taper une équipe allume son parcours complet — le seul moment où un trajet passe en accent.
 */
export function DrawRounds({ matches, rounds, teamCount, onTapMatch, big, highlightRound, highlightTeam, onHighlightTeam }: {
  matches: AnyDrawMatch[];
  rounds: number;
  /**
   * L'effectif réel. ⚠️ Sans lui, douze paires dans un tableau de seize affichent des blocs
   * « 13 · 14 » et « 15 · 16 » entièrement vides : des places que personne ne peut atteindre.
   */
  teamCount?: number;
  /** Fournie côté J/A/staff : rend tapables les matchs à 2 équipes réelles. */
  onTapMatch?: (m: AnyDrawMatch) => void;
  big?: boolean;
  /** Écran TV : ne rend que ce tour (rotation par pages). */
  highlightRound?: number;
  /** Clé d'équipe surlignée, pilotée par le parent. */
  highlightTeam?: string | null;
  onHighlightTeam?: (key: string | null) => void;
}) {
  const { th } = useTheme();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const h = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(h);
  }, []);

  const [localTeam, setLocalTeam] = useState<string | null>(null);
  const team = highlightTeam !== undefined ? highlightTeam : localTeam;
  const setTeam = onHighlightTeam ?? setLocalTeam;

  const inPath = (m: AnyDrawMatch) =>
    team != null && (matchTeamKey(m.teamA) === team || matchTeamKey(m.teamB) === team);
  const litIds = useMemo(
    () => new Set(matches.filter(inPath).map((m) => m.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matches, team],
  );

  const trees = useMemo(
    () => (highlightRound != null ? [] : bracketTrees(matches, teamCount)),
    [matches, highlightRound, teamCount],
  );

  // ⚠️ **Le tableau principal passe à l'échelle COMPACTE quand il ne tient pas à la normale.**
  // Un tableau de 24 (32 places, cinq colonnes) réclame 1 229 px en taille normale : sur un écran
  // de 1 280 il défilait de 90 px et cachait sa finale. En compact (celle des matchs de
  // classement), il en demande 1 030 et tient. Mesuré sur le cadre réel, jamais sur l'écran :
  // la page, le cockpit et leurs gouttières n'offrent pas la même place.
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setFrameWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [trees.length]);


  // ── Écran TV : un seul tour.
  // ⚠️ **Une GRILLE, plus une pile.** Un tour d'un tableau de 16 compte 8 matchs : empilés, le
  // dernier tombait sous le bord de l'écran — et personne ne fait défiler une télé de club.
  // En colonnes de 560 px, les huit tiennent sur un écran de salle et restent lisibles de loin.
  // `auto-fill` (et non `auto-fit`) : la largeur d'une colonne ne dépend pas du nombre de
  // matchs, donc un tour à deux finales s'aligne comme un tour à huit.
  if (highlightRound != null) {
    const g = groupByRound(existingMatches(matches, teamCount)).find((x) => x.round === highlightRound);
    /**
     * ⚠️ **Les exemptions sont REGROUPÉES, plus une carte chacune.** Au premier tour d'un
     * tableau de 12, quatre paires sont exemptées : la moitié de la télé annonçait « Exempt »
     * en cartes pleine taille, à la place des matchs qui se jouent vraiment. L'information
     * reste — qui ne joue pas ce tour — mais elle tient sur une ligne, à sa juste importance.
     */
    const all = g?.matches ?? [];
    const played = all.filter((m) => !m.teamABye && !m.teamBBye);
    const exempt = all.filter((m) => m.teamABye || m.teamBBye);
    const exemptNames = exempt
      .map((m) => teamLabel(m.teamA) || teamLabel(m.teamB))
      .filter(Boolean);

    // ⚠️ C'est le BLOC ENTIER qui se centre sur la télé (`justifyContent`), pas la grille
    // seule : en donnant `flex: 1` à la grille, elle prenait toute la hauteur et poussait la
    // bande des exemptés tout en bas de l'écran, détachée des matchs qu'elle complète.
    // Ailleurs, le contenu reste calé en haut — c'est une page qu'on fait défiler.
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', gap: big ? 14 : 10, minHeight: 0,
        ...(big ? { height: '100%', justifyContent: 'safe center' } : {}),
      }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(auto-fill, minmax(min(${big ? 560 : 320}px, 100%), 1fr))`,
          gap: big ? 12 : 9,
          alignContent: 'start',
        }}>
          {played.map((m) => {
            const key = matchTeamKey(m.teamA) ?? matchTeamKey(m.teamB);
            return (
              <DrawMatchCard key={m.id} m={m} all={matches} big={big} now={now ?? new Date(0)} domId={m.id}
                showBand highlighted={inPath(m)} dimmed={team != null && !inPath(m)}
                onTap={key != null ? () => setTeam(team === key ? null : key) : undefined}
                ariaLabel={key != null ? `Voir le parcours de ${teamLabel(m.teamA) || teamLabel(m.teamB)}` : undefined} />
            );
          })}
        </div>

        {/* ⚠️ Les exemptions sont REGROUPÉES sur une ligne, jamais une carte chacune : au
            premier tour d'un tableau de 12, quatre paires sont exemptées et la moitié de la
            télé annonçait « Exempt » en cartes pleine taille, à la place des matchs qui se
            jouent. L'information reste — les exemptés sont NOMMÉS, pas juste comptés — à sa
            juste importance. C'est une note de bas de colonne, donc un filet et du texte. */}
        {exemptNames.length > 0 && (
          <div style={{
            display: 'flex', alignItems: 'baseline', gap: big ? 14 : 9, flexWrap: 'wrap',
            ...sectionRule(th), paddingTop: big ? 12 : 9,
          }}>
            <span style={{
              ...meta(th, big ? 17 : 12.5), color: th.textFaint, flexShrink: 0,
            }}>
              exempts ce tour
            </span>
            <span style={{
              fontFamily: th.fontUI, fontSize: big ? 19 : 13.5, fontWeight: 500,
              color: th.textMute, lineHeight: 1.5,
            }}>
              {exemptNames.join(', ')}
            </span>
          </div>
        )}
      </div>
    );
  }

  const [main, ...others] = trees;
  if (!main) return null;
  // Grille de colonnes commune aux blocs de classement : le plus profond donne le nombre de
  // colonnes, les autres reservent des colonnes vides a gauche pour rester cales dessus.
  const placementCols = others.reduce((max, t) => Math.max(max, t.rounds.length), 0);
  // Les tours que couvre cette grille : le dernier bloc finit toujours au tour final.
  const placementRounds = Array.from({ length: placementCols }, (_, c) => rounds - placementCols + 1 + c);
  const tapTeam = (key: string | null) => setTeam(team === key ? null : key);
  const mainCols = main.rounds.length;
  const { minCol, gutter } = bracketMetrics(false);
  const mainCompact = frameWidth != null && frameWidth < mainCols * minCol + (mainCols - 1) * gutter;

  return (
    <div ref={frameRef} onClick={(e) => { if (e.target === e.currentTarget) setTeam(null); }}>
      <section style={block(th)}>
        <h3 style={blockTitle(th, false)}>{main.label}</h3>
        <BracketTree tree={main} all={matches} onTapMatch={onTapMatch}
          litIds={litIds} dim={team != null} onTapTeam={tapTeam} compact={mainCompact} />
      </section>

      {others.length > 0 && (
        <section style={{ ...block(th), marginTop: 16 }}>
          <h3 style={blockTitle(th, false)}>Matchs de classement</h3>
          <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '-6px 0 14px' }}>
            Personne n’est éliminé : un tableau par paire de places encore à départager, du podium
            aux dernières.
          </p>
          {/* Un ARBRE par bloc, empilés dans l'ordre des places et tous calés sur la même grille de
              colonnes — c'est la disposition des planches « (suite) » de la formule multi-chances
              FFT, où chaque petit tableau porte les places qu'il décide (3ᵉ-4ᵉ, 5ᵉ-6ᵉ, …). */}
          {/* Une seule ligne de titres pour toute la pile : les colonnes n'ont pas d'enjeu commun
              d'un arbre à l'autre (« Places 9-12 » face à « Places 5-6 »), mais elles partagent
              leur TOUR — c'est donc lui qu'on titre. */}
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', margin: '0 -2px', padding: '0 2px' }}>
          <div style={{ minWidth: PLACE_RAIL + 10 + placementCols * bracketMetrics(true).minCol
            + (placementCols - 1) * bracketMetrics(true).gutter }}>
          <div style={{ display: 'flex', gap: 10, marginBottom: 6 }}>
            <span style={{ flexShrink: 0, minWidth: PLACE_RAIL }} />
            {/* ⚠️ Colonnes et couloirs à PLAT, comme dans `BracketTree` : imbriqué, le couloir
                se collait à sa colonne plafonnée et la ligne de titres se désalignait des
                arbres qu'elle coiffe dès que la place disponible dépassait la largeur
                naturelle. Les deux grilles doivent se poser exactement pareil. */}
            <div style={{
              flex: 1, minWidth: 0, display: 'flex',
              maxWidth: bracketNaturalWidth(placementCols, true),
            }}>
              {placementRounds.flatMap((round, c) => [
                <div key={round} style={{
                  flex: '1 1 0', minWidth: 0, maxWidth: bracketMetrics(true).maxCol,
                  ...heading(th, 'sub'), paddingBottom: 6,
                  borderBottom: `1px solid ${th.line}`, whiteSpace: 'nowrap',
                  overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                  {roundLabel(round, rounds)}
                </div>,
                ...(c < placementRounds.length - 1
                  ? [<div key={`l${round}`} style={{ width: bracketMetrics(true).gutter, flexShrink: 0 }} />]
                  : []),
              ])}
            </div>
          </div>

          {others.map((t, i) => {
            const final = t.rounds[t.rounds.length - 1][0];
            return (
              <div key={t.label} style={{
                display: 'flex', alignItems: 'flex-start', gap: 10,
                paddingTop: i === 0 ? 0 : 14, marginTop: i === 0 ? 0 : 14,
                borderTop: i === 0 ? 'none' : `1px solid ${th.line}`,
              }}>
                {/* Collant à gauche : sur un téléphone on défile vers la droite pour atteindre les
                    finales de classement, et sans ça on perd de vue quelles places on regarde. */}
                <span style={{
                  flexShrink: 0, minWidth: PLACE_RAIL, position: 'sticky', left: 0, zIndex: 2,
                  ...figure(th, 11.5, 600), color: th.textMute,
                  padding: '5px 7px', whiteSpace: 'nowrap', textAlign: 'center',
                  // Il défile par-dessus les arbres : il lui faut le fond de la feuille sous
                  // lui, sinon les coudes lui passent au travers.
                  background: th.surface, boxShadow: `0 0 0 5px ${th.surface}`,
                }}>
                  {placesLabel([final.bracketFrom, final.bracketTo])}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <BracketTree tree={t} all={matches} onTapMatch={onTapMatch}
                    litIds={litIds} dim={team != null} onTapTeam={tapTeam} compact hideHeader noScroll
                    offsetRounds={placementCols - t.rounds.length} />
                </div>
              </div>
            );
          })}
          </div>
          </div>
        </section>
      )}
    </div>
  );
}

/** Largeur du rail des places, a gauche des arbres de classement. */
const PLACE_RAIL = 52;

/**
 * ⚠️ **Un bloc du plateau n'est plus une carte.** Il l'était : fond blanc, coins de 16, filet
 * complet et liseré de signature en bord haut — deux de ces dalles empilées, et le tableau
 * ressemblait à un tableau de bord. Sur la feuille, un bloc est un titre, de l'espace, et rien
 * d'autre : ce sont les arbres eux-mêmes qui doivent se voir.
 */
function block(_th: Theme): React.CSSProperties {
  return { padding: 0 };
}

function blockTitle(th: Theme, small: boolean): React.CSSProperties {
  return { ...heading(th, small ? 'sub' : 'section'), margin: '0 0 12px', color: th.text };
}
