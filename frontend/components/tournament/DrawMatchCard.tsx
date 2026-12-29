'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import type { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { LiveDot } from '@/components/ui/atoms';
import type { DrawMatch, PublicDrawMatch } from '@/lib/api';
import { formatElapsed, isLive, liveMinutes, matchNumber, matchState, slotSourceLabel } from '@/lib/tournament/tournamentDraw';
import { courtName, pairShort, slotCandidates } from '@/lib/tournament/tvScenes';
import {
  GOLD, RADIUS_TAP, figure, matchPaint, matchTag, meta, onTint,
  seatInk, signatureMark, tvDisplay,
} from '@/lib/tournament/tournamentTheme';

export type AnyDrawMatch = DrawMatch | PublicDrawMatch;

/** Nom affichable d'une équipe. */
export function teamLabel(t: { players: [string, string] } | null): string {
  return t ? t.players.join(' / ') : '';
}

/** Clé d'identité d'une équipe pour le surlignage (regId si connu, sinon les noms). */
export function matchTeamKey(t: { players: [string, string]; regId?: string } | null): string | null {
  if (!t) return null;
  return t.regId ?? t.players.join(' / ');
}

/**
 * Une ligne d'équipe. Deux registres, et ils ne se ressemblent pas parce qu'ils ne sont pas lus
 * de la même distance :
 *
 * - **sur la feuille** (défaut) : le nom posé sur un filet, les manches nues à droite. Le
 *   vainqueur est en gras sur un filet encré — aucun fond, aucune pastille ;
 * - **sur la télé** (`big`) : capitale condensée pour tenir un nom entier à cinq mètres, et
 *   chaque manche en PAVÉ. Alignés à nu, les chiffres se perdaient dans la ligne à cette
 *   distance ; en pavés, l'œil compte les manches sans lire.
 */
function TeamLine({ m, slot, all, big, dimmed }: {
  m: AnyDrawMatch; slot: 1 | 2; all: AnyDrawMatch[]; big?: boolean; dimmed?: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const t = slot === 1 ? m.teamA : m.teamB;
  const isWinner = m.winner === slot;
  const decided = m.winner != null;
  const sets = m.sets ?? [];
  const scores = sets.map((s) => (slot === 1 ? s[0] : s[1]));
  const forfeited = m.forfeitTeam === slot;
  const source = t ? '' : slotSourceLabel(m, slot, all) || 'À déterminer';
  const isFinal = m.winnerRank === 1;
  const ink = seatInk(th, { known: t != null, decided, winner: isWinner });

  // ── Écran de salle : le registre du tableau d'affichage.
  if (big) {
    const candidates = t ? null : slotCandidates(m, slot, all);
    // ⚠️ Le pavé du score gagnant porte la SIGNATURE depuis le 2026-09-22 : en encre pure, il
    // était un rectangle noir — le point le plus regardé de la télé, et le seul sans couleur.
    const fill = isWinner ? signatureMark(th.mode, tints.signature) : th.surface2;
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, minHeight: 54, padding: '3px 0',
        borderBottom: `${isWinner ? 3 : 1}px solid ${isWinner ? (isFinal ? GOLD : signatureMark(th.mode, tints.signature)) : th.line}`,
        opacity: dimmed ? 0.42 : 1,
      }}>
        {t?.seed != null && (
          // Le rang de série porte sa pastille : c'est ce qu'Emil a nommé en premier.
          <SeedBadge seed={t.seed} size={17} style={{ minWidth: 52, textAlign: 'center' }} />
        )}
        <span style={{
          flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          // ⚠️ Bebas ne vit QUE sur la télé. Elle tient un nom de paire entier sur une ligne là
          // où Geist le tronque — c'est ce qu'on lui demande, pas un effet.
          ...tvDisplay(34), color: t ? (isWinner || !decided ? th.text : th.textMute) : th.textFaint,
        }}>
          {t ? teamLabel(t) : candidates ? (
            // ⚠️ **Sur la télé, une place vide NOMME les deux paires qui peuvent y arriver.**
            // Avant le premier score, « Vainqueur M9 » occupait les deux tiers du plateau en
            // gris : un écran qui ne dit rien. La provenance reste, en petit, devant.
            <>
              <span style={{ ...tvDisplay(20), color: th.textFaint, marginRight: 12 }}>{source}</span>
              <span style={{ color: th.textMute }}>{pairShort(candidates[0])}</span>
              <span style={{ ...tvDisplay(22), color: th.textFaint, margin: '0 10px' }}>ou</span>
              <span style={{ color: th.textMute }}>{pairShort(candidates[1])}</span>
            </>
          ) : source}
          {forfeited && <span style={{ ...tvDisplay(26), marginLeft: 10, color: th.textMute }}>forfait</span>}
        </span>
        <span style={{ display: 'inline-flex', gap: 7, flexShrink: 0 }}>
          {scores.map((v, i) => (
            <span key={i} style={{
              ...tvDisplay(40), minWidth: 44, height: 50, lineHeight: '50px', textAlign: 'center',
              // ⚠️ `onTint(fill)` et non un blanc en dur : le pavé change de couleur avec le
              // mode, donc son encre doit être tranchée sur le fond RÉEL.
              borderRadius: 8, background: fill, color: isWinner ? onTint(fill) : th.textMute,
            }}>{v}</span>
          ))}
        </span>
      </div>
    );
  }

  // ── Sur la feuille.
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, minHeight: 27,
      borderBottom: `${isWinner ? 2 : 1}px solid ${isWinner ? (isFinal ? GOLD : signatureMark(th.mode, tints.signature)) : th.line}`,
      paddingBottom: isWinner ? 0 : 1,
      opacity: dimmed ? 0.42 : 1,
    }}>
      {t?.seed != null && (
        <SeedBadge seed={t.seed} size={10} style={{ minWidth: 34, textAlign: 'center' }} />
      )}
      <span style={{
        flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontFamily: th.fontUI, fontSize: 14, ...ink,
      }}>
        {t ? teamLabel(t) : source}
        {forfeited && (
          <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 600, color: th.textMute }}>forfait</span>
        )}
      </span>
      <span style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
        {scores.map((v, i) => (
          <span key={i} style={{
            ...figure(th, 13.5, isWinner ? 700 : 500),
            color: isWinner ? th.text : th.textMute, minWidth: 14, textAlign: 'center',
          }}>{v}</span>
        ))}
      </span>
    </div>
  );
}

/**
 * **Un match, en ligne sur la feuille.**
 *
 * C'était une carte — fond, ombre portée, anneau, liseré d'état, pastille de tour teintée. Dans
 * une liste de trente-deux, ces cartes empilées se lisaient comme un tableau de bord ; et un
 * match n'a pas besoin de flotter au-dessus de quoi que ce soit pour exister. Reste une ligne :
 * le numéro dans la marge, deux noms sur leurs filets, ce qui distingue CE match à droite.
 *
 * ⚠️ **Le seul reste de couleur est le trait du match EN COURS.** Voir la règle 3 de
 * `lib/tournament/tournamentTheme.ts` avant d'en rajouter une.
 */
export function DrawMatchCard({ m, all, big, onTap, highlighted, dimmed, now, domId, ariaLabel, showBand, showCourt, quietLive }: {
  m: AnyDrawMatch;
  all: AnyDrawMatch[];
  big?: boolean;
  onTap?: () => void;
  highlighted?: boolean;
  dimmed?: boolean;
  now: Date;
  domId?: string;
  /** Libellé accessible du bouton quand `onTap` n'ouvre pas la saisie de score (ex. surlignage). */
  ariaLabel?: string;
  /**
   * Affiche la bande de places DANS la ligne. Réservé à l'écran TV : sur la feuille, la bande
   * est portée une fois par tête de bande.
   */
  showBand?: boolean;
  /** Vue en LISTE : annonce « terminé · Court 2 » sur un match déjà joué. */
  showCourt?: boolean;
  /** Écran de salle : chrono et terrain sont déjà écrits en tête de bloc, pas une 2ᵉ fois. */
  quietLive?: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const live = isLive(m);
  const bye = m.teamABye || m.teamBBye;
  const isFinal = m.winnerRank === 1;
  const state = matchState(m);
  const paint = matchPaint(th.mode, state, isFinal, th.surface, tints);

  const style: CSSProperties = {
    textAlign: 'left', width: '100%', display: 'block',
    background: 'transparent', border: 'none',
    borderRadius: onTap ? RADIUS_TAP : 0,
    padding: big ? '10px 0 12px' : '5px 0 6px',
    // Le trait dans la marge du match en cours — la seule couleur de la liste.
    boxShadow: paint.rail ? `inset ${big ? 5 : 3}px 0 0 0 ${paint.rail}` : 'none',
    paddingLeft: paint.rail ? (big ? 14 : 9) : 0,
    // ⚠️ Le parcours suivi passe par l'accent du CLUB, pas par la palette du tournoi : c'est la
    // réponse à un GESTE du lecteur, donc la couleur des gestes. Même règle que le focus.
    ...(highlighted ? { background: th.surface2 } : null),
    opacity: dimmed ? 0.35 : bye ? 0.55 : 1,
    transition: 'opacity .16s ease',
  };

  const inner = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: big ? 6 : 2 }}>
        <span style={big ? { ...figure(th, 15, 600), color: th.textFaint } : matchTag(th)}>
          M{matchNumber(m, all)}
        </span>
        {showBand && (
          <span style={{
            ...(big ? tvDisplay(19) : { fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 600 }),
            color: isFinal ? GOLD : th.textMute,
          }}>{m.label}</span>
        )}
        {live && !quietLive && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LiveDot size={big ? 9 : 7} />
            <span style={{ ...figure(th, big ? 15 : 11), color: paint.ink }}>
              {formatElapsed(liveMinutes(m.startedAt, now))}
            </span>
            {m.courtLabel && (
              <span style={meta(th, big ? 15 : 11.5)}>· {m.courtLabel}</span>
            )}
          </span>
        )}
        {!live && bye && (
          <span style={{ marginLeft: 'auto', ...meta(th, big ? 15 : 11), color: th.textFaint }}>exempt</span>
        )}
        {/* ⚠️ Ces deux mentions ne sont écrites qu'en LISTE : dans l'arbre, la colonne et
            l'encre du filet le disent déjà, et le mot mangerait la largeur d'un nom. */}
        {showCourt && state === 'done' && (
          <span style={{ marginLeft: 'auto', ...meta(th, big ? 15 : 11), color: th.textFaint }}>
            terminé{m.courtLabel ? ` · ${m.courtLabel}` : ''}
          </span>
        )}
        {showCourt && state === 'ready' && (
          <span style={{ marginLeft: 'auto', ...meta(th, big ? 15 : 11), color: th.text, fontWeight: 600 }}>
            {m.courtLabel ? `à suivre · ${courtName(m.courtLabel)}` : 'à jouer'}
          </span>
        )}
      </div>
      <TeamLine m={m} slot={1} all={all} big={big} />
      <TeamLine m={m} slot={2} all={all} big={big} />
    </>
  );

  return onTap ? (
    <button type="button" onClick={onTap} className="pl-sheet-tap" data-match-id={domId}
      aria-label={ariaLabel ?? `${m.winner ? 'Corriger' : 'Saisir'} le score : ${teamLabel(m.teamA)} contre ${teamLabel(m.teamB)}`}
      style={{ ...style, cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }}>
      {inner}
    </button>
  ) : (
    <div style={style} data-match-id={domId}>{inner}</div>
  );
}
