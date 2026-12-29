'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { PODIUM_TINTS, figure, meta } from '@/lib/tournament/tournamentTheme';
import { podiumOf } from '@/lib/level/playerPage';
import { DrawRanking } from '@/components/tournament/DrawRanking';
import { Glass } from './Glass';
import type { DrawStatus } from '@/lib/api';

type Row = { rank: number; players: [string, string]; points: number | null };
/** Ordre de lecture d'un podium : 2 · 1 · 3, le vainqueur au centre et plus haut. */
const STEP_ORDER = [2, 1, 3];
const STEP_HEIGHT: Record<number, number> = { 1: 112, 2: 84, 3: 64 };
const MEDAL = ['Vainqueur', 'Finaliste', 'Troisième'];
const ordinal = (n: number) => (n === 1 ? '1ʳᵉ' : `${n}ᵉ`);

/**
 * **Le classement** : le podium (tournoi TERMINÉ seulement), ma place, puis la liste.
 *
 * ⚠️ Or, argent, bronze en APLAT sur les socles, encre via `inkOn` — jamais une encre fixe. Ce
 * sont les seules couleurs qu'un podium se lit sans légende (`PODIUM_TINTS`, partagées avec la
 * finale du tableau et les points du vainqueur).
 * ⚠️ `myRank` vient de la route AUTHENTIFIÉE (`MyTournamentDraw.rank`) : on ne retrouve jamais
 * « ma » ligne en comparant des noms.
 * ⚠️ Sous le podium, la liste reprend à la 4ᵉ place : `DrawRanking` reste le seul dessin d'une
 * ligne de classement (et masque la colonne des points si le barème n'a rien dit).
 */
export function RankingTab({ ranking, drawStatus, myRank }: { ranking: Row[]; drawStatus: DrawStatus; myRank: number | null }) {
  const { th } = useTheme();
  const podium = podiumOf(ranking, drawStatus);
  const rest = podium.length ? ranking.filter((r) => r.rank > 3) : ranking;
  const showMine = myRank != null && !(podium.length > 0 && myRank <= 3);

  // ⚠️ Au début d'un tournoi, le serveur ne connaît encore AUCUNE place : un onglet qui s'ouvre
  // sur du vide se lit comme une panne. On dit ce qui va arriver.
  if (ranking.length === 0) {
    return (
      <div style={{ padding: '24px 20px 0' }}>
        <h2 style={{ fontFamily: th.fontUI, fontSize: 16.5, fontWeight: 650, color: th.text, margin: 0 }}>Classement à venir</h2>
        <p style={{ ...meta(th, 14.5), margin: '6px 0 0', lineHeight: 1.5, maxWidth: '60ch' }}>
          Les places apparaissent au fur et à mesure que les matchs se jouent. Personne n’est éliminé :
          chaque binôme repart avec sa place.
        </p>
      </div>
    );
  }

  return (
    <div style={{ padding: '24px 20px 0' }}>
      {podium.length > 0 && (
        <ol aria-label="Podium" style={{
          listStyle: 'none', margin: '0 auto 34px', padding: 0, maxWidth: 640,
          display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'end', gap: 10,
        }}>
          {STEP_ORDER.map((rank) => {
            const r = podium.find((x) => x.rank === rank);
            if (!r) return <li key={rank} aria-hidden="true" />;
            const tint = PODIUM_TINTS[rank - 1];
            return (
              <li key={rank} style={{ textAlign: 'center', minWidth: 0 }}>
                <div style={{ ...meta(th, 12.5), marginBottom: 4 }}>{MEDAL[rank - 1]}</div>
                <div style={{
                  fontFamily: th.fontUI, fontSize: rank === 1 ? 16 : 14, fontWeight: rank === 1 ? 700 : 600,
                  color: th.text, lineHeight: 1.3, marginBottom: 10, overflowWrap: 'anywhere',
                }}>
                  {r.players[0]}<br />{r.players[1]}
                </div>
                <div style={{
                  height: STEP_HEIGHT[rank], background: tint, borderRadius: '6px 6px 0 0',
                  display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 10,
                }}>
                  <span style={{ ...figure(th, rank === 1 ? 34 : 26, 700), color: inkOn(tint) }}>{rank}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {showMine && (
        <Glass label="Votre place" style={{ marginBottom: 26 }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 18, fontWeight: 700, color: th.text }}>
            {`Votre place : ${ordinal(myRank!)} sur ${ranking.length}`}
          </div>
          {drawStatus !== 'COMPLETED' && (
            <div style={{ ...meta(th, 13), marginTop: 4 }}>Provisoire : elle se fige quand vos matchs de classement sont joués.</div>
          )}
        </Glass>
      )}

      {rest.length > 0 && (
        <DrawRanking ranking={rest} drawStatus={drawStatus} title={podium.length ? 'Les autres places' : undefined} />
      )}
    </div>
  );
}
