'use client';
import { CSSProperties, ReactNode } from 'react';
import { ClubReservation } from '@/lib/api';
import { fmtEuros } from '@/lib/caisse/caisse';
import { QueueEntry, placePaymentDots, queueDayKey } from '@/lib/caisse/caisseRegister';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { kicker, moneyStyle } from '@/lib/theme/theme';

import { PaymentDots } from '@/components/admin/PaymentDots';

function fmtTime(iso: string): string { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); }
function fmtDay(iso: string): string { return new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }); }

/**
 * Hauteur des deux en-têtes qui ouvrent la file (« À encaisser d'abord » puis la ligne de
 * date), gaps compris — c'est de cette hauteur que la première réservation de la file est
 * décalée vers le bas, alors que la carte d'encaissement, à sa droite, démarre au ras du
 * conteneur. La page s'en sert pour aligner les deux colonnes.
 * ⚠️ Vaut ce calcul-ci, et il n'est exact que parce que les deux en-têtes ont une
 * `line-height` FIXE : 18 (2 + 14 + 2) + 8 + 16 (2 + 14 + 0) + 8 = 50.
 */
export const QUEUE_TOP_OFFSET = 50;

export interface QueueListProps {
  toCollect: QueueEntry<ClubReservation>[];
  settled: QueueEntry<ClubReservation>[];
  playersOf: (r: ClubReservation) => number;
  selectedId: string | null;
  onSelect: (r: ClubReservation) => void;
}

/**
 * Zone « file » de la Caisse express : réservations à encaisser (chronologique)
 * puis soldées. Une ligne = heure · titulaire · terrain, pastilles, reste dû.
 */
export function QueueList({ toCollect, settled, playersOf, selectedId, onSelect }: QueueListProps) {
  const { th } = useTheme();

  // ⚠️ `lineHeight` et `padding` sont posés ICI, après `kicker`, et ne doivent pas bouger :
  // `QUEUE_TOP_OFFSET` en dérive à la main (18 + 8 + 16 + 8 = 50). Seuls la taille, la
  // graisse, la couleur et l'interlettrage viennent du jeton.
  const header = (label: string) => (
    <div style={{ ...kicker(th), lineHeight: '14px', padding: '2px 4px' }}>{label}</div>
  );

  const row = (e: QueueEntry<ClubReservation>, done: boolean) => {
    const r = e.r;
    const who = r.title?.trim() ? r.title : r.user ? `${r.user.firstName} ${r.user.lastName}` : 'Événement';
    const sel = r.id === selectedId;
    const dots = placePaymentDots(r, playersOf(r), e.due);
    const st: CSSProperties = {
      display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
      background: th.surface, border: 'none', borderRadius: 12, padding: '10px 12px', cursor: 'pointer',
      boxShadow: sel ? `0 0 0 2px ${th.accent}` : `inset 0 0 0 1px ${th.line}`,
      opacity: done && !sel ? 0.72 : 1, fontFamily: th.fontUI,
    };
    return (
      <button key={r.id} type="button" onClick={() => onSelect(r)} aria-current={sel || undefined} style={st}>
        {/* L'heure garde son bleu : c'est le repère qu'on descend du regard dans la file. */}
        <span style={{ fontFamily: th.fontMono, fontSize: 14, fontWeight: 700, color: th.accentInk, flexShrink: 0, letterSpacing: '-0.02em' }}>{fmtTime(r.startTime)}</span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {/* Le NOM du client est l'information n°1 après le montant : il passe en `text`, et
              c'est le terrain — secondaire — qui descend en `textMute`. C'était l'inverse. */}
          <span style={{ fontSize: 14, fontWeight: 600, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.15 }}>{who}</span>
          <span style={{ display: 'inline-flex', alignSelf: 'flex-start', maxWidth: '100%', background: `${th.accent}22`, borderRadius: 999, padding: '2px 10px' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: th.textMute, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.resource.name}</span>
          </span>
        </span>
        {dots && !done && <PaymentDots dots={dots} color={th.accent} />}
        {done
          ? <span style={{ fontSize: 12.5, fontWeight: 700, color: th.settled, whiteSpace: 'nowrap' }}>✓ Soldé</span>
          : <span style={{ ...moneyStyle(th, 'md', 'due'), whiteSpace: 'nowrap' }}>{fmtEuros(e.remaining)}</span>}
      </button>
    );
  };

  // Séparateur de date : la file est triée par jour (queueGroups) — une ligne de date ouvre
  // chaque groupe de jours dans chaque zone, pour toujours savoir sur quel jour on encaisse.
  const dateRow = (iso: string, keyPrefix: string) => (
    <div key={`${keyPrefix}:${queueDayKey(iso)}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 4px 0', height: 16, boxSizing: 'border-box' }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11, lineHeight: '14px', fontWeight: 700, color: th.textMute }}>{fmtDay(iso)}</span>
      <span aria-hidden style={{ flex: 1, height: 1, background: th.line }} />
    </div>
  );
  const zone = (entries: QueueEntry<ClubReservation>[], done: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    let prevDay: string | null = null;
    for (const e of entries) {
      const day = queueDayKey(e.r.startTime);
      if (day !== prevDay) { out.push(dateRow(e.r.startTime, done ? 's' : 'c')); prevDay = day; }
      out.push(row(e, done));
    }
    return out;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {toCollect.length > 0 && header("À encaisser d'abord")}
      {zone(toCollect, false)}
      {settled.length > 0 && header('Soldées')}
      {zone(settled, true)}
      {toCollect.length === 0 && settled.length === 0 && (
        <div style={{ padding: '32px 12px', textAlign: 'center', fontFamily: th.fontUI, fontSize: 14, color: th.textFaint, background: th.surface, borderRadius: 14, boxShadow: `inset 0 0 0 1px ${th.line}` }}>Aucune réservation</div>
      )}
    </div>
  );
}
