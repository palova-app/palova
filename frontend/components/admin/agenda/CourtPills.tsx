'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Pill } from '@/components/ui/atoms';
import { ACCENTS } from '@/lib/theme/theme';

export interface CourtPillOption {
  id: string;
  name: string;
  /** Occupé à l'heure visée — l'information que le `<select>` du planning ne donnait pas. */
  busy?: boolean;
}

/**
 * La rangée de puces « quels terrains ». Écrite UNE fois, partagée par la section « Terrains »
 * d'une épreuve (`CourtBlocksField`) et par la modale de création du planning.
 *
 * ⚠️ La sélection suit l'ORDRE DES TERRAINS, jamais l'ordre des clics : sinon le récap et la
 * liste des conflits se réordonnent sous les yeux à chaque coche.
 *
 * ⚠️ Des PUCES multi-sélection, pas `PillTabs` (mono-sélection) et pas une colonne de cases à
 * cocher : « 3 courts sur 5 » se lit d'un coup d'œil. Ça ne contredit pas « les cases à cocher
 * restent natives » — on n'en teinte pas une de plus, on choisit la primitive juste pour une
 * sélection multiple courte.
 *
 * ⚠️ Un terrain occupé reste TAPABLE : c'est au serveur de refuser, et le compte rendu nomme
 * qui occupe. Une puce grisée n'apprendrait pas pourquoi.
 */
export function CourtPills({ resources, selected, onChange, disabled }: {
  resources: CourtPillOption[];
  selected: string[];
  /** Reçoit la nouvelle sélection, déjà remise dans l'ordre des terrains. */
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const { th } = useTheme();

  const toggle = (id: string) => {
    const next = selected.includes(id)
      ? selected.filter((x) => x !== id)
      : resources.filter((r) => r.id === id || selected.includes(r.id)).map((r) => r.id);
    onChange(next);
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {resources.map((r) => (
        <Pill
          key={r.id}
          size="sm"
          active={selected.includes(r.id)}
          onClick={() => { if (!disabled) toggle(r.id); }}
          // Le terrain occupé porte la teinte du refus quand il est coché : c'est ce que le
          // compte rendu dira, autant l'annoncer avant le clic.
          activeBg={r.busy ? ACCENTS.coral : undefined}
          label={r.busy
            ? <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 5 }}>
                {r.name}
                <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.85 }}>occupé</span>
              </span>
            : r.name}
          aria-label={r.busy ? `${r.name} — occupé` : r.name}
        />
      ))}
      {resources.length === 0 && (
        <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
          Aucune ressource disponible.
        </span>
      )}
    </div>
  );
}

/** Les terrains LIBRES à l'heure visée — ce que coche « Tous les libres ». */
export function freeCourtIds(resources: CourtPillOption[]): string[] {
  return resources.filter((r) => !r.busy).map((r) => r.id);
}
