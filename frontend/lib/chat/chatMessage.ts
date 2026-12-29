import { DmMessage, DmReaction, GroupChatMessage, OpenMatchMessage } from '@/lib/api';

/**
 * Forme NORMALISÉE d'un message, commune aux trois fils (messagerie privée, chat de partie
 * ouverte, groupe d'épreuve). Elle n'existe que pour que le rendu soit écrit UNE fois
 * (`components/chat/ChatThreadView`) : les trois DTO serveur restent ce qu'ils sont, chaque fil
 * pose son adaptateur ici — jamais un deuxième dessin de bulle.
 *
 * ⚠️ `imageSrc` est une URL DÉJÀ SIGNÉE : les trois familles servent leurs photos par des
 * routes différentes, toutes porteuses du jeton. Le rendu partagé ne sait pas les construire et
 * ne doit pas apprendre à le faire.
 */
export interface ChatMessage {
  id: string;
  authorId: string;
  /**
   * Nom AFFICHÉ (ligne d'auteur, texte alternatif d'une photo). Prénom seul en 1-à-1 et dans
   * une partie — c'est ce que les deux fils écrivaient déjà —, nom complet dans un groupe
   * d'épreuve, où deux Léa ne se départageraient pas.
   */
  authorName: string;
  /** Initiales de l'avatar : elles se dérivent du prénom ET du nom, jamais de `authorName`. */
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  body: string;
  imageSrc: string | null;
  createdAt: string;
  deleted: boolean;
  edited: boolean;
  /** Vide partout sauf en messagerie privée, seule famille où le serveur les stocke. */
  reactions: DmReaction[];
}

/** Message privé. Le pseudo du payload est ignoré depuis le 2026-07-29 (cf. `playerLabel`). */
export function fromDm(m: DmMessage, imageSrc: string | null): ChatMessage {
  return {
    id: m.id,
    authorId: m.author.userId,
    authorName: m.author.firstName,
    firstName: m.author.firstName,
    lastName: m.author.lastName,
    avatarUrl: m.author.avatarUrl,
    body: m.body,
    imageSrc: m.imageUrl ? imageSrc : null,
    createdAt: m.createdAt,
    deleted: m.deleted,
    edited: m.edited,
    reactions: m.reactions ?? [],
  };
}

/** Chat d'une partie ouverte. */
export function fromMatch(m: OpenMatchMessage, imageSrc: string | null): ChatMessage {
  return {
    id: m.id,
    authorId: m.author.userId,
    authorName: m.author.firstName,
    firstName: m.author.firstName,
    lastName: m.author.lastName,
    avatarUrl: m.author.avatarUrl,
    body: m.body,
    imageSrc: m.imageUrl ? imageSrc : null,
    createdAt: m.createdAt,
    deleted: m.deleted,
    edited: m.edited,
    reactions: [],
  };
}

/**
 * Groupe d'épreuve. Son DTO ne porte qu'un nom d'un bloc (`authorName`) : on le coupe au
 * premier espace pour les initiales de l'avatar, et on garde le nom ENTIER à l'affichage.
 */
export function fromGroup(m: GroupChatMessage, imageSrc: string | null): ChatMessage {
  const [firstName = '', ...rest] = m.authorName.trim().split(/\s+/);
  return {
    id: m.id,
    authorId: m.authorId,
    authorName: m.authorName,
    firstName,
    lastName: rest.join(' '),
    avatarUrl: m.authorAvatarUrl,
    body: m.body,
    imageSrc: m.imageUrl ? imageSrc : null,
    createdAt: m.createdAt,
    deleted: m.deleted,
    edited: !!m.editedAt,
    reactions: [],
  };
}
