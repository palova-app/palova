/**
 * Constantes partagées par le script d'écosystème (`prisma/seed-prod-demo.ts`) et le service
 * de démonstrations par prospect (`prospectDemo.service.ts`).
 *
 * ⚠️ Une seule définition de chacune : ce sont des critères de PURGE. Deux valeurs divergentes
 * laisseraient du contenu derrière elles — des comptes fictifs orphelins ou des réservations
 * qu'aucun nettoyage ne retrouverait.
 */

/**
 * Domaine des comptes fictifs.
 *
 * ⚠️ Bloqué EN DUR au transport (`isUndeliverable`, `email/mailer.ts`) : aucun email de
 * démonstration ne doit atterrir dans une vraie boîte. Le changer sans toucher au filtre
 * ferait écrire le job de rappels à des adresses inexistantes — c'est exactement l'incident
 * du 2026-08-08, qui a consommé le quota d'envoi et abîmé la réputation du domaine.
 */
export const DEMO_EMAIL_DOMAIN = 'demo.palova.fr';

/**
 * Marqueur porté par `Reservation.notes` pour tout ce que le décor crée.
 *
 * ⚠️ La purge s'y accroche : sans lui, impossible de distinguer une réservation de
 * démonstration d'une réservation saisie à la main pendant une présentation.
 */
export const DEMO_SEED_MARKER = 'seed:prod-demo';

/**
 * Préfixe des fichiers d'image posés par le décor (photo de terrain, couverture du club).
 *
 * ⚠️ C'est un critère de PURGE : la conversion (« il signe ») s'y accroche pour retirer ces
 * images. Le cliché montre un terrain qui n'est PAS celui du club — le laisser ferait passer
 * un décor pour ses installations, ce qu'aucune autre pièce du décor ne prétend.
 *
 * ⚠️ Et c'est ce qui protège le travail du prospect : une photo qu'il aurait téléversée
 * pendant son essai ne porte pas ce préfixe, donc elle survit à la conversion.
 */
export const DEMO_PHOTO_PREFIX = 'demo-photo-';

/**
 * Préfixe des clubs préparés pour un prospect.
 *
 * ⚠️ Doit rester aligné sur l'entrée `demo-*` de `SITE_LOCK_SLUGS` en production : c'est lui
 * qui ferme le site à clé.
 *
 * ⚠️ Et c'est lui qui évite de consommer le VRAI slug du club : un slug est réservé à vie
 * (`ClubSlugAlias`), le prendre pour une démonstration l'interdirait au club le jour où il
 * signe. La conversion retire le préfixe et laisse l'ancien slug en alias permanent.
 */
export const DEMO_SLUG_PREFIX = 'demo-';

/**
 * Ce club est-il une démonstration ?
 *
 * ⚠️ Le club VITRINE s'appelle `demo` tout court, les démonstrations de prospects `demo-<nom>` :
 * les deux comptent, et un simple `startsWith('demo')` ne suffit pas — il attraperait
 * « demolition-padel », un vrai club, à qui on afficherait un bandeau de démonstration et un
 * mot de passe public.
 *
 * ⚠️ Doit rester aligné sur l'entrée `demo,demo-*` de `SITE_LOCK_SLUGS` en production.
 */
export function isDemoSlug(slug: string): boolean {
  return slug === 'demo' || slug.startsWith(DEMO_SLUG_PREFIX);
}
