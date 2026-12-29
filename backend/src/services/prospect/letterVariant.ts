/**
 * Laquelle des deux lettres part chez ce club — module PUR, aucun I/O (modèle `realVisit.ts`).
 *
 * Test lancé le 2026-09-19 : `LONG` est la lettre HTML mise en page (celle des 503 premiers
 * envois), `SHORT` la même promesse en texte nu (`prospectShortEmail.ts`). On veut savoir
 * laquelle fait venir des gens, la seule mesure disponible étant les visites réelles
 * (`looksLikeRealVisit`) et les réponses.
 */
/**
 * `OPENING` (2026-12-06) : la lettre « ouverture prochaine » d'un club qui n'a pas encore ouvert,
 * avec le bouton « Ouvrir votre espace gérant ». Posée À LA MAIN depuis l'écran de prospection,
 * jamais tirée au hasard.
 */
export type LetterVariant = 'LONG' | 'SHORT' | 'OPENING';

export const LETTER_VARIANTS: readonly LetterVariant[] = ['LONG', 'SHORT'];

const isVariant = (v: string | null | undefined): v is LetterVariant =>
  v === 'LONG' || v === 'SHORT' || v === 'OPENING';

/**
 * ⚠️ TEST ARRÊTÉ (décision d'Emil, 2026-12-04) : tout nouveau prospect reçoit la lettre HTML
 * (`LONG`). On garde le type et la lecture de `SHORT` (`letterVariantFor`) pour les prospects
 * déjà tirés, dont l'historique et les mesures doivent rester justes. Pour relancer un test,
 * rétablir le tirage : `random() < 0.5 ? 'LONG' : 'SHORT'`.
 */
export function drawLetterVariant(): LetterVariant {
  return 'LONG';
}

/**
 * Point de passage UNIQUE de « quelle lettre ce club reçoit », lu par l'envoi ET par l'aperçu.
 *
 * ⚠️ **CETTE FONCTION NE TIRE JAMAIS.** Le tirage a lieu une seule fois, à l'import
 * (`prospect.service`) ou dans la migration pour les lignes déjà en base, et il est STOCKÉ.
 * Tirer ici ferait tirer l'aperçu de son côté : il montrerait une lettre que l'envoi ne
 * choisira pas — exactement ce que le point de passage unique de `composeFor` existe pour
 * empêcher, et ce qu'un test de garde de `campaign.service` vérifie déjà.
 * ⚠️ Rien de posé ⇒ `LONG`, la lettre éprouvée : ce sont les 503 clubs écrits avant le
 * 2026-09-19, qui l'ont tous reçue. Un repli au hasard leur enverrait, en relance, une lettre
 * qu'ils n'ont jamais lue en premier, et fausserait les deux colonnes du test.
 * ⚠️ Une valeur illisible (import manuel, ancienne valeur) vaut « rien de posé », jamais une
 * erreur : le démarchage ne doit pas s'arrêter sur un champ d'appoint.
 */
export function letterVariantFor(stored: string | null | undefined): LetterVariant {
  return isVariant(stored) ? stored : 'LONG';
}
