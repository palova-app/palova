import { redirect } from 'next/navigation';
import { SELF_HOSTED } from '@/lib/platform/operator';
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
 * Sur une installation tierce, pas de demande : personne n'y promet de réponse sous 48 h. On mène
 * à la création par l'administrateur, qui passe par la connexion s'il le faut.
 *
 * Le vrai verrou n'est pas ici mais dans `POST /api/clubs` (403 `CLUB_SIGNUP_CLOSED`) : cette
 * page ne fait que rendre l'écran honnête. Voir `lib/club/clubSignup.ts`.
 */
export default function NewClubPage() {
  if (clubSelfSignupOpen()) return <NewClubForm />;
  if (SELF_HOSTED) redirect('/superadmin/clubs/new');
  return <ClubSignupRequest />;
}
