import { clubSelfSignupOpen } from '@/lib/club/clubSignup';
import { NewClubForm } from '@/components/platform/NewClubForm';
import { ClubSignupRequest } from '@/components/platform/ClubSignupRequest';

/**
 * ⚠️ Rendu à CHAQUE requête, volontairement. Sans ça, Next pré-rendrait la page au build et
 * figerait la réponse : `CLUB_SELF_SIGNUP` ne pourrait plus rien rouvrir sans reconstruire
 * l'image du frontend. Même raison que `SITE_USER`/`SITE_PASS`, qui sont des variables
 * d'exécution pour que la bascule du verrou coûte 15 s (cf. deploy/verrou-prod.ps1).
 */
export const dynamic = 'force-dynamic';

/**
 * Deux surfaces derrière une seule URL, choisies côté serveur :
 * - création ouverte  → le formulaire complet (compte gérant + club + SIRET + CGV) ;
 * - création fermée   → la demande d'ouverture (phase pilote : on ouvre club par club).
 *
 * Le vrai verrou n'est pas ici mais dans `POST /api/clubs` (403 `CLUB_SIGNUP_CLOSED`) : cette
 * page ne fait que rendre l'écran honnête. Voir `lib/club/clubSignup.ts`.
 */
export default function NewClubPage() {
  return clubSelfSignupOpen() ? <NewClubForm /> : <ClubSignupRequest />;
}
