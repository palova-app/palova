/** ⚠️ Tout code levé par `PlayerRankService` doit être ici (sinon 500). */
export const PLAYER_RANK_ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR:         400,
  RANK_MONTH_UNAVAILABLE:   400,
  USER_NOT_FOUND:           404,
  RANK_JUMP_UNCONFIRMED:    409,
  RANK_SHARING_NOT_ALLOWED: 409,
};
