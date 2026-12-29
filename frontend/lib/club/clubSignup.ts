// La création de club en libre-service est-elle ouverte ? Fonction pure, testée.
//
// ⚠️ MIROIR de `backend/src/utils/clubSignup.ts`, qui porte le VRAI verrou (`POST /api/clubs`
// répond 403 `CLUB_SIGNUP_CLOSED`). Ce miroir ne sert qu'à rendre l'écran honnête : sans lui,
// `/clubs/new` afficherait un formulaire complet qui échouerait à l'envoi. Les deux lisent la
// MÊME variable, passée aux deux conteneurs depuis la même ligne de `.env.prod`.
//
// Lu côté SERVEUR uniquement (`app/clubs/new/page.tsx`, rendu dynamique) : c'est ce qui permet
// de rouvrir par une variable d'environnement, sans rebuild — un `NEXT_PUBLIC_*` serait figé
// au build, comme SITE_USER/SITE_PASS ne le sont pas (cf. lib/access/siteLock.ts).
//
// Le paramètre nomme les DEUX seules variables lues (plutôt que `NodeJS.ProcessEnv`, que Next
// augmente avec un NODE_ENV obligatoire — impossible à construire dans un test).
type ClubSignupEnv = { CLUB_SELF_SIGNUP?: string; NODE_ENV?: string };

export function clubSelfSignupOpen(env: ClubSignupEnv = process.env): boolean {
  const raw = (env.CLUB_SELF_SIGNUP ?? '').trim().toLowerCase();
  if (raw === 'on') return true;
  if (raw === 'off') return false;
  // Défaut selon le contexte : FERMÉ en production (un `.env.prod` qu'on n'a pas touché reste
  // sûr), ouvert ailleurs (dev et jest gardent le parcours testable sans configuration).
  return env.NODE_ENV !== 'production';
}
