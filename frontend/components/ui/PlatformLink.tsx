'use client';
import { AnchorHTMLAttributes, useSyncExternalStore } from 'react';
import { platformUrl } from '@/lib/access/clubUrl';

/** Rien à écouter : l'hôte ne change pas en cours de vie de page. */
const noSubscribe = () => () => {};

/**
 * Lien vers une page qui n'existe QUE sur l'hôte plateforme (`/clubs`, `/clubs/new`).
 *
 * ⚠️ Un `href` relatif est résolu sur l'hôte COURANT. Or plusieurs pages qui pointent vers la
 * création de club s'affichent aussi sur un sous-domaine club — `/login` (connexion du club),
 * `/tarifs` (volontairement identique partout), `/archive/*`. « Créer mon club » y envoyait donc
 * sur `<slug>.palova.fr/clubs/new`, une adresse qui n'existe pas et que le proxy doit rattraper
 * par une redirection. En dev cette redirection bouclait (cf. `redirectWouldLoop`, proxy.ts) ;
 * en prod elle marchait, mais au prix d'un aller-retour inutile et d'une URL trompeuse.
 *
 * ⚠️ L'URL absolue n'est connue que du navigateur. Côté serveur, `platformUrl()` ignore le port
 * et le protocole réels (elle répond `https://<racine canonique>`) : la calculer au rendu
 * produirait une divergence d'hydratation. D'où `useSyncExternalStore`, dont l'instantané
 * SERVEUR est le chemin relatif — qui reste de toute façon le bon repli sans JavaScript, le
 * proxy le rattrapant par une redirection.
 */
export function PlatformLink({ path, children, ...rest }: {
  path: string;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const href = useSyncExternalStore(noSubscribe, () => platformUrl(path), () => path);
  return <a href={href} {...rest}>{children}</a>;
}
