'use client';
import { useEffect, useRef } from 'react';

/**
 * Rafraîchissement périodique (fiche tournoi en RUNNING, écran TV) : setInterval + pause
 * quand l'onglet est masqué, tick immédiat au retour de visibilité. Premier précédent de
 * polling du repo — le temps réel produit passe sinon par SSE ; ici l'audience est publique
 * et anonyme (pas de canal par tournoi), 15 s suffisent largement pour des scores de padel.
 */
export function usePolling(cb: () => void, ms: number, enabled: boolean): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (document.visibilityState === 'visible') ref.current();
    };
    const handle = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(handle);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms, enabled]);
}
