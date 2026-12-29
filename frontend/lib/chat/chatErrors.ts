// Libellés d'erreur PARTAGÉS par les trois chats (messagerie privée, chat de partie ouverte,
// groupe de discussion). Trois feuilles avaient trois politiques : le DM ne traitait que deux
// codes, le chat de partie n'en affichait qu'UN (toute autre erreur = échec silencieux, on
// appuie sur envoyer et rien ne se passe), le groupe affichait tout mais retombait sur le code
// technique brut (« MATCH_NOT_JOINABLE » à l'écran).
//
// ⚠️ Le repli n'est JAMAIS le message d'erreur brut : un code serveur ou un « Failed to fetch »
// n'apprend rien au lecteur. Un code inconnu vaut « l'envoi a échoué », qui est vrai dans tous
// les cas et invite au bon geste (réessayer).

const CHAT_ERRORS: Record<string, string> = {
  // Communs
  RATE_LIMITED: 'Vous envoyez trop de messages, patientez un instant.',
  VALIDATION_ERROR: 'Message vide ou trop long.',
  MESSAGE_NOT_FOUND: 'Ce message n’existe plus.',
  NOT_ALLOWED: 'Vous ne pouvez pas faire ça.',
  MEMBERSHIP_BLOCKED: 'Votre accès à ce club a été suspendu.',

  // Chat de partie ouverte
  MATCH_CHAT_CLOSED: 'Cette partie est terminée ou annulée : la discussion est en lecture seule.',
  MATCH_NOT_JOINABLE: 'Cette discussion n’est plus accessible.',
  RESERVATION_NOT_FOUND: 'Cette partie n’existe plus.',

  // Groupe de discussion (tournoi / event)
  GROUP_CHAT_NOT_A_MEMBER: 'Réservé aux inscrits confirmés.',
  GROUP_CHAT_CLOSED: 'Ce groupe a été fermé.',
  GROUP_CHAT_ANNOUNCE_ONLY: 'Seul le juge-arbitre écrit dans ce groupe.',
  GROUP_CHAT_NOT_FOUND: 'Ce groupe n’existe pas (encore).',

  // Messagerie privée
  NOT_CO_MEMBERS: 'Vous n’avez plus de club en commun : l’envoi est fermé.',
  USER_BLOCKED: 'L’échange est bloqué entre vous.',
  DM_DISABLED: 'Cette personne n’accepte pas les nouveaux messages.',
  CONVERSATION_NOT_FOUND: 'Cette conversation n’existe plus.',
};

/** Traduit une erreur en phrase lisible. Toujours une phrase, jamais un code.
 *
 *  `fallback` nomme le geste qui a échoué quand ce n'est pas un envoi (« la modification a
 *  échoué ») — un seul registre de codes, plusieurs verbes. */
export function chatErrorLabel(e: unknown, fallback = 'L’envoi a échoué, réessayez.'): string {
  const code = (e as Error | null)?.message ?? '';
  return CHAT_ERRORS[code] ?? fallback;
}
