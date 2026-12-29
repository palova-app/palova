/**
 * « Cette lettre est-elle tombée dans une boîte que personne ne possède ? »
 *
 * ⚠️ **Ça ne bloque RIEN.** Écrire à `contact@club.fr` pour parler du métier du destinataire est
 * de la prospection B2B parfaitement autorisée — c'est un DIAGNOSTIC, pas une garde. À ne pas
 * confondre avec `backend/src/services/prospect/emailShape.ts`, la seule garde à l'import, et
 * qui n'écarte plus qu'une adresse ILLISIBLE depuis le 2026-09-05 (la liste de domaines
 * personnels a été retirée : un gmail publié par un club est son adresse de contact).
 *
 * ⚠️ Front SEULEMENT, et c'est délibéré : aucune décision serveur n'en dépend, donc le meilleur
 * miroir est celui qui n'existe pas. (Le juge de « a vraiment regardé », lui, décide aussi côté
 * serveur — il vit donc là-bas et se sert : `realVisit.ts`.)
 *
 * Motif : au 04/09/2026, 49 lettres envoyées, 0 réponse — et la plupart des adresses de la liste
 * sont des boîtes d'accueil relevées par une personne différente chaque jour. Le savoir, c'est
 * savoir qu'il faut trouver un nom, pas réécrire la lettre.
 */
const GENERIC_LOCAL_PARTS = new Set([
  'contact', 'contacts', 'accueil', 'info', 'infos', 'information', 'informations',
  'secretariat', 'secretaire', 'bureau', 'administration', 'admin', 'direction',
  'reception', 'club', 'tennis', 'padel', 'asso', 'association',
  'mail', 'courrier', 'hello', 'bonjour', 'nospam', 'noreply', 'no-reply',
]);

/** Retire les accents et la casse — « secrétariat@ » doit compter comme « secretariat@ ». */
function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Vrai si l'adresse est une boîte partagée (pas de personne derrière). */
export function isGenericInbox(email: string): boolean {
  const parts = fold((email || '').trim()).split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  // ⚠️ On coupe aux séparateurs : « contact.padel@ », « info-club@ » et « accueil+devis@ » sont
  // la même boîte partagée. Sans ça, la moitié de la liste passait au travers.
  const head = parts[0].split(/[.\-_+]/)[0];
  return GENERIC_LOCAL_PARTS.has(parts[0]) || GENERIC_LOCAL_PARTS.has(head);
}
