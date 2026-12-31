'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { figure, heading, meta, rowRule, signatureMark, tournoiPaper } from '@/lib/tournament/tournamentTheme';
import { splitPairs } from '@/lib/level/playerPage';
import { Glass } from './Glass';
import type { TournamentParticipant } from '@/lib/api';

/** Au-delà, chercher son nom dans la liste devient une corvée : le champ apparaît. */
const SEARCH_FROM = 16;
const fullNames = (p: TournamentParticipant) =>
  `${p.captain.firstName} ${p.captain.lastName} ${p.partner.firstName} ${p.partner.lastName}`;

/** « 4 000 » — séparateur de milliers français (espace fine insécable), jamais « 4000 ». */
const FR = new Intl.NumberFormat('fr-FR');
export const frNumber = (n: number) => FR.format(n);

/**
 * **Les paires engagées : chaque classement en face de SON joueur** (2026-09-23).
 *
 * La ligne se lit comme une addition : deux joueurs avec leur rang, puis le poids de la
 * paire, qui est leur somme. Auparavant, les points des deux joueurs étaient ramassés en
 * « 4000 + 3600 » au bout de la ligne, loin des noms : on ne savait ni à qui ils étaient, ni
 * ce que voulait dire le grand nombre au-dessus.
 *
 * ⚠️ L'ordre vient du SERVEUR (celui du tirage s'il existe) : jamais retrié ici.
 * ⚠️ Le poids affiché est celui du SERVEUR (`seedWeight`), qui a placé les têtes de série — il
 * est nul si un classement manque, sauf saisie manuelle du juge-arbitre. On ne le recalcule
 * jamais ici : un deuxième calcul finirait par ne plus dire la même chose que le tirage.
 * ⚠️ Un classement inconnu s'écrit « non classé », jamais « 0 » ni un tiret muet.
 * ⚠️ La jauge rend les poids COMPARABLES, elle n'ajoute rien au nombre : normalisée entre la
 * plus faible et la plus forte paire du tableau, jamais sur un maximum absolu.
 * Le plus PETIT poids est la meilleure paire : c'est lui qui a la barre la plus longue.
 * ⚠️ Ma paire est l'objet de verre de l'écran — et le seul —, retrouvée par l'identifiant de
 * MON inscription, jamais par le nom.
 */
export function PairsTab({ participants, myRegId }: { participants: TournamentParticipant[] | null; myRegId?: string }) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const wide = useIsDesktop(720);
  const [q, setQ] = useState('');

  if (participants == null) return <p style={{ ...meta(th, 14.5), padding: '0 var(--tp-gutter, 20px)' }}>Chargement…</p>;
  if (participants.length === 0) {
    return <p style={{ ...meta(th, 14.5), padding: '0 var(--tp-gutter, 20px)', lineHeight: 1.5 }}>Aucun binôme inscrit pour l’instant.</p>;
  }

  const sig = signatureMark(th.mode, tints.signature);
  const track = tournoiPaper(th.mode).track;
  const drawn = participants.some((p) => p.seed != null);
  const showPoints = participants.some((p) => p.captainRankPoints != null || p.partnerRankPoints != null || p.seedWeight != null);

  // Bornes de la jauge, sur TOUTES les paires (attente comprise : elles sont dans la même liste).
  const weights = participants.map((p) => p.seedWeight).filter((w): w is number => w != null && w > 0);
  const maxW = weights.length ? Math.max(...weights) : 0;
  const minW = weights.length ? Math.min(...weights) : 0;
  /** Part de jauge, jamais nulle : la paire la plus faible garde une barre visible. */
  const ratio = (w: number) => (maxW === minW ? 1 : 0.18 + 0.82 * ((maxW - w) / (maxW - minW)));

  const needle = q.trim().toLowerCase();
  const { confirmed, waitlist } = splitPairs(
    participants.filter((p) => !needle || fullNames(p).toLowerCase().includes(needle)),
  );

  const pointsCol = 86;
  /**
   * La grille des grands écrans, partagée par l'en-tête et chaque ligne : numéro · joueurs ·
   * classement · respiration · poids · jauge. La jauge est BORNÉE (168 px) et calée au bord
   * droit : pleine largeur, elle devenait l'objet principal de la ligne à la place des noms.
   */
  const wideGrid: CSSProperties = {
    display: 'grid', columnGap: 16,
    gridTemplateColumns: '44px minmax(0, 1fr) 112px 24px 76px minmax(96px, 168px)',
  };

  /** Le rang d'UN joueur, sur sa ligne. */
  const points = (n: number | null | undefined): ReactNode => n != null
    ? <span style={{ ...figure(th, 14, 500), color: th.textMute }}>{frNumber(n)}</span>
    : <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontStyle: 'italic', color: th.textMute }}>non classé</span>;

  const gauge = (w: number, dim: boolean, inline = false) => (
    <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: track, overflow: 'hidden', ...(inline ? {} : { marginTop: 7 }) }}>
      <div style={{ height: '100%', width: `${Math.round(ratio(w) * 100)}%`, borderRadius: 2, background: sig, opacity: dim ? 0.45 : 1 }} />
    </div>
  );

  const row = (p: TournamentParticipant, n: number, last: boolean, waiting: boolean) => {
    const mine = myRegId != null && p.id === myRegId;
    // Tableau tiré : le numéro EST la tête de série, il porte la pastille commune (SeedBadge).
    const seeded = drawn && !waiting;
    const num = seeded ? <SeedBadge seed={n} size={13} /> : n;
    const w = p.seedWeight ?? null;

    const player = (first: string, lastName: string, pts: number | null | undefined, lead: boolean) => (
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, minWidth: 0 }}>
        <span style={{
          flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 15.5, fontWeight: lead ? 650 : 550,
          color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{first} {lastName}</span>
        {showPoints && <span style={{ width: pointsCol, flexShrink: 0, textAlign: 'right' }}>{points(pts)}</span>}
      </div>
    );

    const you = mine && (
      <span style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: th.accent, color: th.onAccent, flexShrink: 0 }}>
        Vous
      </span>
    );

    if (wide) {
      // ⚠️ UNE grille, la MÊME que l'en-tête (`WIDE_COLS`) : chaque nombre tombe pile sous son
      // titre, d'une ligne à l'autre. Numéro, poids et jauge couvrent les deux lignes de noms et
      // se centrent entre elles ; les points restent sur la ligne de LEUR joueur.
      const nameCell = (first: string, lastName: string, lead: boolean, row: number) => (
        <span style={{ gridColumn: 2, gridRow: row, display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
          <span style={{
            minWidth: 0, fontFamily: th.fontUI, fontSize: 15.5, fontWeight: lead ? 650 : 500,
            color: lead ? th.text : th.textMute, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{first} {lastName}</span>
          {lead && you}
        </span>
      );
      const ptsCell = (pts: number | null | undefined, row: number) => showPoints && (
        <span style={{ gridColumn: 3, gridRow: row, textAlign: 'right' }}>{points(pts)}</span>
      );
      const body = (
        <div style={{ ...wideGrid, gridTemplateRows: 'auto auto', rowGap: 3, alignItems: 'baseline', padding: '15px 0' }}>
          <span style={{ gridColumn: 1, gridRow: '1 / 3', alignSelf: 'center', ...figure(th, 26, 600), color: th.textMute, lineHeight: 1 }}>{num}</span>
          {nameCell(p.captain.firstName, p.captain.lastName, true, 1)}
          {nameCell(p.partner.firstName, p.partner.lastName, false, 2)}
          {ptsCell(p.captainRankPoints, 1)}
          {ptsCell(p.partnerRankPoints, 2)}
          {w != null && (
            <>
              <span style={{ gridColumn: 5, gridRow: '1 / 3', alignSelf: 'center', ...figure(th, 19, 650), color: waiting ? th.textMute : th.text, lineHeight: 1 }}>
                {frNumber(w)}
              </span>
              <span style={{ gridColumn: 6, gridRow: '1 / 3', alignSelf: 'center' }}>{gauge(w, waiting, true)}</span>
            </>
          )}
        </div>
      );
      return (
        <li key={p.id} style={mine ? { margin: '8px -16px' } : rowRule(th, last)}>
          {mine ? <Glass label="Votre binôme" style={{ padding: '0 16px' }}>{body}</Glass> : body}
        </li>
      );
    }

    const weightBlock = w != null && (
      <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${th.lineStrong}` }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span style={{ ...meta(th, 12.5), flex: 1 }}>Poids de la paire</span>
          <span style={{ ...figure(th, 16, 650), color: th.text, width: pointsCol, textAlign: 'right' }}>{frNumber(w)}</span>
        </div>
        {gauge(w, waiting)}
      </div>
    );

    const body = (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: '16px 0' }}>
        <span style={{ ...figure(th, 24, 600), color: th.textMute, lineHeight: 1, width: seeded ? 46 : 34, flexShrink: 0, paddingTop: 2 }}>{num}</span>
        <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 3 }}>
          {player(p.captain.firstName, p.captain.lastName, p.captainRankPoints, true)}
          {player(p.partner.firstName, p.partner.lastName, p.partnerRankPoints, false)}
          {weightBlock}
          {mine && <span style={{ justifySelf: 'start', marginTop: 6 }}>{you}</span>}
        </div>
      </div>
    );

    // ⚠️ Le verre déborde dans la gouttière de ce qu'il ajoute en marge intérieure : numéro et
    // noms restent sur la même verticale que les autres lignes (et que l'onglet « Accueil »).
    return (
      <li key={p.id} style={mine ? { margin: '8px -16px' } : rowRule(th, last)}>
        {mine ? <Glass label="Votre binôme" style={{ padding: '0 16px' }}>{body}</Glass> : body}
      </li>
    );
  };

  const colHead: CSSProperties = { ...meta(th, 12.5) };

  return (
    <div style={{ padding: '0 var(--tp-gutter, 20px)' }}>
      {participants.length >= SEARCH_FROM && (
        <input type="search" aria-label="Rechercher un joueur" placeholder="Rechercher un joueur" value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{
            width: '100%', maxWidth: 360, marginBottom: 18, padding: '10px 12px', borderRadius: 6,
            border: 'none', boxShadow: `inset 0 0 0 1px ${th.lineStrong}`, background: th.surface2,
            fontFamily: th.fontUI, fontSize: 14.5, color: th.text, boxSizing: 'border-box',
          }} />
      )}

      {/* En-tête de colonnes, sur grand écran seulement : il dit ce que sont les nombres. Sur
          téléphone, le poids porte son libellé. */}
      {wide && showPoints && (
        <div aria-hidden="true" style={{ ...wideGrid, padding: '0 0 9px', borderBottom: `1px solid ${th.lineStrong}` }}>
          <span style={colHead}>N°</span>
          <span style={colHead}>Joueurs</span>
          <span style={{ ...colHead, textAlign: 'right' }}>Classement</span>
          <span />
          <span style={{ ...colHead, gridColumn: '5 / 7' }}>Poids de la paire</span>
        </div>
      )}

      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {confirmed.map((p, i) => row(p, p.seed ?? i + 1, i === confirmed.length - 1, false))}
      </ol>

      {waitlist.length > 0 && (
        <>
          <h2 style={{ ...heading(th, 'section'), margin: '32px 0 4px' }}>Liste d’attente · {waitlist.length}</h2>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {waitlist.map((p, i) => row(p, i + 1, i === waitlist.length - 1, true))}
          </ol>
        </>
      )}

      {showPoints && (
        <p style={{ ...meta(th, 12.5), margin: '18px 0 0', lineHeight: 1.55, maxWidth: '65ch' }}>
          Le poids d’une paire est la somme des classements de ses deux joueurs : le plus petit est le plus fort. Il décide de l’ordre
          {drawn ? ' et a placé les têtes de série.' : ' et placera les têtes de série au tirage.'}
        </p>
      )}
    </div>
  );
}
