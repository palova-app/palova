/**
 * Emprunt d'identité (super-admin) vu par la page : ce que le bandeau affiche.
 *
 * Depuis le 2026-09-30 (spec session HttpOnly), la page ne lit plus le jeton : c'est
 * `GET /api/auth/session` qui dit si la session en cours est un emprunt, et le jeton
 * super-admin réel attend côté serveur dans le cookie HttpOnly `pv_restore` — plus dans le
 * sessionStorage de la page, où n'importe quel script aurait pu le lire.
 */
export interface ImpersonationClaim {
  sessionId: string;
  exp: number;
  targetName?: string;
  clubSlug?: string;
}
