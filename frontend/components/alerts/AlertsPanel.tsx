'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { PushNudge } from '@/components/notifications/PushNudge';

/**
 * Panneau d'alertes PARTAGÉ par les deux familles (créneau sur /reserver, partie sur /parties)
 * — `SlotAlertsPanel` et `MatchAlertsPanel` n'en sont plus que des adaptateurs : les deux
 * fichiers étaient identiques ligne à ligne et n'attendaient qu'une retouche pour diverger.
 *
 * ⚠️ Une alerte = UNE PASTILLE, jamais une rangée pleine largeur. La forme d'origine (titre de
 * section + une ligne bordée par alerte + CTA) prenait ~190 px pour trois alertes dont le
 * libellé fait 200 px : on repoussait la grille d'un demi-écran pour afficher du vide. Ici les
 * trois pastilles tiennent sur une rangée (~48 px), et se replient une par ligne sur mobile —
 * soit exactement la forme d'avant, sans son chrome.
 *
 * ⚠️ Les quotas ne s'affichent QUE lorsqu'une famille est pleine : « 2/3 » en permanence est du
 * bruit, « 3/3 » au moment où le bouton va refuser est un service. La feuille reste seule juge
 * (codes `*_LIMIT_REACHED`), on ne fait qu'annoncer.
 */

export interface AlertsPanelRow {
  id: string;
  /** Jour(s) + horaires — le libellé principal, porté par la pastille. */
  main: string;
  /** Attribut secondaire (niveau visé, date de fin) — inline en encre douce, jamais une 2e ligne. */
  sub: string;
  recurring: boolean;
}

interface Props {
  rows: AlertsPanelRow[];
  /** Quotas par famille, pour l'annonce « c'est plein ». */
  maxOneOff: number;
  maxRecurring: number;
  emptyLabel: string;
  /** Phrase de l'invitation au push, propre à la famille d'alertes (créneau / partie).
   *  Obligatoire : c'est le compilateur qui garantit qu'aucune surface n'invite sans dire à quoi. */
  nudgeReason: string;
  /** Alerte tout juste créée : sa pastille est surlignée le temps du toast — le panneau
   *  s'ouvre tout seul à la création, encore faut-il voir OÙ la nouvelle a atterri. */
  highlightId?: string | null;
  onDeleteAlert: (id: string) => void;
  onCreateAlert: () => void;
}

function AlertChip({ row, highlight, onDelete }: { row: AlertsPanelRow; highlight: boolean; onDelete: () => void }) {
  const { th } = useTheme();
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%',
      borderRadius: 999, padding: '4px 5px 4px 10px',
      background: highlight ? `${th.accent}1f` : 'transparent',
      boxShadow: highlight ? `inset 0 0 0 1.5px ${th.accent}` : `inset 0 0 0 1px ${th.line}`,
      transition: 'background .3s, box-shadow .3s',
      fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text,
    }}>
      <Icon name={row.recurring ? 'repeat' : 'bell'} size={13} color={th.accentWarm} style={{ flexShrink: 0 }} />
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {row.main}
        {row.sub && <span style={{ fontWeight: 500, color: th.textMute }}>{` · ${row.sub}`}</span>}
      </span>
      {/* Nomme son objet : douze ✕ homonymes seraient indépartageables, à l'écran comme en test. */}
      <button type="button" aria-label={`Supprimer l'alerte — ${row.main}`} onClick={onDelete} style={{
        border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint,
        fontSize: 14, lineHeight: 1, padding: 4, borderRadius: 999, flexShrink: 0,
        WebkitTapHighlightColor: 'transparent',
      }}>✕</button>
    </span>
  );
}

export function AlertsPanel({ rows, maxOneOff, maxRecurring, emptyLabel, nudgeReason, highlightId, onDeleteAlert, onCreateAlert }: Props) {
  const { th } = useTheme();
  const recurring = rows.filter((r) => r.recurring);
  const oneOff = rows.filter((r) => !r.recurring);
  const full = [
    recurring.length >= maxRecurring ? `récurrentes ${recurring.length}/${maxRecurring}` : null,
    oneOff.length >= maxOneOff ? `ponctuelles ${oneOff.length}/${maxOneOff}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div style={{
      borderRadius: 14, background: th.bgElev, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: 10,
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
    }}>
      {/* Sans cette phrase, un panneau vide n'est plus qu'un bouton posé sur du vide. */}
      {rows.length === 0 && (
        <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>{emptyLabel}</span>
      )}
      {[...recurring, ...oneOff].map((row) => (
        <AlertChip key={row.id} row={row} highlight={row.id === highlightId} onDelete={() => onDeleteAlert(row.id)} />
      ))}
      <button type="button" onClick={onCreateAlert} style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer',
        border: 'none', background: 'transparent', borderRadius: 999, padding: '5px 11px',
        boxShadow: `inset 0 0 0 1px ${th.accent}`,
        fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.accentInk,
        WebkitTapHighlightColor: 'transparent',
      }}>
        <Icon name="bell" size={13} color={th.accentInk} />
        Créer une alerte
      </button>
      <Link href="/me/demandes" style={{ color: th.accentInk, fontSize: 12, fontWeight: 600, padding: '8px 6px' }}>Gérer mes demandes →</Link>
      {full && (
        <span style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.accentWarm, fontVariantNumeric: 'tabular-nums' }}>
          {`Quota atteint : ${full}`}
        </span>
      )}
      {/* ⚠️ `flexBasis: '100%'` : ce panneau est une rangée de PASTILLES en flex-wrap, pas une
          pile. L'invitation prend sa propre rangée SOUS elles, sans casser la compacité qui
          était tout le sujet de la refonte du 2026-08-10. Et seulement s'il y a une alerte :
          un panneau vide ne promet rien, il n'y a rien à activer. */}
      {rows.length > 0 && <PushNudge reason={nudgeReason} style={{ flexBasis: '100%' }} />}
    </div>
  );
}
