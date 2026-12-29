'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { CourtPills } from './CourtPills';
import { TimeField } from '@/components/ui/TimeField';
import { blocksSummary } from '@/lib/booking/courtBlocks';
import { resourcesHeading } from '@/lib/booking/resourceNoun';

export interface CourtBlocksValue {
  resourceIds: string[];
  fromHm: string;
  toHm: string;
}

export interface CourtBlocksFieldProps {
  /** Terrains offerts : les ACTIFS, du sport de l'épreuve. */
  /** `noun` : le mot du sport (« terrain », « simulateur »…) — absent = « terrain ». */
  resources: { id: string; name: string; noun?: string }[];
  /** Jours couverts par l'épreuve, "YYYY-MM-DD". Vide = elle n'a pas d'heure de fin. */
  days: string[];
  value: CourtBlocksValue;
  onChange: (v: CourtBlocksValue) => void;
  /** Lecture seule : épreuve passée ou annulée — on montre, on ne modifie plus. */
  disabled?: boolean;
  /**
   * Remplace le récap calculé depuis `days` (« X blocages · … ») par ce texte — pour le cas
   * d'une série RÉCURRENTE (lot 2), où il n'y a pas de liste de jours mais un jour de semaine +
   * une date de fin (cf. `recurringBlocksSummary`, lib/booking/courtBlocks.ts).
   */
  summaryOverride?: string;
  /**
   * Affiche les puces même si `days` est vide — le cas récurrent n'a pas de liste de jours à
   * calculer, `days` ne s'y applique donc pas. Sans effet si `summaryOverride` n'est pas fourni
   * aussi (on ne veut jamais afficher des puces sans un récap qui explique ce qu'elles font).
   */
  forceOpen?: boolean;
  /**
   * Ne pas écrire « Terrains » au-dessus des puces : la section hôte porte déjà ce titre, et
   * l'écrire deux fois à 20 px d'écart se lit comme un bloc qui a raté son rendu (même règle
   * que `LevelCurve`/`PlayerPeers`, qui vont dans un `Panel` et jamais dans une `Section`).
   * Le dialogue du ⋮ « Terrains », lui, n'a pas de titre de section : il garde le sien.
   */
  hideLabel?: boolean;
}

/**
 * La section « Terrains » d'une épreuve : quels courts, quelle plage, et ce que ça va faire.
 *
 * ⚠️ Écrite UNE fois, posée trois fois (modale tournoi, modale animation, dialogue du ⋮ d'une
 * épreuve déjà créée). Deux implémentations dériveraient.
 *
 * ⚠️ Des PUCES multi-sélection (`Pill`), pas `PillTabs` (mono-sélection) et pas une colonne de
 * cases à cocher : « 3 courts sur 5 » se lit d'un coup d'œil en pastilles. Ça ne contredit pas
 * « les cases à cocher restent natives » — on n'en teinte pas une de plus, on choisit la
 * primitive juste pour une sélection multiple courte.
 */
export function CourtBlocksField({
  resources, days, value, onChange, disabled, summaryOverride, forceOpen, hideLabel,
}: CourtBlocksFieldProps) {
  const { th } = useTheme();
  const nameOf = (id: string) => resources.find((r) => r.id === id)?.name ?? id;
  // Le mot des ressources proposées — jamais « terrains » en dur (un simulateur n'en est pas un).
  const heading = resourcesHeading(resources.map((r) => r.noun));
  const many = heading.toLowerCase();
  const selected = value.resourceIds;

  const label = { fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginBottom: 5, marginTop: 12 } as const;
  const note = { fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 6 } as const;

  const summary = summaryOverride ?? blocksSummary(days, selected.length, value.fromHm, value.toHm);

  if (days.length === 0 && !forceOpen) {
    return (
      <div>
        {!hideLabel && <div style={label}>{heading}</div>}
        <div style={{ ...note, marginTop: 0, color: th.text, fontSize: 13 }}>
          <strong>Indiquez une heure de fin</strong> pour bloquer des {many} — sans elle, on ne
          sait pas combien de jours réserver.
        </div>
      </div>
    );
  }

  return (
    <div>
      {!hideLabel && <div style={label}>{heading}</div>}

      {resources.length === 0 ? (
        <div style={{ ...note, marginTop: 0 }}>Rien d’actif pour ce sport.</div>
      ) : disabled ? (
        <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text }}>
          {selected.length ? selected.map(nameOf).join(' · ') : 'Aucun blocage.'}
        </div>
      ) : (
        <CourtPills
          resources={resources}
          selected={selected}
          onChange={(resourceIds) => onChange({ ...value, resourceIds })}
        />
      )}

      {!disabled && resources.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>De</span>
          <TimeField value={value.fromHm} onChange={(v) => onChange({ ...value, fromHm: v })}
            ariaLabel="Heure de début du blocage" size="sm" />
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>à</span>
          <TimeField value={value.toHm} onChange={(v) => onChange({ ...value, toHm: v })}
            ariaLabel="Heure de fin du blocage" size="sm" />
          <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
            chaque jour de l&apos;épreuve
          </span>
        </div>
      )}

      {/* Le récap dit ce qui va se passer AVANT le clic — c'est lui qui rend l'action prévisible. */}
      <div style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, marginTop: 10 }}>
        {summary}
      </div>
      {selected.length > 0 && (
        <div style={note}>Ces {many} ne seront plus réservables par les joueurs.</div>
      )}
    </div>
  );
}
