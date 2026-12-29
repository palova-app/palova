import * as Sentry from '@sentry/nextjs';

/**
 * Bruits de flux INTERROMPU, jamais des pannes : le navigateur a coupé la connexion
 * pendant que Next streamait sa réponse. Chrome annule ses prefetches en permanence
 * (`next-router-prefetch: 1` sur `/?_rsc=…`), donc ça grossit avec le trafic — personne
 * n'a vu de page blanche, rien n'a planté. Sans ce filtre, GlitchTip s'en remplit.
 *
 * ⚠️ Liste EXPLICITE et étroite, jamais « tout ce qui ressemble à une coupure réseau » :
 * un `ECONNRESET`/`ECONNREFUSED` côté serveur Next signale un VRAI incident (backend
 * injoignable) qu'on veut voir remonter. Gardé non-vacant par `observability.test.ts`.
 *
 * Comparaison en SOUS-CHAÎNE sur le message de l'exception, via l'intégration de filtrage
 * montée par défaut dans le SDK (browser ET node) : sans elle, `ignoreErrors` est inerte.
 */
export const IGNORED_ERRORS = ['The destination stream closed early.'];

/**
 * Init GlitchTip (protocole Sentry) côté front. No-op sans DSN (dev). Renvoie true si
 * l'init a eu lieu. Init MANUELLE : on n'utilise pas withSentryConfig (plugin de build),
 * donc aucune dépendance à Turbopack. tracesSampleRate: 0 → erreurs seulement.
 */
export function initSentry(dsn: string | undefined): boolean {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0,
    ignoreErrors: IGNORED_ERRORS,
  });
  return true;
}
