'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { FacetChip, FILTER_TINTS } from '@/components/ui/FacetChip';
import { DateRangeChip } from '@/components/calendar/DateRangeChip';
import { HourRangeFacetChip } from '@/components/match/HourRangeFacetChip';
import type { AlertHourBounds } from '@/lib/match/matchAlerts';
import type { OffPeakHours } from '@/lib/api';
import {
  DAY_PRESETS, TIME_OF_DAY_OPTIONS, OFF_PEAK_OPTIONS, clubHasOffPeakHours,
  type DayPreset, type TimeOfDay, type WhenFilterState,
} from '@/lib/match/partiesWhen';

/**
 * Contenu du panneau « Quand » : les deux sous-axes, sur deux rangées.
 *
 * ⚠️ Creuses/Pleines sont sur le MÊME axe que Matin/Après-midi/Soir (choix unique), et ne sont
 * offertes que si le club a réglé des heures creuses. Les croiser avec les tranches
 * multiplierait les états sans rien apporter : chez un club dont les heures creuses SONT le
 * matin, « Matin + Creuses » est redondant ; chez un autre, la combinaison est vide.
 *
 * ⚠️ `DateRangeChip` garde son propre popover : c'est un contrôle partagé par trois autres
 * surfaces, lui écrire une variante en place pour cette seule page créerait le doublon qu'on
 * cherche à éviter.
 */
export function QuandPanel({
  when, bounds, offPeakHours,
  onDayPresetChange, onDayRangeChange, onTimeOfDayChange, onHourRangeChange,
}: {
  when: WhenFilterState;
  bounds: AlertHourBounds;
  offPeakHours: OffPeakHours | null;
  onDayPresetChange: (p: DayPreset | null) => void;
  onDayRangeChange: (from: string | null, to: string | null) => void;
  onTimeOfDayChange: (t: TimeOfDay) => void;
  onHourRangeChange: (from: string | null, to: string | null) => void;
}) {
  const { th } = useTheme();
  const dayClean = when.dayFrom == null && when.dayTo == null;
  const hourClean = when.hourFrom == null && when.hourTo == null;
  const hourOptions = clubHasOffPeakHours(offPeakHours)
    ? [...TIME_OF_DAY_OPTIONS, ...OFF_PEAK_OPTIONS]
    : TIME_OF_DAY_OPTIONS;

  const caption = {
    display: 'block', fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, letterSpacing: 0.6,
    textTransform: 'uppercase' as const, color: th.textFaint, marginBottom: 7,
  };
  const row = { display: 'flex', flexWrap: 'wrap' as const, gap: 6, alignItems: 'center' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <span style={caption}>Jour</span>
        <div style={row}>
          <FacetChip label="Toutes" tint={FILTER_TINTS.quand}
            active={when.dayPreset === null && dayClean}
            onClick={() => onDayPresetChange(null)} />
          {DAY_PRESETS.map((p) => (
            <FacetChip key={p.key} label={p.label} tint={FILTER_TINTS.quand}
              active={when.dayPreset === p.key && dayClean}
              onClick={() => onDayPresetChange(p.key)} />
          ))}
          <DateRangeChip from={when.dayFrom} to={when.dayTo} onChange={onDayRangeChange} tint={FILTER_TINTS.quand} />
        </div>
      </div>
      <div>
        <span style={caption}>Heure de début</span>
        <div style={row}>
          {hourOptions.map((o) => (
            <FacetChip key={o.key} label={o.label} tint={FILTER_TINTS.quand}
              active={when.timeOfDay === o.key && hourClean}
              onClick={() => onTimeOfDayChange(o.key)} />
          ))}
          <HourRangeFacetChip bounds={bounds} from={when.hourFrom} to={when.hourTo}
            onChange={onHourRangeChange} tint={FILTER_TINTS.quand} />
        </div>
      </div>
    </div>
  );
}
