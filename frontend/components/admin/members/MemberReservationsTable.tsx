'use client';
import { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { MemberHistory } from '@/lib/api';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { FacetChip, FacetGroup } from '@/components/ui/FacetChip';
import {
  filterMemberReservations, reservationFacetCounts, reservationFacetsPresent, emptyReservationFilter,
  reservationFilterActive,
  RESERVATION_TYPE_LABELS, RESERVATION_STATUS_LABELS, RESERVATION_PAYMENT_LABELS,
  type ReservationFilterState, type ReservationType, type ReservationStatusFacet, type ReservationPaymentFacet,
} from '@/lib/admin/memberStats';

/**
 * Historique complet des réservations du membre : barre de facettes (Type · Statut · Paiement,
 * langage « Où jouer ») + tableau condensé. Extrait tel quel de la page le 2026-09-13, quand
 * l'onglet Activité est passé aux graphes — la page faisait 930 lignes et le tableau en
 * occupait 90.
 *
 * ⚠️ L'état du filtre vit chez l'APPELANT : la porte du détail se referme et se rouvre, un
 * état interne remettrait les facettes à zéro à chaque aller-retour.
 */

const STATUS_FR: Record<string, string> = { CONFIRMED: 'Confirmée', CANCELLED: 'Annulée', PENDING: 'En attente' };
const TYPE_FR: Record<string, string> = { COURT: 'Réservation', COACHING: 'Cours', TOURNAMENT: 'Tournoi', EVENT: 'Event' };

// Teintes des trois groupes de filtres (mêmes notions, mêmes couleurs que sur /parties).
const RESV_TINT = { type: ACCENTS.blue, statut: ACCENTS.coral, paiement: ACCENTS.emerald };

const money = (v: string) => fmtEuros(toCents(v));
const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Toggle immuable d'une facette dans un des trois Sets (nouvelle référence → re-render propre). */
export function toggleResvFacet(
  state: ReservationFilterState,
  dim: 'types' | 'statuses' | 'payments',
  value: ReservationType | ReservationStatusFacet | ReservationPaymentFacet,
): ReservationFilterState {
  const next: ReservationFilterState = {
    types: new Set(state.types), statuses: new Set(state.statuses), payments: new Set(state.payments),
  };
  const set = next[dim] as Set<string>;
  if (set.has(value)) set.delete(value); else set.add(value);
  return next;
}

export function MemberReservationsTable({
  data, filter, onFilter,
}: {
  data: MemberHistory;
  filter: ReservationFilterState;
  onFilter: (next: ReservationFilterState) => void;
}) {
  const { th } = useTheme();
  const reservations = filterMemberReservations(data.reservations, filter);
  const facetCounts = reservationFacetCounts(data.reservations, filter);
  const facetsPresent = reservationFacetsPresent(data.reservations);
  const filterActive = reservationFilterActive(filter);

  // Cellule condensée : padding vertical réduit + police 12,5 → ~2× plus de lignes visibles.
  const td: CSSProperties = { padding: '4px 10px', fontFamily: th.fontUI, fontSize: 12.5, color: th.text, whiteSpace: 'nowrap' };
  const clear: CSSProperties = { border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, fontFamily: th.fontUI, fontWeight: 700, color: th.accentInk };

  return (
    <>
      <div style={{ borderRadius: 14, background: th.bgElev, boxShadow: `inset 0 0 0 1px ${th.line}`, marginBottom: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 24px', padding: '11px 13px' }}>
          {facetsPresent.types.length > 0 && (
            <FacetGroup label="Type" tint={RESV_TINT.type}>
              {facetsPresent.types.map((t: ReservationType) => (
                <FacetChip
                  key={t} label={RESERVATION_TYPE_LABELS[t]} tint={RESV_TINT.type}
                  count={facetCounts.types[t]} active={filter.types.has(t)}
                  onClick={() => onFilter(toggleResvFacet(filter, 'types', t))}
                />
              ))}
            </FacetGroup>
          )}
          {facetsPresent.statuses.length > 0 && (
            <FacetGroup label="Statut" tint={RESV_TINT.statut}>
              {facetsPresent.statuses.map((st: ReservationStatusFacet) => (
                <FacetChip
                  key={st} label={RESERVATION_STATUS_LABELS[st]} tint={RESV_TINT.statut}
                  count={facetCounts.statuses[st]} active={filter.statuses.has(st)}
                  onClick={() => onFilter(toggleResvFacet(filter, 'statuses', st))}
                />
              ))}
            </FacetGroup>
          )}
          {facetsPresent.payments.length > 0 && (
            <FacetGroup label="Paiement" tint={RESV_TINT.paiement}>
              {facetsPresent.payments.map((pf: ReservationPaymentFacet) => (
                <FacetChip
                  key={pf} label={RESERVATION_PAYMENT_LABELS[pf]} tint={RESV_TINT.paiement}
                  count={facetCounts.payments[pf]} active={filter.payments.has(pf)}
                  onClick={() => onFilter(toggleResvFacet(filter, 'payments', pf))}
                />
              ))}
            </FacetGroup>
          )}
        </div>
      </div>

      {reservations.length === 0 ? (
        <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>
          {filterActive ? 'Aucune réservation ne correspond aux filtres.' : 'Aucune réservation.'}
          {filterActive && (
            <> <button onClick={() => onFilter(emptyReservationFilter())} style={{ ...clear, fontSize: 13 }}>Effacer les filtres</button></>
          )}
        </p>
      ) : (
        <>
          <div style={{ overflowX: 'auto', maxHeight: 560, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${th.line}`, textAlign: 'left' }}>
                  {['Date', 'Ressource', 'Type', 'Statut', 'Montant'].map((h) => (
                    <th key={h} style={{ padding: '6px 10px', fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3, color: th.textMute, position: 'sticky', top: 0, background: th.surface }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reservations.map((r) => {
                  const cancelled = r.status === 'CANCELLED';
                  return (
                    <tr key={r.id} style={{ borderBottom: `1px solid ${th.line}`, opacity: cancelled ? 0.72 : 1 }}>
                      <td style={td}>{fmtDateTime(r.startTime)}</td>
                      <td style={td}>{r.resourceName}</td>
                      <td style={td}>{TYPE_FR[r.type] ?? r.type}</td>
                      <td style={td}>
                        <span style={{ color: cancelled ? ACCENTS.coral : th.textMute, fontWeight: cancelled ? 700 : 500 }}>
                          {STATUS_FR[r.status] ?? r.status}{r.lateCancel ? ' · tardive' : ''}
                        </span>
                      </td>
                      <td style={{ ...td, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(r.attributedAmount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginTop: 10 }}>
            {reservations.length} réservation{reservations.length > 1 ? 's' : ''} affichée{reservations.length > 1 ? 's' : ''}
            {filterActive && <> sur {data.reservations.length} · <button onClick={() => onFilter(emptyReservationFilter())} style={{ ...clear, fontSize: 12 }}>Effacer</button></>}
          </div>
        </>
      )}
    </>
  );
}
