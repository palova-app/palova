import { PlayerHelpEntry } from './types';

const CAT = 'Mon compte & mes données' as const;

/** « Pour toute question, contactez… » — construite à partir des coordonnées légales du club. */
function contactLine(name: string, legalEmail: string | null, legalPhone: string | null): string {
  const email = legalEmail?.trim();
  const phone = legalPhone?.trim();
  if (email && phone) return `Pour toute question, contactez directement ${name} : ${email} / ${phone}.`;
  if (email) return `Pour toute question, contactez directement ${name} : ${email}.`;
  if (phone) return `Pour toute question, contactez directement ${name} au ${phone}.`;
  return `Pour toute question, contactez directement ${name} à l'accueil.`;
}

export const COMPTE: PlayerHelpEntry[] = [
  {
    id: 'creer-compte',
    category: 'Mon compte & mes données',
    question: () => `Comment créer un compte ?`,
    answer: () =>
      `Cliquez sur « S'inscrire », saisissez votre e-mail et le code reçu, puis complétez votre profil. C'est gratuit.`,
  },
  {
    id: 'pwa',
    category: 'Mon compte & mes données',
    question: () => `Puis-je utiliser Palova sur mon téléphone ?`,
    answer: () =>
      `Oui : le site est une application installable (PWA). Depuis votre navigateur mobile, utilisez « Ajouter à l'écran d'accueil ».`,
  },
  {
    id: 'contact',
    category: CAT,
    question: () => `J'ai un souci avec ma réservation, qui contacter ?`,
    answer: (ctx) =>
      `${contactLine(ctx.name, ctx.legalEmail, ctx.legalPhone)} Pour un problème technique, l'assistance Palova est joignable depuis le pied de page.`,
  },
  {
    id: 'mot-de-passe',
    category: CAT,
    question: () => `J'ai oublié mon mot de passe, que faire ?`,
    answer: () =>
      `Sur l'écran de connexion, « Mot de passe oublié » : vous recevez un lien par email pour en choisir un nouveau.`,
  },
  {
    id: 'preferences-notifs',
    category: CAT,
    question: () => `Comment choisir ce que je reçois comme notifications ?`,
    answer: () =>
      `Depuis votre profil, l'onglet Préférences : vous y activez ou coupez la cloche et le push par catégorie d'événement. Les emails de service (confirmation, reçu, rappels légaux) ne se désactivent pas.`,
  },
  {
    id: 'desinscription',
    category: CAT,
    question: () => `Comment ne plus recevoir les messages diffusés par le club ?`,
    answer: () =>
      `Chaque diffusion du club porte un lien de désinscription en un clic, en bas de l'email. Vous continuez de recevoir les emails liés à vos propres actes (réservations, paiements).`,
  },
  {
    id: 'export-donnees',
    category: CAT,
    question: () => `Comment récupérer mes données personnelles ?`,
    answer: () =>
      `Depuis votre profil, section Sécurité : un export complet au format JSON, disponible une fois par heure.`,
  },
  {
    id: 'supprimer-compte',
    category: CAT,
    question: () => `Comment supprimer mon compte ?`,
    answer: () =>
      `Depuis votre profil, section Sécurité. L'application vous indique d'abord ce qui bloque (être l'unique gérant d'un club) et ce que la suppression entraîne (réservations à venir annulées, abonnements arrêtés). La suppression **anonymise** vos données personnelles ; les écritures comptables des clubs sont conservées le temps de leurs obligations légales.`,
  },
];
