// Table code d'erreur → statut HTTP du routeur `routes/fftRanking.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
/** ⚠️ Tout code levé par le service ET atteignable ici doit être dans cette table (sinon 500). */
export const FFT_RANKING_ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR:         400,
  USER_NOT_FOUND:           404,
  MEMBER_NOT_FOUND:         404,
  FFT_SEX_REQUIRED:         409,
  FFT_CANDIDATE_NOT_FOUND:  404,
  FFT_CANDIDATE_AMBIGUOUS:  409,
  FFT_LINK_OWNED_BY_PLAYER: 409,
};
