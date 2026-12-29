'use client';
import { useEffect, useRef, useState } from 'react';
import { TournamentTabs } from '@/components/tournament/TournamentTabs';
import { DrawMatchList } from '@/components/tournament/DrawMatchList';
import { DrawRounds } from '@/components/tournament/DrawRounds';
import { DrawJourneyCard } from '@/components/tournament/DrawJourneyCard';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { myTeamKey } from '@/lib/level/playerPage';
import type { MyTournamentDraw, PublicTournamentDraw } from '@/lib/api';

/**
 * **Le tableau**, en deux vues, avec « Suivre une paire » EN TÊTE — pré-réglé sur MA paire
 * quand je joue (clé tirée de la route authentifiée, jamais d'un nom tapé).
 *
 * ⚠️ Le défaut Liste/Arbre suit la largeur (arbre dès 1100 px : un arbre a autant de colonnes
 * que de tours) mais le choix du lecteur l'emporte toujours.
 * ⚠️ La paire suivie est PARTAGÉE entre la carte et l'arbre : un tap dans l'arbre met la carte
 * à jour, et l'inverse.
 * ⚠️ L'arbre déborde volontairement la colonne de lecture : comprimé, il efface tous les noms.
 */
export function DrawTab({ draw, mine, now }: { draw: PublicTournamentDraw; mine: MyTournamentDraw | null; now: Date | null }) {
  const wideForBracket = useIsDesktop(1100);
  const [view, setView] = useState<'liste' | 'arbre' | null>(null);
  const [focus, setFocusState] = useState<string | null>(() => myTeamKey(mine));
  // ⚠️ « Mon match » arrive par une route authentifiée, APRÈS le premier rendu : on pré-règle
  // la paire suivie à son arrivée — sauf si le lecteur en a déjà choisi une (son geste l'emporte).
  const touched = useRef(false);
  const mineKey = myTeamKey(mine);
  useEffect(() => {
    if (mineKey && !touched.current) setFocusState(mineKey);
  }, [mineKey]);
  const setFocus = (k: string | null) => { touched.current = true; setFocusState(k); };
  const current = view ?? (wideForBracket ? 'arbre' : 'liste');
  const { th } = useTheme();

  return (
    <div style={{ padding: '24px 0 0' }}>
      {/* Tiré mais pas lancé (le J/A montre le tableau avant le tournoi) : il peut encore
          changer — le dire, sinon un binôme prend pour acquis un adversaire qui bougera. */}
      {draw.drawStatus === 'COMPOSING' && (
        <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '0 20px 16px', lineHeight: 1.5 }}>
          <strong style={{ color: th.text, fontWeight: 650 }}>Tableau provisoire.</strong>{' '}
          Le juge-arbitre peut encore le modifier jusqu’au début du tournoi.
        </p>
      )}
      <div style={{ padding: '0 20px 20px' }}>
        <DrawJourneyCard matches={draw.matches} focusTeam={focus} onFocusTeam={setFocus} />
      </div>
      <div style={{ padding: '0 20px 14px' }}>
        <TournamentTabs variant="segment" ariaLabel="Vue du tableau" value={current}
          onChange={(v) => setView(v as 'liste' | 'arbre')}
          options={[{ value: 'liste', label: 'Liste' }, { value: 'arbre', label: 'Arbre' }]} />
      </div>
      {current === 'liste' ? (
        <div style={{ padding: '0 20px' }}>
          <DrawMatchList matches={draw.matches} teamCount={draw.teamCount} now={now ?? new Date(0)} />
        </div>
      ) : (
        // ⚠️ DANS la colonne de la page, bord gauche ET bord droit alignés sur les onglets et le
        // bandeau. Il en débordait (centré sur l'écran, puis étiré vers la droite) : c'était le
        // seul objet de la page à sortir du cadre. Ce qui le fait tenir, c'est `DrawRounds`, qui
        // passe l'arbre principal en échelle compacte quand la taille normale ne tient pas — un
        // tableau de 24 (cinq colonnes) y demande 1 030 px pour 1 040. Plus étroit encore
        // (téléphone), il défile à l'intérieur de son cadre.
        <div style={{ padding: '0 20px' }}>
          <DrawRounds matches={draw.matches} rounds={draw.rounds} teamCount={draw.teamCount}
            highlightTeam={focus} onHighlightTeam={setFocus} />
        </div>
      )}
    </div>
  );
}
