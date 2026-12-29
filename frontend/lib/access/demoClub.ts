// Un club de DÉMONSTRATION — le club vitrine `demo`, et les démonstrations préparées à
// l'enseigne d'un prospect (`demo-<slug>`, cf. `PrepareDemoDialog`).
//
// Ce qu'on en fait : le site d'une démo doit se lire comme le site DU CLUB, pas comme une
// vitrine Palova. On y retire donc les portes qui mènent ailleurs (raccourci back-office de
// `ClubNav`, liens vers la plateforme dans le `Footer`) — un prospect qui les suit quitte la
// démonstration, et tombe sur le mur d'invitation de `palova.fr` par-dessus le marché.
//
// ⚠️ Même convention de nommage que `SITE_LOCK_SLUGS` (`demo,demo-*`, cf. `lockApplies` dans
// `siteLock.ts`) : c'est ce préfixe qui ferme chaque démonstration à clé. Les deux règles
// doivent désigner le même ensemble de clubs — une démo visible mais non verrouillée, ou
// l'inverse, serait un écart invisible à l'écran.
export function isDemoClub(slug: string | null | undefined): boolean {
  if (!slug) return false;
  const s = slug.toLowerCase();
  return s === 'demo' || (s.length > 'demo-'.length && s.startsWith('demo-'));
}
