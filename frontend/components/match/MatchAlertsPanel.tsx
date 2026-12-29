'use client';
import type { MatchAlert } from '@/lib/api';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { alertRowLabel } from '@/lib/match/matchAlerts';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';

export const MAX_ONE_OFF_ALERTS = 3;
export const MAX_RECURRING_ALERTS = 2;

interface Props {
  alerts: MatchAlert[];
  timezone: string;
  highlightId?: string | null;
  onDeleteAlert: (id: string) => void;
  onCreateAlert: () => void;
}

/**
 * Panneau d'alertes de /parties — sorti du pied de MatchesFilterBar (une pastille par alerte n'y
 * tenait jamais à deux par rangée sur mobile). Ancré par son propre FiltersToggle
 * (« Alertes · N ») dans OpenMatches.tsx. Simple adaptateur d'`AlertsPanel`, partagé avec la
 * grille Réserver. docs/superpowers/specs/2026-08-03-alertes-recurrentes-design.md
 */
export function MatchAlertsPanel({ alerts, timezone, highlightId, onDeleteAlert, onCreateAlert }: Props) {
  const levels = useLevelSystemEnabled();
  const rows = alerts.map((al) => ({ id: al.id, recurring: al.recurring, ...alertRowLabel(al, timezone, levels) }));
  return (
    <AlertsPanel
      rows={rows}
      maxOneOff={MAX_ONE_OFF_ALERTS}
      maxRecurring={MAX_RECURRING_ALERTS}
      highlightId={highlightId}
      emptyLabel="Aucune alerte active."
      nudgeReason="Vous serez prévenu dès qu’une partie correspond."
      onDeleteAlert={onDeleteAlert}
      onCreateAlert={onCreateAlert}
    />
  );
}
