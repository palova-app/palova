'use client';
import { useCallback, useEffect, useRef } from 'react';

/** Durée d'un appui long, convention des messageries mobiles. */
export const LONG_PRESS_MS = 450;

/**
 * Appui long (tactile) : le geste qui ouvre les actions d'un message sans qu'aucun lien ne
 * traîne sous la bulle.
 *
 * ⚠️ Il ne REMPLACE pas un bouton : le déclencheur ⋮ reste rendu, seul chemin au clavier, au
 * lecteur d'écran et aux tests. L'appui long n'est qu'un raccourci pour le pouce.
 *
 * ⚠️ Tout mouvement annule — sans ça, faire défiler le fil en posant le doigt sur une bulle
 * ouvrirait un menu à chaque défilement.
 */
export function useLongPress(onLongPress: () => void, ms = LONG_PRESS_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  }, []);

  useEffect(() => clear, [clear]);

  const onTouchStart = useCallback(() => {
    clear();
    timer.current = setTimeout(() => { timer.current = null; onLongPress(); }, ms);
  }, [clear, onLongPress, ms]);

  return { onTouchStart, onTouchEnd: clear, onTouchMove: clear, onTouchCancel: clear };
}
