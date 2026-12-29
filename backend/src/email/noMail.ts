/**
 * Domaine des membres SANS adresse email.
 *
 * L'import du fichier adhérents d'un club en crée (`membre-<uuid>@no-mail.palova.fr`) : un
 * export ADOC est plein de licenciés sans adresse — les enfants de l'école, surtout — et
 * `User.email` est `@unique` NOT NULL. Plutôt que de rendre la colonne nullable, ce qui
 * traverserait toute l'authentification, on pose une adresse de remplacement sur un domaine
 * sans MX, bloqué EN DUR par `isUndeliverable` (`email/mailer.ts`). Le filtre étant au
 * TRANSPORT, la garantie qu'aucun email ne partira à ces membres est de construction.
 *
 * ⚠️ Il vit dans son PROPRE module, et pas dans `mailer.ts`, parce que plusieurs suites
 * remplacent le mailer par un mock (`jest.mock('../../email/mailer', () => ({ sendMail }))`) :
 * la constante y devenait `undefined` et l'adresse posée finissait en `…@undefined`.
 */
export const NO_MAIL_DOMAIN = 'no-mail.palova.fr';

/** Vrai si cette adresse est une adresse de remplacement (membre sans email). */
export function isNoMailAddress(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.toLowerCase().endsWith(`@${NO_MAIL_DOMAIN}`);
}
