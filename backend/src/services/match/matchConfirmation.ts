/**
 * Qui, en confirmant un résultat, le tranche.
 *
 * Règle du 2026-08-12 : la confirmation d'un joueur de l'équipe OPPOSÉE à celle de
 * l'auteur du score finalise immédiatement. Le partenaire de l'auteur n'est pas contradictoire
 * — sa confirmation est enregistrée (elle vaut son accord) mais ne tranche rien.
 *
 * ⚠️ `Match.createdByUserId` est GARANTI d'être l'un des 4 joueurs (`createFromReservation`
 * lève `NOT_A_PARTICIPANT` sinon) : « l'équipe de l'auteur » est toujours définie, il n'y a pas
 * de cas nul à traiter côté métier. Le service se protège quand même d'une ligne incohérente.
 *
 * ⚠️ Cette règle S'AJOUTE au recomptage « les 4 ont confirmé », elle ne le remplace pas : le
 * partenaire de l'auteur peut être le dernier à confirmer, et le match doit se finaliser aussi
 * dans ce cas.
 */
export function finalizesOnConfirm(authorTeam: 1 | 2, confirmerTeam: 1 | 2): boolean {
  return authorTeam !== confirmerTeam;
}
