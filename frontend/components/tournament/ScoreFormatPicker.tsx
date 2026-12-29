'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Pill } from '@/components/ui/atoms';
import { SwitchRow } from '@/components/ui/SwitchRow';
import {
  SCORE_FORMATS, FAMILY_ORDER, FAMILY_LABEL, DEFAULT_SCORE_FORMAT,
  formatFor, restLabel, type ScoreFormatKey,
} from '@/lib/tournament/scoreFormat';

/**
 * Le choix du format de score, en 2D : six pastilles de FAMILLE et un interrupteur « point
 * décisif ». Écrit UNE fois, monté par le composeur de tableau (`DrawBoard`) et par la modale
 * de création/modification d'un tournoi (`/admin/tournaments`).
 *
 * ⚠️ Il en existait DEUX pour la même valeur : ce sélecteur-ci, et un `<select>` à `<optgroup>`
 * dans la modale de création — dix codes à plat dans une liste déroulante, où « B1 » et « B2 »
 * ne se lisaient pas comme le même format à un détail près.
 *
 * ⚠️ Les codes sont PLATS, jamais deux axes orthogonaux : `E` et `F` n'ont pas de variante
 * « point décisif », et un modèle `famille × noAd` fabriquerait des `E1`/`F1` inexistants. Le
 * pont famille↔code est `formatFor()`, et lui seul — d'où l'interrupteur figé sur E et F.
 */
export function ScoreFormatPicker({ value, onChange, disabled }: {
  value: ScoreFormatKey | null | undefined;
  onChange: (k: ScoreFormatKey) => void;
  /** Tableau lancé : le format est figé, on le montre sans le laisser changer. */
  disabled?: boolean;
}) {
  const { th } = useTheme();
  // Replie sur le défaut si la valeur reçue est inconnue — un format retiré du registre ne doit
  // pas vider l'écran.
  const fmt = SCORE_FORMATS[value ?? DEFAULT_SCORE_FORMAT] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
  const noAdLocked = fmt.family === 'E' || fmt.family === 'F';

  return (
    <div>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
        {FAMILY_ORDER.map((f) => (
          <Pill key={f} label={`${f} · ${FAMILY_LABEL[f]}`} active={fmt.family === f} size="sm"
            onClick={() => { if (!disabled) onChange(formatFor(f, fmt.noAd)); }} />
        ))}
      </div>

      <div style={{ marginTop: 10 }}>
        <SwitchRow
          checked={fmt.noAd}
          disabled={disabled || noAdLocked}
          onChange={(v) => onChange(formatFor(fmt.family, v))}
          title="Point décisif (no-ad)"
          description={noAdLocked
            ? 'Imposé par le format choisi.'
            : 'À 40 A, un seul point départage le jeu.'}
        />
      </div>

      <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '8px 0 0' }}>
        {fmt.label} · repos réglementaire : {restLabel(fmt.restMinutes)}
      </p>
    </div>
  );
}
