'use client';
import { WeekHoursEditor } from './WeekHoursEditor';
import { useSettingsStyles, type SettingsTabProps } from './shared';
import { ACCENTS } from '@/lib/theme/theme';
import { weeklyFromLegacy } from '@/lib/booking/openingHours';

/**
 * Onglet « Horaires » : les sept jours du club. Chaque terrain les suit, sauf s'il porte les
 * siens (page Ressources) — un extérieur sans éclairage, par exemple.
 *
 * ⚠️ Une semaine VIDE n'est pas un club fermé : le serveur replie alors sur les heures entières
 * historiques de chaque terrain (cf. `resolveWeeklyHours`). C'est l'état d'une base migrée mais
 * pas encore remplie, ET celui de tout club neuf — sans l'encart ci-dessous, l'écran afficherait
 * sept jours « fermé » pendant que la grille de réservation vend des créneaux.
 */
export function SettingsHours({ club, set }: SettingsTabProps) {
  const { th, card, h2, hint } = useSettingsStyles();
  const empty = !club.weeklyHours || Object.keys(club.weeklyHours).length === 0;

  return (
    <div style={card}>
      <h2 style={h2}>Horaires d’ouverture</h2>
      <p style={hint}>
        Ils décident des créneaux proposés à la réservation, jour par jour. Ils s’appliquent à
        toutes vos ressources (terrains, simulateurs…) — chacune peut avoir les siens depuis la page Ressources. Un jour
        fermé n’apparaît pas dans la grille.
      </p>

      {empty && (
        <div style={{
          background: `${ACCENTS.apricot}1f`, boxShadow: `inset 0 0 0 1px ${ACCENTS.apricot}55`,
          borderRadius: 10, padding: '11px 13px', marginBottom: 16,
          fontFamily: th.fontUI, fontSize: 13.5, color: th.text, lineHeight: 1.45,
        }}>
          Aucun horaire de semaine n’est réglé pour le club — la grille ci-dessous ne montre
          donc pas ce que voient vos joueurs. Les ressources qui n’ont pas les leurs restent
          réservables sur leurs anciennes heures d’ouverture.
          <div>
            <button
              type="button"
              onClick={() => set('weeklyHours', weeklyFromLegacy(8, 22))}
              style={{
                marginTop: 9, padding: '6px 13px', borderRadius: 999, border: 'none',
                background: th.accent, color: th.onAccent, cursor: 'pointer',
                fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
              }}
            >
              Ouvrir tous les jours 8h–22h
            </button>
          </div>
        </div>
      )}

      <WeekHoursEditor value={club.weeklyHours} onChange={(v) => set('weeklyHours', v)} />
    </div>
  );
}
