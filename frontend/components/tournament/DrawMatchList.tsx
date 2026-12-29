'use client';
import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { bracketTrees, placesLabel } from '@/lib/tournament/tournamentDraw';
import { AnyDrawMatch, DrawMatchCard, teamLabel } from './DrawMatchCard';
import { heading, meta, notionInk, sectionRule } from '@/lib/tournament/tournamentTheme';
import { inkOn } from '@/lib/theme/theme';

/**
 * **Le tableau en LISTE — la vue d'un téléphone.**
 *
 * L'arbre est la bonne image sur un grand écran : il montre d'un coup d'œil d'où vient une
 * paire et où elle va. Sur 390 px il défile horizontalement, et chercher SON match y demande
 * de balayer quatre colonnes. La liste répond à l'autre question, la plus fréquente le jour J :
 * « qui joue, sur quel terrain, où en est-on ».
 *
 * ⚠️ **Ce n'est pas un second découpage du tableau** : `bracketTrees` reste le juge UNIQUE de
 * « quels blocs existe-t-il », et `DrawMatchCard` le seul dessin d'un match. Deux décompositions
 * finiraient par ne plus dire la même chose — et l'écran qui aurait tort serait celui qu'on
 * regarde au bord du terrain.
 *
 * ⚠️ **Un bloc de classement se nomme par ce qu'il DÉCIDE, pas par ce qu'il accueille** : les
 * blocs « entrée places 5 à 8 » et « entrée places 7 à 8 » coexistent, donc deux pastilles
 * « 5 · 8 » et « 7 · 8 » seraient illisibles. On prend les places de sa FINALE — exactement ce
 * qu'affiche déjà le rail de gauche de la vue en arbre.
 *
 * ⚠️ **Les libellés de tour viennent des matchs eux-mêmes** (`m.label` : « Tour 1 »,
 * « Places 1-8 », « Finale »), comme les titres de colonnes de l'arbre. Les réécrire en
 * « 1/8, 1/4 » ici ferait parler les deux vues de deux tournois différents.
 */
export function DrawMatchList({ matches, teamCount, onTapMatch, now }: {
  matches: AnyDrawMatch[];
  /** Effectif réel — écarte les blocs de places que personne ne peut atteindre. */
  teamCount?: number;
  onTapMatch?: (m: AnyDrawMatch) => void;
  now: Date;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const trees = useMemo(() => bracketTrees(matches, teamCount), [matches, teamCount]);

  const [treeIdx, setTreeIdx] = useState(0);
  const [roundIdx, setRoundIdx] = useState(0);
  // Le J/A réinitialise un tableau pendant qu'on le lit : un index hors bornes rendrait du vide.
  const tree = trees[treeIdx] ?? trees[0] ?? null;
  useEffect(() => { if (treeIdx >= trees.length) setTreeIdx(0); }, [trees.length, treeIdx]);
  useEffect(() => { setRoundIdx(0); }, [treeIdx]);

  if (!tree) return null;
  const round = tree.rounds[roundIdx] ?? tree.rounds[0];
  if (!round) return null;

  // Même partage que `DrawRounds` : ce qui se joue d'un côté, ce qui est exempté de l'autre.
  const played = round.filter((m) => !m.teamABye && !m.teamBBye);
  const exemptNames = round
    .filter((m) => m.teamABye || m.teamBBye)
    .map((m) => teamLabel(m.teamA) || teamLabel(m.teamB))
    .filter(Boolean);

  // ⚠️ La pastille active est un aplat d'ENCRE, pas de couleur, et ça reste vrai après le retour
  // des teintes du 2026-09-22 : ces deux rangées servent à se DÉPLACER dans le tableau, elles ne
  // signalent aucun état. Elles étaient un aplat de signature avant le 2026-09-21 — deux rangées
  // de bleu juste au-dessus du tableau, qui en porte déjà, et c'est le tableau qu'on regarde.
  const accent = th.text;
  const ink = th.textMute;

  return (
    <div>
      {/* Deux rangées de pastilles, chacune défilante : sur 390 px un tableau de 16 compte
          huit blocs et quatre tours, aucun repli ne les fait tenir sur une ligne. */}
      {trees.length > 1 && (
        <PillRow label="Bloc du tableau">
          {trees.map((t, i) => {
            const final = t.rounds[t.rounds.length - 1][0];
            return (
              <Pill key={t.label} active={i === treeIdx} accent={accent} ink={ink} th={th}
                onClick={() => setTreeIdx(i)}>
                {i === 0 ? 'Principal' : placesLabel([final.bracketFrom, final.bracketTo])}
              </Pill>
            );
          })}
        </PillRow>
      )}

      <PillRow label="Tour">
        {tree.rounds.map((r, i) => (
          <Pill key={r[0].id} active={i === roundIdx} accent={accent} ink={ink} th={th}
            onClick={() => setRoundIdx(i)}>
            {r[0].label}
          </Pill>
        ))}
      </PillRow>

      <div style={{
        display: 'flex', alignItems: 'baseline', gap: 10, margin: '18px 0 10px', flexWrap: 'wrap',
      }}>
        <span style={heading(th, 'section')}>{round[0].label}</span>
        <span style={meta(th, 13.5)}>
          {played.length} match{played.length > 1 ? 's' : ''}
          {exemptNames.length > 0 && ` · ${exemptNames.length} exempt${exemptNames.length > 1 ? 's' : ''}`}
        </span>
      </div>

      {/* Une colonne sur téléphone, deux dès qu'il y a la place : les lignes gardent leur
          largeur de lecture au lieu de s'étirer sur 1 200 px. */}
      <div style={{
        display: 'grid', gap: 10,
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))',
      }}>
        {played.map((m) => (
          <DrawMatchCard key={m.id} m={m} all={matches} now={now} showCourt
            onTap={onTapMatch ? () => onTapMatch(m) : undefined} />
        ))}
      </div>

      {/* ⚠️ **Les exemptions sont REGROUPÉES sur une ligne**, comme sur l'écran de salle et dans
          les colonnes de l'arbre. Un tableau de 32 pour 17 binômes compte 15 exemptés au premier
          tour : en lignes pleines, le SEUL match réellement joué de ce tour était noyé sous
          quinze blocs de trois lignes qui n'annoncent rien. L'information reste — les exemptés
          sont NOMMÉS, pas juste comptés — à sa juste importance. */}
      {exemptNames.length > 0 && (
        <div style={{ ...sectionRule(th), marginTop: 14, paddingTop: 10 }}>
          {/* ⚠️ La teinte `bye` : une ABSENCE, donc une ardoise qui ne réclame rien. Elle nomme
              la notion sans lui donner le poids d'un match qui se joue. */}
          <span style={{ ...meta(th, 12.5), color: notionInk(th.mode, tints.bye), fontWeight: 600 }}>exempts ce tour&nbsp;· </span>
          <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 500, color: th.textMute, lineHeight: 1.5 }}>
            {exemptNames.join(', ')}
          </span>
        </div>
      )}
    </div>
  );
}

function PillRow({ label, children }: { label: string; children: React.ReactNode }) {
  const { th } = useTheme();
  // ⚠️ Un SEGMENTÉ par rangée, plus des pastilles détachées : même langage que la bascule
  // Liste / Arbre juste au-dessus (`TournamentTabs`). Le conteneur défile seul sur 390 px —
  // un tableau de 16 compte huit blocs, aucun repli ne les fait tenir sur une ligne.
  return (
    <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', marginTop: 8 }}>
      <div role="group" aria-label={label} style={{
        display: 'inline-flex', gap: 2, padding: 3, borderRadius: 11, background: th.surface2,
      }}>
        {children}
      </div>
    </div>
  );
}

function Pill({ active, accent, ink, th, onClick, children }: {
  active: boolean; accent: string; ink: string;
  th: { fontUI: string };
  onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} style={{
      flexShrink: 0, cursor: 'pointer', borderRadius: 8,
      padding: '6px 13px', border: 'none',
      fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
      // ⚠️ L'encre d'un aplat vient d'`inkOn`, jamais d'un `#fff` en dur.
      background: active ? accent : 'transparent',
      color: active ? inkOn(accent) : ink,
    }}>{children}</button>
  );
}
