// La création de club en libre-service est-elle ouverte ? Fonction pure, testée.
//
// Pourquoi cet interrupteur : jusqu'ici, `/clubs/new` n'était injoignable que par accident —
// le Basic Auth de `frontend/proxy.ts` fermait le site en entier. Le verrou par hôte
// (`SITE_LOCK_SLUGS`, cf. `frontend/lib/access/siteLock.ts`) ouvre la plateforme au public pour le
// club pilote : sans ce garde, la création de club s'ouvrirait au même instant, à tout
// internet, et un club inconnu obtiendrait un sous-domaine et un slug RÉSERVÉ À VIE
// (`clubSlugAlias`) sans que personne ne lui ait parlé.
//
// ⚠️ Le vrai verrou est ici, côté serveur : masquer les boutons ne ferme rien, l'URL reste
// atteignable. Le miroir `frontend/lib/club/clubSignup.ts` ne fait que rendre l'écran honnête.
// Les deux lisent LA MÊME variable, passée aux deux conteneurs depuis la même ligne de
// `.env.prod` (cf. docker-compose.prod.yml) — aucune divergence possible.
// Nomme les DEUX seules variables lues — même signature que le miroir frontend, où
// `NodeJS.ProcessEnv` est augmenté par Next et devient impossible à construire dans un test.
type ClubSignupEnv = { CLUB_SELF_SIGNUP?: string; NODE_ENV?: string };

export function clubSelfSignupOpen(env: ClubSignupEnv = process.env): boolean {
  const raw = (env.CLUB_SELF_SIGNUP ?? '').trim().toLowerCase();
  if (raw === 'on') return true;
  if (raw === 'off') return false;
  // Défaut selon le contexte : FERMÉ en production (un `.env.prod` qu'on n'a pas touché reste
  // sûr), ouvert ailleurs (dev et jest gardent le parcours testable sans configuration).
  return env.NODE_ENV !== 'production';
}
