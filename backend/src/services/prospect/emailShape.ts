/**
 * « Peut-on écrire à cette adresse ? » — module pur, aucun I/O (modèle `realVisit.ts`).
 *
 * ⚠️ **Une adresse GRAND PUBLIC n'est plus écartée** (décision d'Emil, 2026-09-05). Ce module
 * portait jusque-là une liste de domaines personnels (gmail, orange, hotmail, free…) qui
 * mettait d'office en `EXCLUDED` toute adresse hébergée chez eux. C'était renoncer à une
 * grande part de la liste : un club associatif publie très souvent un gmail comme adresse de
 * contact, et c'est même la seule qu'il donne. Écrire à l'adresse qu'un club AFFICHE pour
 * parler de son métier reste de la prospection professionnelle, quel que soit l'hébergeur de
 * la boîte — ce que la liste de domaines ne pouvait pas distinguer, puisqu'elle ne regardait
 * que ce qui suit l'arobase.
 *
 * ⚠️ Ce qui protège n'a jamais été cette liste, et reste en place : le lien de désinscription
 * en un clic (`List-Unsubscribe` / `List-Unsubscribe-Post`, posés par `deliver`), l'identité
 * de l'expéditeur dans la lettre, l'arrêt automatique sur rejets en série et le plafond
 * quotidien. Une adresse qui demande à sortir passe en `UNSUBSCRIBED` et ne peut plus être
 * choisie par aucune des deux files.
 *
 * ⚠️ Reste écartée la seule adresse ILLISIBLE — et ce n'est pas un jugement, c'est une
 * impossibilité : elle rebondirait, et c'est l'enchaînement de rejets qui abîme un domaine
 * expéditeur. Elle est CRÉÉE en `EXCLUDED`, jamais jetée en silence, pour qu'on puisse la
 * corriger et la remettre en file.
 *
 * À ne pas confondre avec `frontend/lib/chat/genericInbox.ts`, qui DIAGNOSTIQUE les boîtes
 * partagées (`contact@`) sans jamais rien bloquer.
 */

/**
 * Domaines RÉSERVÉS (RFC 2606 / RFC 6761) : ils n'existent pas et n'existeront jamais, aucune
 * lettre ne peut y arriver. ⚠️ Le 2026-12-07, deux adresses de test
 * `verification-…@prospect.palova.invalid` (importées le 2026-10-17) sont restées en file : le
 * serveur d'envoi les a refusées (« Domain not found »), et chaque refus a SUSPENDU toute la
 * campagne (compteur de rejets déjà au-dessus du seuil).
 */
const RESERVED_TLD = /\.(invalid|test|example|localhost|local)$/;
const RESERVED_DOMAIN = /(^|\.)example\.(com|net|org)$/;

/** Vrai si l'adresse ne peut pas être écrite : vide, sans arobase, sans domaine pointé, ou domaine réservé. */
export function isUnreadableEmail(email: string): boolean {
  const at = (email || '').trim().toLowerCase();
  const parts = at.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1].includes('.')) return true;
  return RESERVED_TLD.test(parts[1]) || RESERVED_DOMAIN.test(parts[1]);
}
