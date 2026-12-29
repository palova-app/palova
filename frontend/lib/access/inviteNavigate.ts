/**
 * Le geste de navigation vit ICI, séparé du composant, pour être moquable : jsdom interdit
 * `jest.spyOn(window.location, 'assign')` (propriété en lecture seule) — même piège que
 * `expireSession()` (`lib/session/session.ts`), même remède.
 */
/** Quitte la vitrine pour la démo. Séparé pour être moquable (même raison que ci-dessous). */
export function goToUrl(url: string): void {
  window.location.assign(url);
}

export function goToInviteCode(code: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('c', code);
  window.location.assign(url.toString());
}
