// Robots d'aperçu social — ceux qui fabriquent la vignette d'un lien collé dans une
// conversation. Isolé de `proxy.ts` pour rester pur et testable, comme `siteLock.ts` et
// `inviteGate.ts`.
//
// ⚠️ Un User-Agent s'usurpe. Ce que l'exemption ouvre est exactement ce qu'un visiteur sans
// compte voit déjà quand le site est ouvert (cf. PUBLIC_PATHS) : le verrou d'invitation est un
// rideau commercial, pas une frontière de sécurité — comme `siteLock.ts` et le verrou de
// publication du layout, qui portent déjà cette mention.
const SOCIAL_CRAWLERS = [
  'whatsapp',
  'facebookexternalhit',
  'facebot',
  'twitterbot',
  'linkedinbot',
  'telegrambot',
  'discordbot',
  'slackbot',
  'slack-imgproxy',
  'skypeuripreview',
  'applebot',
  'pinterest',
  'redditbot',
  'embedly',
  'bingpreview',
];

/**
 * Une page légale DE PALOVA, que l'exemption n'ouvre jamais : un User-Agent s'usurpe, et elles
 * nomment l'éditeur tant que `palova.fr` est sur invitation. Sur un club, seule `/cgu` l'est.
 */
export function isLegalPage(slug: string | null, pathname: string): boolean {
  const pages = slug ? ['/cgu'] : ['/cgu', '/cgv', '/mentions-legales', '/confidentialite'];
  return pages.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** true si cet User-Agent est un robot d'aperçu de lien. */
export function isSocialCrawler(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return SOCIAL_CRAWLERS.some((bot) => ua.includes(bot));
}
