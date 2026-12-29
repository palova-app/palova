import type { OpenMatch, OpenMatchPlayer } from '@/lib/api';
import { shortNamesById } from '@/lib/names';

// Partage d'une partie ouverte : URL versionnée par l'état + texte du message.
// L'URL porte ?s=<cardVersion> pour que WhatsApp (qui fige l'aperçu PAR URL) re-crawle
// à chaque partage d'un nouvel état — les vieux messages gardent l'aperçu de l'époque.

/** URL à partager pour une partie (page /parties/[id], versionnée par l'état). */
export function matchShareUrl(origin: string, match: Pick<OpenMatch, 'id' | 'cardVersion'>): string {
  const v = match.cardVersion ? `?s=${match.cardVersion}` : '';
  return `${origin}/parties/${match.id}${v}`;
}

/**
 * « Qui joue », en français : `Adam B. et Ines C. jouent`. null si personne n'a rejoint.
 *
 * ⚠️ Remplace `matchRosterLine`, qui écrivait la nomenclature interne des places
 * (`G Adam B. · D Libre vs G Libre · D Libre`) — illisible pour un destinataire, et le premier
 * reproche fait à l'aperçu partagé le 2026-08-18. Les places, elles, se LISENT sur la carte OG
 * et sur le mini-terrain de la page ; un message n'a pas à les épeler.
 * ⚠️ Au-delà de trois noms on compte : un message de partage n'est pas une liste d'appel.
 */
export function matchPeopleLine(players: OpenMatchPlayer[]): string | null {
  if (players.length === 0) return null;
  const names = shortNamesById(players.map((p) => ({ id: p.userId, firstName: p.firstName, lastName: p.lastName })));
  const list = players.map((p) => names[p.userId]);
  const verbe = list.length > 1 ? 'jouent' : 'joue';
  if (list.length === 1) return `${list[0]} ${verbe}`;
  if (list.length <= 3) return `${list.slice(0, -1).join(', ')} et ${list[list.length - 1]} ${verbe}`;
  return `${list.slice(0, 2).join(', ')} et ${list.length - 2} autres ${verbe}`;
}

/**
 * Texte du message de partage : UNE phrase, pas un tableau de bord. Le lien est ajouté par
 * l'appelant (`ShareActions`), et l'aperçu riche porte déjà niveau, prix et terrain — les
 * répéter ici allongeait le message sans rien apprendre.
 */
export function matchShareText(match: OpenMatch, clubName: string | null, timezone: string): string {
  const quand = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone,
  }).format(new Date(match.startTime))
    // « sam. 19 déc., 20:00 » → « sam. 19 déc. à 20h00 »
    .replace(', ', ' à ')
    .replace(':', 'h');
  const qui = matchPeopleLine(match.players);
  const passe = new Date(match.endTime).getTime() <= Date.now();
  const etat = passe ? 'partie jouée'
    : match.full ? 'complet'
    : `il reste ${match.spotsLeft} place${match.spotsLeft > 1 ? 's' : ''}`;
  const debut = qui ? `${qui} ${quand}` : `Partie ouverte ${quand}`;
  const ou = clubName ? ` au ${clubName}` : '';
  return `${debut}${ou} — ${etat}.`;
}
