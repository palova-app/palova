// Libellés d'erreur FR partagés par tous les flux de rejoindre/gérer une partie ouverte
// (page club /parties, page détail, rails de découverte — cf. useOpenMatchActions et
// useRailJoin, qui parlent tous deux au même service backend).
export const JOIN_ERRORS: Record<string, string> = {
  WAITLIST_PRIORITY_RESERVED: 'Cette place est temporairement réservée à un joueur en liste d’attente.',
  MATCH_FULL:            'Cette partie est complète.',
  MATCH_IN_PAST:         'Cette partie a déjà eu lieu.',
  MATCH_NOT_JOINABLE:    "Cette partie n'est plus ouverte.",
  ALREADY_JOINED:        'Vous participez déjà à cette partie.',
  ORGANIZER_CANNOT_LEAVE: "Vous organisez cette partie : annulez la réservation pour la retirer.",
  MEMBERSHIP_REQUIRED:   'Réservé aux membres du club.',
  MEMBERSHIP_BLOCKED:    'Votre accès au club est bloqué.',
  NOT_ORGANIZER:          "Seul l'organisateur peut retirer un joueur.",
  CANNOT_REMOVE_ORGANIZER: "L'organisateur ne peut pas être retiré.",
  PARTICIPANT_NOT_FOUND:  "Ce joueur n'est plus dans la partie.",
  ALREADY_PARTICIPANT:   'Vous participez déjà à cette partie.',
  CHAT_FORBIDDEN:        'Réservé aux inscrits et aux intéressés.',
  NOT_ALLOWED:           'Action non autorisée.',
  RESERVATION_NOT_FOUND: "Cette partie n'existe plus.",
  TEAM_SLOT_TAKEN:       'Cette place est déjà prise.',
  TEAM_SIDE_FULL:        'Cette équipe est complète.',
  TEAM_INVALID:          'Place invalide.',
  SEX_REQUIRED:          'Renseignez votre sexe dans votre profil pour les parties genrées.',
  GENDER_NOT_FEMALE:     'Cette partie est réservée aux femmes.',
  GENDER_ORGANIZER_NOT_FEMALE: 'Vous ne pouvez pas créer une partie féminine : elle est réservée aux joueuses.',
  // ⚠️ Le message ÉNONCE la règle (demande d'Emil, 2026-08-19) : il sert aussi bien au joueur qui
  // rejoint qu'à l'organisateur qui pose quelqu'un sur une place — les deux passent par ici.
  GENDER_TEAM_FULL:      'Partie mixte : un homme et une femme par équipe — cette place n’est pas disponible.',
  GENDER_PARTICIPANTS_CONFLICT: 'Les joueurs déjà présents ne correspondent pas à ce type de partie.',
};
