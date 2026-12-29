// « Ce site renvoie-t-il vers Palova ? » — seul juge des huit portes qui mènent d'un hôte club
// à `palova.fr` : le rond Palova et le logotype de repli de `ClubNav`, l'entrée « Palova » du
// menu profil et la liste des autres clubs du joueur, la signature « Propulsé par Palova » du
// pied, « Trouver un club » de l'onglet Mes clubs, « Créez-le » de /login, « Créer mon club »
// de /tarifs.
//
// ⚠️ RETRAIT D'AFFICHAGE, PAS UNE FRONTIÈRE DE SÉCURITÉ. Comme `siteLock.ts` : un joueur qui
// tape `palova.fr` y arrive, et aucune requête serveur n'est filtrée. C'est un rideau
// commercial.
//
// ⚠️ Le club ferme des PORTES, il ne cache jamais les DONNÉES du joueur. Mon agenda garde sa
// portée « Tous mes clubs » et son marqueur « autre club », l'onglet « Mes clubs » du profil
// reste complet, amis et messages sont intacts. Et dans le menu profil, le TITRE de la section
// « Mes clubs » reste rendu : c'est le seul lien nommé du produit vers /me/profile?tab=clubs,
// la seule surface qui porte « Quitter un club ».
//
// ⚠️ DISTINCT de `lib/access/demoClub.ts`, avec lequel il coexiste. Une démonstration garde son rond
// Palova (décision du 2026-08-12 : le prospect arrive avec un code d'invitation en cookie,
// donc la plateforme s'ouvre pour lui). Ce n'est jamais au préfixe du slug de décider du mur,
// ni au mur de décider ce qu'est une démo.
export function showsPlatformDoors(
  club: { showPlatformLinks?: boolean } | null | undefined,
): boolean {
  // ⚠️ `!== false`, jamais `=== true` : le défaut est OUVERT. Même règle que `sitePublished`
  // dans `lib/api.ts` — un payload partiel ne doit jamais amputer un site.
  return club?.showPlatformLinks !== false;
}
