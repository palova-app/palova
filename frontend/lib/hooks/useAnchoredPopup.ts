'use client';
import { RefObject, useEffect, useState } from 'react';

export interface AnchoredPosition {
  left: number;
  placement: 'below' | 'above';
  /** Défini quand placement === 'below'. */
  top?: number;
  /** Défini quand placement === 'above' (distance depuis le bas du viewport) — évite
   *  d'avoir besoin de connaître la hauteur réelle du panneau pour le positionner. */
  bottom?: number;
}

/**
 * Position un popup en `position:fixed`, ancré sur son déclencheur et destiné à un rendu en
 * portail — donc hors du conteneur défilant de DialogShell (`overflow-y:auto` dans un panneau
 * `overflow:hidden`), qui tronque sinon tout popup `position:absolute` dépassant le bas visible
 * du corps de dialogue.
 *
 * Ferme (plutôt que recalcule) au scroll/resize : un popup qui suit le défilement d'un corps de
 * dialogue accroche à contretemps. `scroll` est écouté en phase de capture sur `window` car
 * l'événement ne bulle pas — c'est le seul moyen d'observer le scroll d'un descendant (le corps
 * du dialogue) depuis l'extérieur. `panelRef`, quand fourni, exclut les scrolls dont la cible est
 * À L'INTÉRIEUR du popup lui-même (ex. la liste de créneaux de TimeField, qui défile en interne)
 * — sans ce garde-fou, faire défiler le POPUP le referme aussitôt, y compris via le
 * `scrollIntoView` qui l'ancre sur la valeur courante à l'ouverture.
 *
 * ⚠️ `pos` n'est disponible qu'au commit SUIVANT celui où `open` passe à vrai (l'effet qui le
 * calcule tourne après le premier rendu). Un effet consommateur qui doit agir sur le CONTENU du
 * popup (ex. scrollIntoView sur l'élément sélectionné) doit donc dépendre de `[open, pos]`,
 * jamais de `[open]` seul — sinon il tourne un rendu trop tôt, contre un ref pas encore attaché.
 *
 * ⚠️ jsdom : `getBoundingClientRect` renvoie des zéros. Le calcul reste déterministe (repli sur
 * 'below' car l'espace au-dessus est nul) — les tests restent valides.
 */
export function useAnchoredPopup(
  triggerRef: RefObject<HTMLElement | null>,
  open: boolean,
  onRequestClose: () => void,
  panelHeightEstimate = 320,
  panelRef?: RefObject<HTMLElement | null>,
  panelWidth = 0,
): AnchoredPosition | null {
  const [pos, setPos] = useState<AnchoredPosition | null>(null);

  useEffect(() => {
    if (!open) { setPos(null); return; }
    const el = triggerRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const below = spaceBelow >= panelHeightEstimate || spaceBelow >= spaceAbove;

    // Près du bord droit, le panneau se décale vers la gauche au lieu de sortir de l'écran.
    // ⚠️ `scrollbar-gutter: stable both-edges` (globals.css) décale l'origine des éléments
    // `fixed` : `left: 0` tombe au bord du body, pas au bord de l'écran.
    const origin = document.body.getBoundingClientRect().left;
    const maxLeft = document.documentElement.clientWidth - origin - panelWidth - 8;
    const left = (panelWidth > 0 ? Math.max(origin + 8, Math.min(rect.left, maxLeft)) : rect.left) - origin;

    setPos(below
      ? { left, top: rect.bottom + 8, placement: 'below' }
      : { left, bottom: window.innerHeight - rect.top + 8, placement: 'above' });

    const close = (e: Event) => {
      const target = e.target;
      if (panelRef?.current && target instanceof Node && panelRef.current.contains(target)) return;
      onRequestClose();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return pos;
}
