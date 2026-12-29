'use client';
import { MouseEvent, useRef } from 'react';

/**
 * Fermeture par le voile d'une modale dont le voile est le PARENT du panneau
 * (`<div onClick={onClose}>` autour d'un panneau qui fait `stopPropagation`).
 *
 * ⚠️ Le piège que ça ferme : le navigateur dispatche le `click` sur l'ANCÊTRE COMMUN du
 * `mousedown` et du `mouseup`. Presser dans un champ du panneau puis relâcher hors de lui —
 * le geste de sélection le plus banal, « je glisse sur 120,00 pour le remplacer » — vise donc
 * le VOILE : le `stopPropagation` du panneau n'est jamais dans le chemin, et la modale se
 * referme sous les doigts. Symptôme vu par l'utilisateur : « elle disparaît si je ne reste
 * pas cliqué dessus ».
 *
 * La garde : ne fermer que si le geste a COMMENCÉ sur le voile lui-même. Le `mousedown`
 * remonte depuis le panneau (lui ne l'arrête pas), ce qui désarme la fermeture.
 *
 * Les chromes partagés (`DialogShell`, `ConfirmDialog`, `SheetShell`) n'en ont pas besoin :
 * leur voile est le FRÈRE du panneau, l'ancêtre commun n'y porte aucun gestionnaire.
 */
export function useOverlayClose(onClose: () => void) {
  // Armé par défaut, et RÉARMÉ après chaque clic : seul un `mousedown` venu du panneau
  // désarme. Un clic sans `mousedown` (clic programmatique, `fireEvent.click` d'un test)
  // ferme donc comme avant — un vrai clic, lui, est toujours précédé de son `mousedown`.
  const armed = useRef(true);
  return {
    onMouseDown: (e: MouseEvent) => { armed.current = e.target === e.currentTarget; },
    onClick: (e: MouseEvent) => {
      const ok = armed.current && e.target === e.currentTarget;
      armed.current = true;
      if (ok) onClose();
    },
  };
}
