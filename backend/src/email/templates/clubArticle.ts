/**
 * « aux couleurs du 1675 Padel Club », jamais « aux couleurs de Le 1675 Padel Club ».
 * Module PUR, aucun I/O, appelé par les TROIS lettres de prospection.
 *
 * Le nom du club arrive tel qu'importé (`Le Punto`, `Les Faisans du Parc`, `Evergo`) et suit
 * la préposition « de » : il faut la contracter avec l'article (le → du, les → des) ou l'élider
 * devant une voyelle (d'Evergo). « La » et « L' » ne se contractent pas : « de La Raquette »,
 * « de L'Atelier » sont corrects.
 *
 * ⚠️ Pas d'élision devant un h : « h » muet ou aspiré, on ne sait pas le dire d'un nom propre,
 * et « de Hem » se lit mieux qu'un « d'Hem » faux.
 */
export function deClub(clubName: string): string {
  const name = clubName.trim();
  const m = /^(le|les)\s+(.+)$/i.exec(name);
  if (m) return `${m[1].toLowerCase() === 'le' ? 'du' : 'des'} ${m[2]}`;
  if (/^[aeiouyàâäéèêëîïôöùûü]/i.test(name)) return `d'${name}`;
  return `de ${name}`;
}
