'use client';
import { OffPeakEditor } from './OffPeakEditor';
import { SettingsTabProps, useSettingsStyles } from './shared';

export function SettingsPricing({ club, set }: SettingsTabProps) {
  const { card, h2, hint } = useSettingsStyles();

  return (
    <div style={card}>
      <h2 style={h2}>Heures pleines / creuses</h2>
      <p style={hint}>Ajoutez des plages d&apos;<strong>heures creuses</strong> (tarif réduit) jour par jour. Le reste de la journée est en heures pleines. Le tarif creux se règle par ressource dans <strong>Ressources</strong>.</p>
      <OffPeakEditor value={club.offPeakHours} onChange={(v) => set('offPeakHours', v)} />
    </div>
  );
}
