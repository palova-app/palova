'use client';

import { useTheme } from '@/lib/theme/ThemeProvider';
import { splitLocal, joinLocal } from '@/lib/datetimeLocal';
import { DateField } from './DateField';
import { TimeField } from './TimeField';

const pad = (n: number) => String(n).padStart(2, '0');

/** Date du jour au format YYYY-MM-DD (heure locale du navigateur). */
function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface DateTimeFieldProps {
  /** Valeur datetime-local "YYYY-MM-DDTHH:MM" (chaîne vide = non renseignée). */
  value: string;
  onChange: (value: string) => void;
  /**
   * Nom de l'objet daté, ex. "début" / "fin" / "la limite d'inscription" — décline en
   * "Date de {ariaLabel}" / "Heure de {ariaLabel}" pour que les deux déclencheurs nomment
   * chacun leur objet (invariant admin du 2026-08-03 : jamais deux déclencheurs homonymes).
   */
  ariaLabel: string;
  /** Heure adoptée quand on choisit une date sans heure encore posée. */
  defaultTime?: string;
  /** Affiche un « Effacer » et autorise le retour à vide (champ optionnel). */
  clearable?: boolean;
}

// Édite un instant en deux temps : la DATE via DateField (calendrier maison) et l'HEURE via
// TimeField (champ tapable) — deux pastilles sœurs, jamais l'une imbriquée dans l'autre.
// Recompose la valeur datetime-local attendue par les formulaires admin (events/tournois) :
// localInputToISO en aval reste inchangé.
export function DateTimeField({
  value, onChange, ariaLabel, defaultTime = '18:00', clearable,
}: DateTimeFieldProps) {
  const { th } = useTheme();
  const { date, time } = splitLocal(value);

  const onDate = (d: string) => {
    if (!d) { onChange(clearable ? '' : joinLocal('', time)); return; }
    onChange(joinLocal(d, time || defaultTime));
  };
  const onTime = (t: string) => onChange(joinLocal(date || todayLocal(), t));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <DateField value={date} onChange={onDate} ariaLabel={`Date de ${ariaLabel}`} />
      <TimeField value={time} onChange={onTime} ariaLabel={`Heure de ${ariaLabel}`} defaultTime={defaultTime} />
      {clearable && value && (
        <button type="button" onClick={() => onChange('')}
          style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, whiteSpace: 'nowrap' }}>
          Effacer
        </button>
      )}
    </div>
  );
}
