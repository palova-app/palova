'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import type { CourtBlockConflict } from '@/lib/api';

export interface CourtBlocksConflictsProps {
  conflicts: CourtBlockConflict[];
  created: number;
  requested: number;
  /** Nom affiché d'un terrain — l'appelant a la liste, ce composant ne la recharge pas. */
  courtName: (resourceId: string) => string;
  /** Fuseau du club : les heures se lisent chez le club, jamais chez le navigateur. */
  timezone: string;
  busy: boolean;
  /**
   * Reçoit les identifiants des réservations CONFIRMED affichées, jamais « tout ce qui gêne ».
   * ⚠️ OMIS = pas de bouton « Libérer ». C'est le cas de la création multi-terrains du planning :
   * elle NOMME ce qu'elle n'a pas pu prendre, mais libérer une réservation vendue depuis cet
   * écran est un autre geste, qui n'existe pas encore. Un bouton qui promet ce qu'il ne fait
   * pas est pire que pas de bouton.
   */
  onFree?: (reservationIds: string[]) => void;
  onDismiss: () => void;
  /**
   * Le vocabulaire du geste. Défaut : celui d'une épreuve qui BLOQUE des terrains ; la création
   * multi-terrains du planning, elle, en CRÉE.
   * ⚠️ `dismiss` n'est jamais « Fermer » : le ✕ du `DialogShell` porte déjà ce nom accessible, et
   * deux boutons homonymes dans le même dialogue ne se départagent ni à l'œil ni au lecteur
   * d'écran.
   */
  words?: { one: string; many: string; notDone: string; dismiss: string };
}

/**
 * ⚠️ Les DEUX formes sont portées, jamais dérivées par un « + s » : le pluriel de « créneau »
 * est « créneaux », et l'écran affichait « 2 créneaus créés ». Un pluriel ne se calcule pas.
 */
const BLOCK_WORDS = {
  one: 'blocage créé', many: 'blocages créés',
  notDone: 'non bloqués', dismiss: 'Laisser tel quel',
};

const euros = (cents: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100);

/**
 * Ce que le blocage n'a pas pu prendre, nommé. Le club lit des noms et des montants AVANT de
 * décider — c'est ce qui distingue « libérer ces créneaux » d'une annulation en masse à l'aveugle.
 *
 * ⚠️ Rendu dans le PIED du dialogue : dans le corps de page, il serait derrière le voile.
 *
 * ⚠️ Une tenue de place (PENDING) est affichée mais jamais libérée : il n'y a rien à rembourser
 * et elle expire seule en dix minutes.
 */
export function CourtBlocksConflicts({
  conflicts, created, requested, courtName, timezone, busy, onFree, onDismiss, words = BLOCK_WORDS,
}: CourtBlocksConflictsProps) {
  const { th } = useTheme();
  if (conflicts.length === 0) return null;

  const freeable = conflicts.filter((c) => c.status === 'CONFIRMED').map((c) => c.reservationId);

  const when = (iso: string) => new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone,
  }).format(new Date(iso)).replace(':', 'h');

  const who = (c: CourtBlockConflict) => {
    if (!c.holderName) return 'réservation du club';
    if (c.status === 'PENDING') return `${c.holderName} — en cours de paiement`;
    if (c.playerCount > 1) return `${c.holderName} — partie ouverte, ${c.playerCount} joueurs`;
    return c.holderName;
  };

  const btn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 10, padding: '10px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14 } as const;
  const ghost = { border: `1px solid ${th.line}`, cursor: 'pointer', background: 'transparent', color: th.textMute, borderRadius: 9, padding: '7px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 } as const;

  return (
    <div style={{ width: '100%' }}>
      <div style={{ ...dangerBanner(th), marginBottom: 10 }}>
        {conflicts.length === 1 ? '1 créneau déjà réservé' : `${conflicts.length} créneaux déjà réservés`}
        {' '}— {words.notDone}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
        {conflicts.map((c) => (
          <div key={c.reservationId} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontFamily: th.fontUI, fontSize: 13, color: th.text }}>
            <span style={{ color: th.textMute, minWidth: 92 }}>{when(c.startTime)}</span>
            <span style={{ fontWeight: 700, minWidth: 78 }}>{courtName(c.resourceId)}</span>
            <span style={{ flex: 1 }}>{who(c)}</span>
            {c.paidCents > 0 && (
              <span style={{ color: th.textMute, fontVariantNumeric: 'tabular-nums' }}>{euros(c.paidCents)} payés</span>
            )}
          </div>
        ))}
      </div>

      {onFree && freeable.length === 0 && (
        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginBottom: 10 }}>
          Une tenue de place expire seule en dix minutes — réessayez dans un instant.
        </div>
      )}

      {/* ⚠️ UNE chaîne, pas des morceaux entre accolades : JSX ne pose aucune espace entre deux
          frères, le texte se casse en plusieurs nœuds, et toute recherche par texte — test
          compris — tombe à côté. */}
      <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginBottom: 10 }}>
        {`${created} ${created === 1 ? words.one : words.many} sur ${requested}.`}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {onFree && freeable.length > 0 && (
          <button type="button" onClick={() => onFree(freeable)} disabled={busy} style={btn}>
            Libérer ces créneaux
          </button>
        )}
        <button type="button" onClick={onDismiss} disabled={busy} style={onFree ? ghost : btn}>
          {words.dismiss}
        </button>
      </div>
    </div>
  );
}
