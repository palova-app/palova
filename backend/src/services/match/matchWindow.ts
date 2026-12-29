/**
 * Fenêtre pendant laquelle un match joué reste « à saisir ».
 *
 * ⚠️ PARTAGÉE, et c'est tout son objet : `MatchService.listToRecord` filtre dessus, et le
 * décor de démonstration (`prospectDemo/historyPlan.ts`) doit poser ses parties passées
 * DEDANS. Une valeur recopiée des deux côtés se serait décorrélée au premier réglage, et le
 * symptôme est muet : la carte « Résultats à saisir » reste vide sans que rien à l'écran
 * l'explique.
 */
export const RECORD_WINDOW_DAYS = 7;
