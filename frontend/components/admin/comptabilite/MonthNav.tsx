'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { monthLabel, shiftMonth } from '@/lib/caisse/accounting';

/**
 * Choisir le mois : deux flèches et un libellé, comme le sélecteur de jour de « Ventes &
 * journée ». Remplace les deux `<select>` natifs qui traînaient ici — c'étaient les derniers
 * contrôles natifs du back-office (invariant du 2026-08-04), et deux menus déroulants pour
 * un geste qui est presque toujours « le mois d'avant » demandaient deux clics de trop.
 *
 * ⚠️ On ne navigue jamais dans le FUTUR : un mois qui n'a pas commencé n'a rien à montrer, et
 * une page vide se lit comme une panne. La flèche est alors éteinte, pas masquée — sa
 * disparition ferait sauter la mise en page à chaque bout de course.
 */
export function MonthNav({
  year, month, maxYear, maxMonth, onChange,
}: {
  year: number;
  month: number;
  /** Le mois le plus récent atteignable (le mois courant). */
  maxYear: number;
  maxMonth: number;
  onChange: (next: { year: number; month: number }) => void;
}) {
  const { th } = useTheme();
  const atMax = year === maxYear && month === maxMonth;

  const arrow = (dir: -1 | 1, disabled: boolean) => {
    const next = shiftMonth(year, month, dir);
    return (
      <button
        type="button"
        aria-label={dir === -1 ? 'Mois précédent' : 'Mois suivant'}
        disabled={disabled}
        onClick={() => onChange(next)}
        style={{
          border: `1px solid ${th.line}`, background: th.surface,
          color: disabled ? th.textFaint : th.text,
          borderRadius: 9, width: 34, height: 34, flexShrink: 0,
          cursor: disabled ? 'default' : 'pointer',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Icon name={dir === -1 ? 'chevL' : 'chevR'} size={16} />
      </button>
    );
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      {arrow(-1, false)}
      <span
        style={{
          fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text,
          // Largeur fixe : sans elle, « mai 2026 » et « septembre 2026 » font danser les
          // flèches sous le doigt qui les répète.
          minWidth: 132, textAlign: 'center',
        }}
      >
        {monthLabel(year, month)}
      </span>
      {arrow(1, atMax)}
    </div>
  );
}
