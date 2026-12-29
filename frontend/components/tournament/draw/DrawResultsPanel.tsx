'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn } from '@/components/ui/atoms';
import { heading } from '@/lib/tournament/tournamentTheme';
import type { DrawMatch, DrawRegistrationRow, DrawStatus } from '@/lib/api';
import { DrawRanking } from '../DrawRanking';
import { DrawJourneyCard } from '../DrawJourneyCard';

/**
 * Étape 05 — la fin de tournoi : le podium, le classement de 1 à N, les points fédéraux et la
 * feuille à remettre.
 *
 * ⚠️ Les points viennent du SERVEUR (`ranking[].points`), jamais d'un calcul refait ici : le
 * fichier exporté et l'écran doivent annoncer le même nombre à la même paire, sinon c'est un
 * litige avec la fédération. `null` = le barème ne sait pas répondre, et la colonne se tait.
 */
export function DrawResultsPanel({ matches, ranking, registrations = [], seedCount = 0, drawStatus, onExport }: {
  matches: DrawMatch[];
  ranking: { rank: number; regId?: string; players: [string, string]; points?: number | null }[];
  /** Classement de chaque joueur, lu sur l'inscription (étape Binômes). */
  registrations?: DrawRegistrationRow[];
  /** Têtes de série PROTÉGÉES de la composition enregistrée (`view.config`). */
  seedCount?: number;
  drawStatus: DrawStatus;
  onExport: () => void | Promise<void>;
}) {
  const { th } = useTheme();
  const [focusTeam, setFocusTeam] = useState<string | null>(null);
  const done = drawStatus === 'COMPLETED';
  const hasPoints = ranking.some((r) => r.points != null);

  /**
   * TS et classement des joueurs, rapprochés par `regId`. ⚠️ Le numéro de série est celui de la
   * COMPOSITION (le même que portent les cartes de match) ; le bloc protégé a la pastille
   * pleine, comme à l'étape Binômes.
   */
  const seedByReg = new Map<string, number>();
  for (const m of matches) {
    for (const t of [m.teamA, m.teamB]) if (t?.seed != null) seedByReg.set(t.regId, t.seed);
  }
  const regById = new Map(registrations.map((r) => [r.regId, r]));
  const rows = ranking.map((r) => {
    const seed = r.regId ? seedByReg.get(r.regId) : undefined;
    const reg = r.regId ? regById.get(r.regId) : undefined;
    return {
      ...r,
      seed: seed ?? null,
      seedProtected: seed != null && seed <= seedCount,
      rankPoints: reg ? ([reg.captainRankPoints, reg.partnerRankPoints] as [number | null, number | null]) : undefined,
    };
  });

  return (
    <>
      {/* ⚠️ Plus une carte (`cardStyle`) : l'étape Résultats EST la feuille du palmarès, elle
          n'a rien à survoler. Même règle que les blocs du tableau et de la file du jour J. */}
      <section style={{ marginBottom: 26 }}>
        {/*
          ⚠️ Une place n'est attribuée qu'au bout d'une branche : au premier tour, le classement
          est VIDE et `DrawRanking` ne rend rien. Sans ce mot, l'étape s'ouvre sur une carte
          blanche avec un bouton seul — ça se lit comme une panne. Même règle que « Ça joue
          bientôt » : on n'efface jamais une section en silence, on dit pourquoi elle est vide.
        */}
        {ranking.length === 0 ? (
          <>
            <h2 style={heading(th, 'section')}>Classement</h2>
            <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '10px 0 0' }}>
              Aucune place n’est encore attribuée. Les paires se classent au fil des matchs, de la
              dernière place vers la première — la 1ʳᵉ se joue en finale.
            </p>
          </>
        ) : (
          <DrawRanking ranking={rows} drawStatus={drawStatus} />
        )}

        {done && !hasPoints && (
          <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '14px 0 0' }}>
            Les points fédéraux ne sont pas encore renseignés dans Palova : le classement et la
            feuille restent justes, seule la colonne des points est vide.
          </p>
        )}

        {/* Rien à classer, rien à remettre : un bouton qui rendrait un fichier d'en-têtes seuls
            n'est pas un service. Il revient dès la première place attribuée. */}
        {ranking.length > 0 && (
          <>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
              <Btn variant="primary" onClick={() => void onExport()} style={{ height: 42, fontSize: 13.5 }}>
                Télécharger le classement
              </Btn>
            </div>
            <p style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, margin: '8px 0 0' }}>
              Un fichier CSV — places, joueurs, licences, points et parcours — qui s’ouvre dans Excel.
            </p>
          </>
        )}
      </section>

      <DrawJourneyCard
        matches={matches}
        focusTeam={focusTeam}
        onFocusTeam={setFocusTeam}
      />
    </>
  );
}
