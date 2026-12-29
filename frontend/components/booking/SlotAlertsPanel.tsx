'use client';
import type { SlotAlert } from '@/lib/api';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { slotAlertRowLabel, MAX_ONE_OFF_SLOT_ALERTS, MAX_RECURRING_SLOT_ALERTS } from '@/lib/booking/slotAlerts';

interface Props {
  alerts: SlotAlert[];
  timezone: string;
  highlightId?: string | null;
  onDeleteAlert: (id: string) => void;
  onCreateAlert: () => void;
}

/**
 * Panneau des alertes de CRÉNEAU, ancré par un FiltersToggle dans la rangée de contrôles de
 * la grille Réserver. Simple adaptateur d'`AlertsPanel` (partagé avec /parties) : seuls les
 * quotas et le libellé de ligne lui sont propres — ils sont INDÉPENDANTS de ceux des parties.
 */
export function SlotAlertsPanel({ alerts, timezone, highlightId, onDeleteAlert, onCreateAlert }: Props) {
  const rows = alerts.map((al) => ({ id: al.id, recurring: al.recurring, ...slotAlertRowLabel(al, timezone) }));
  return (
    <AlertsPanel
      rows={rows}
      maxOneOff={MAX_ONE_OFF_SLOT_ALERTS}
      maxRecurring={MAX_RECURRING_SLOT_ALERTS}
      highlightId={highlightId}
      emptyLabel="Aucune alerte active. Créez-en une pour être prévenu dès qu’un créneau se libère."
      nudgeReason="Vous serez prévenu dès qu’un créneau se libère."
      onDeleteAlert={onDeleteAlert}
      onCreateAlert={onCreateAlert}
    />
  );
}
