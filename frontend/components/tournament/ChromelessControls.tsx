'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';

/**
 * **Les contrôles des écrans SANS CHROME : jour/nuit, et sortir.**
 *
 * Cinq routes sont servies sans barre de navigation (`isChromelessRoute`, `lib/tournament/markTable.ts`) —
 * la gestion des binômes et la console de tableau, chacune par ses deux portes, plus l'écran de
 * salle. Quatre d'entre elles portaient **chacune sa copie** d'un ✕ flottant écrit en dur en
 * blanc translucide, avec une encre sombre fixe.
 *
 * Deux défauts d'un coup :
 * - en mode nuit, ce disque blanc était la seule tache claire d'une page sombre ;
 * - **aucune de ces routes n'offrait de bascule jour/nuit**, puisque c'est la barre de
 *   navigation qui la porte partout ailleurs. Un juge-arbitre qui ouvrait sa console restait
 *   donc prisonnier du réglage posé sur une autre page — c'est pour ça que le mode nuit n'y
 *   avait jamais été vu.
 *
 * ⚠️ **Le ✕ est redessiné au gabarit de `ThemeToggle`, pas l'inverse** : celui-ci est monté par
 * seize appelants, lui donner une variante ronde et flottante aurait touché tout le produit.
 *
 * ⚠️ **L'écran de salle ne monte PAS ce composant** : il n'a pas de sortie (c'est une télé
 * publique) et son bandeau porte déjà un bouton permanent au même endroit. Sa bascule vit donc
 * à côté du plein écran, dans `DrawTv`.
 */

/**
 * La place à réserver à droite d'un en-tête qui passe SOUS ces contrôles.
 *
 * ⚠️ **Elle vit ici, avec eux.** Chaque page réservait sa marge à la main (46 px pour un seul
 * bouton) : ajouter la bascule sans toucher ces valeurs aurait fait passer le nom du tournoi
 * sous le second bouton. En la partageant, les deux ne peuvent plus diverger.
 */
export const CONTROLS_GUTTER = 92;

export function ChromelessControls({ onClose, closeLabel = 'Fermer' }: {
  /** Absent = pas de sortie (une surface qu'on ne quitte pas depuis elle-même). */
  onClose?: () => void;
  closeLabel?: string;
}) {
  const { th, mode, toggle } = useTheme();
  const carre = {
    width: 38, height: 38, borderRadius: 12, border: 'none', cursor: 'pointer', flexShrink: 0,
    background: th.surface2, boxShadow: th.shadowSoft,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    WebkitTapHighlightColor: 'transparent',
  } as const;

  return (
    <div style={{ position: 'fixed', top: 14, right: 14, zIndex: 60, display: 'flex', gap: 8 }}>
      <button type="button" onClick={toggle} aria-label="Changer de thème" style={carre}>
        <Icon name={mode === 'floodlit' ? 'sun' : 'moon'} size={19} color={th.text} />
      </button>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={closeLabel} style={carre}>
          <Icon name="x" size={19} color={th.text} />
        </button>
      )}
    </div>
  );
}
