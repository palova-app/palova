'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { PODIUM_TINTS, figure, heading, meta, notionInk, rowRule } from '@/lib/tournament/tournamentTheme';
import type { DrawStatus } from '@/lib/api';
import { SeedBadge } from '@/components/tournament/SeedBadge';

/** Or, argent, bronze — les seules couleurs qu'un podium se lit sans légende. */
const MEDAL_LABEL = ['Vainqueur', 'Finaliste', 'Troisième'];

interface Row {
  rank: number;
  players: [string, string];
  points?: number | null;
  /** Numéro de série de la composition — le cockpit seul le connaît. */
  seed?: number | null;
  /** Tête de série PROTÉGÉE : pastille pleine au lieu du lavis. */
  seedProtected?: boolean;
  /** Classement de chaque joueur, dans l'ordre de `players` — le cockpit seul le connaît. */
  rankPoints?: [number | null, number | null];
}

const fmtRank = (n: number | null) => (n == null ? '—' : n.toLocaleString('fr-FR'));

/**
 * **Le palmarès — une seule liste, et le vainqueur écrit en grand.**
 *
 * C'était trois tuiles à dégradé, ombre colorée et coins de 20 px, posées au-dessus d'une liste
 * zébrée. Un podium n'a pas besoin de trois cartes pour être un podium : sur une feuille de
 * résultats — celle d'une course, celle d'un programme de tournoi — le premier est simplement
 * écrit plus grand, et son rang porte l'or. C'est ce qu'on photographie et ce qu'on affiche.
 *
 * ⚠️ **Or, argent et bronze, pas trois teintes de la palette** : ce sont les seules couleurs
 * qu'on lit sans légende. C'est la seule entorse à la règle « une seule couleur » du module, et
 * elle ne porte que le CHIFFRE du rang, jamais un fond.
 *
 * ⚠️ **Le vainqueur reste visuellement DOMINANT.** À traitement égal, les trois premiers font une
 * liste, pas un résultat — c'est la hiérarchie qui raconte qui a gagné, pas l'ordre de lecture.
 */
export function DrawRanking({ ranking, drawStatus, big, title }: {
  ranking: Row[];
  drawStatus: DrawStatus;
  big?: boolean;
  /** Remplace le titre par défaut (sous un podium, la liste reprend au 4ᵉ : « Les autres places »). */
  title?: string;
}) {
  const { th } = useTheme();
  if (ranking.length === 0) return null;
  const hasRank = (r: Row) => r.rankPoints != null && r.rankPoints.some((p) => p != null);
  const done = drawStatus === 'COMPLETED';
  /**
   * La colonne des points n'apparaît que si le barème a répondu pour au moins une paire.
   * ⚠️ `null` n'est PAS zéro : annoncer « 0 point » à une paire qui a fini 3ᵉ serait un
   * mensonge, pas une absence.
   */
  const showPoints = ranking.some((r) => r.points != null);

  return (
    <section>
      <h2 style={{ ...heading(th, 'section'), marginBottom: 4 }}>
        {title ?? (done ? 'Classement final' : 'Classement provisoire')}
      </h2>
      {!done && (
        <p style={{ ...meta(th, 12.5), margin: '0 0 14px' }}>
          Les places se figent au fur et à mesure que les matchs de classement se jouent.
        </p>
      )}

      <ol style={{ listStyle: 'none', margin: done ? '14px 0 0' : 0, padding: 0 }}>
        {ranking.map((r, i) => {
          // Les trois premiers ne sont distingués qu'une fois le tournoi TERMINÉ : en cours,
          // un podium provisoire annoncerait un vainqueur qui n'a pas encore gagné.
          const medal = done && r.rank <= 3 ? PODIUM_TINTS[r.rank - 1] : null;
          const first = done && r.rank === 1;
          const size = big ? (first ? 30 : 20) : (first ? 22 : 15);
          return (
            <li key={r.rank} style={{
              display: 'flex', alignItems: 'baseline', gap: big ? 18 : 13,
              padding: first ? '4px 0 12px' : (big ? '9px 0' : '7px 0'),
              // ⚠️ Le filet du vainqueur porte l'or — le même que la colonne « Finale » du
              // tableau et que les points du gagnant. Une couleur pour « c'est là que ça se
              // gagne », et elle lie trois surfaces.
              ...(first
                ? { borderBottom: `2px solid ${PODIUM_TINTS[0]}` }
                : rowRule(th, i === ranking.length - 1)),
            }}>
              <span style={{
                ...figure(th, first ? (big ? 34 : 26) : (big ? 19 : 15), 600),
                color: medal ? notionInk(th.mode, medal) : th.textFaint,
                // ⚠️ Calé À GAUCHE, sur la gouttière : à droite dans sa colonne, le rang
                // flottait 20 à 30 px en retrait des onglets et du titre au-dessus.
                minWidth: big ? 44 : 32, textAlign: 'left', flexShrink: 0,
              }}>{r.rank}</span>

              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{
                  display: 'block', fontFamily: th.fontUI, fontSize: size,
                  fontWeight: first ? 700 : 500, color: th.text,
                  letterSpacing: first ? -0.4 : 0, lineHeight: 1.2,
                }}>
                  {r.players.join(' / ')}
                  {r.seed != null && (
                    <SeedBadge seed={r.seed} strong={r.seedProtected} size={first ? 12 : 11}
                      style={{ marginLeft: 8, verticalAlign: 'middle' }} />
                  )}
                </span>
                {(medal || hasRank(r)) && (
                  <span style={{ ...meta(th, big ? 14 : 12), display: 'block', marginTop: 2 }}>
                    {[
                      medal ? MEDAL_LABEL[r.rank - 1] : null,
                      hasRank(r) ? `Classement ${fmtRank(r.rankPoints![0])} / ${fmtRank(r.rankPoints![1])}` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>

              {showPoints && (
                <span style={{
                  ...figure(th, first ? (big ? 24 : 18) : (big ? 17 : 14), first ? 700 : 500),
                  color: r.points == null ? th.textFaint
                    : first ? notionInk(th.mode, PODIUM_TINTS[0]) : th.textMute,
                  minWidth: big ? 84 : 62, textAlign: 'right', flexShrink: 0,
                }}>
                  {r.points != null ? `${r.points} pts` : ''}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
