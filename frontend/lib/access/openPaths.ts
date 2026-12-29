/**
 * Les SEULES adresses que la prod sert à tout le monde, code d'invitation ou pas : la page
 * vitrine vers laquelle pointent les posts LinkedIn/Instagram, et les deux pages vers
 * lesquelles elle renvoie. Tout le reste reste derrière le verrou d'invitation.
 *
 * ⚠️ Ce n'est PAS `PUBLIC_PATHS` (`authGate.ts`), qui dit « sans session » et laisse passer
 * bien plus (`/parties`, `/club`, `/login`…). Ne jamais dériver l'un de l'autre.
 * ⚠️ Hôte PLATEFORME seulement : `proxy.ts` ne consulte cette liste que quand `slug` est nul.
 */
export const OPEN_PATHS = ['/pour-les-clubs', '/tarifs', '/contact', '/api/vitrine/demo'] as const;

export function isOpenToEveryone(pathname: string): boolean {
  return OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
