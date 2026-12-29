// Vérifications génériques partagées par les formulaires admin (tournois, events) : chaque
// page les appelle avec ses propres clés de champ et labels pour construire son propre
// Record<champ, message>, affiché sous le champ en cause AVANT l'appel serveur.
// ⚠️ Miroir des règles déjà posées côté serveur (validateTournamentInput/validateEventInput,
// backend/src/services/{tournament,event}.service.ts) : rien de nouveau, juste dit plus tôt.

/** Texte obligatoire (nom du tournoi/event). `undefined` si non vide une fois trimé. */
export function requiredText(value: string): string | undefined {
  return value.trim() ? undefined : 'Indiquez un nom.';
}

/**
 * Datetime-local obligatoire. `DateTimeField` ne produit jamais de valeur partielle (date sans
 * heure ou l'inverse) — une chaîne vide est donc la SEULE forme d'« absent » à vérifier ici.
 */
export function requiredDateTime(value: string, message: string): string | undefined {
  return value ? undefined : message;
}

/**
 * Nombre optionnel (`null` = non renseigné, toujours valide) borné à `min`. Ne vérifie PAS
 * que la valeur est un entier : le serveur tronque un décimal (`Math.trunc`) au lieu de le
 * refuser, imposer un entier ici serait une règle plus stricte que celle qui existe.
 */
export function optionalMinNumber(value: number | null, min: number, message: string): string | undefined {
  if (value == null) return undefined;
  return value >= min ? undefined : message;
}
