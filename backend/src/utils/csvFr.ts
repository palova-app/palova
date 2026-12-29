/**
 * Un CSV qu'Excel FR ouvre correctement : séparateur `;`, CRLF, BOM UTF-8.
 *
 * ⚠️ Sans le BOM, les accents partent en mojibake ; sans le `;`, tout atterrit dans une seule
 * colonne. C'est le dialecte de l'export des membres, et l'export comptable était le seul à ne
 * pas le parler.
 * ⚠️ L'échappement anti-injection de formule est conservé : un CSV s'ouvre dans un tableur.
 *
 * ⚠️ **Un seul exemplaire pour tout le dépôt.** Il vivait en privé dans `accounting.service.ts` ;
 * le classement de tournoi en avait besoin à son tour, et recopier vingt lignes de dialecte est
 * exactement la façon dont deux exports finissent par ne plus s'ouvrir pareil.
 */
export function csvFr(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    // Un montant négatif (« -8,00 ») n'est pas une formule : l'apostrophe en faisait du TEXTE, et
    // la somme du comptable ignorait les remboursements.
    if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(,\d+)?$/.test(s)) s = `'${s}`;
    // ⚠️ On n'échappe PAS sur la virgule : elle n'est plus un séparateur ici, c'est la virgule
    // DÉCIMALE. L'inclure mettait chaque montant entre guillemets (`"252,00"`) — du bruit dans
    // toutes les colonnes de chiffres, qui sont l'essentiel du fichier. Même jeu de caractères
    // que `csvCell` de l'export des membres.
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lignes = [header, ...rows].map((r) => r.map(esc).join(';'));
  return `﻿${lignes.join('\r\n')}`;
}
