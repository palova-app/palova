import { useEffect, useRef } from 'react';

/**
 * Chrono du formulaire de contact : millisecondes écoulées depuis son affichage, envoyées avec la
 * demande (`elapsedMs`). Le backend y lit un signe de robot (envoi direct sans formulaire, ou
 * rempli en moins de 3 s) — cf. backend/src/services/platform/contactSpam.ts.
 */
export function useFormTimer(): () => number {
  const shownAt = useRef<number | null>(null);
  useEffect(() => { shownAt.current = Date.now(); }, []);
  return () => (shownAt.current === null ? 0 : Date.now() - shownAt.current);
}
