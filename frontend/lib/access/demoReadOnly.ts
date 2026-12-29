/**
 * Visite de l'espace gérant de la démo : le serveur refuse toute écriture (403 `DEMO_READ_ONLY`,
 * cf. `backend/src/middleware/demoView.ts`). Le client HTTP l'annonce ici, le bandeau de démo
 * l'affiche : un seul message, quel que soit l'écran.
 */
export const DEMO_READ_ONLY_CODE = 'DEMO_READ_ONLY';
export const DEMO_READ_ONLY_EVENT = 'palova:demo-read-only';

export function announceDemoReadOnly(): void {
  if (typeof window === 'undefined') return;
  // Une écriture partie toute seule (marquer comme lu, présence) ne doit pas faire surgir de
  // message : on ne parle qu'à quelqu'un qui vient de cliquer. API absente → on parle.
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (activation && !activation.isActive) return;
  window.dispatchEvent(new Event(DEMO_READ_ONLY_EVENT));
}
