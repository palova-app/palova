import sharp from 'sharp';
import { CLUB_ACCENT_HEXES } from './definition';

/**
 * Couleur d'accent PROPOSÉE à partir du logo d'un club prospect.
 *
 * Confort, jamais une autorité : la proposition est modifiable dans le formulaire. Le but est
 * d'enlever une décision par prospect, pas de deviner juste à tous les coups.
 *
 * ⚠️ Le résultat est toujours une teinte DU CATALOGUE (ou `null`). Les 24 teintes sont les
 * seules dont le contraste est garanti sur les deux encres ; laisser passer la couleur brute
 * d'un logo rendrait des libellés illisibles sur la moitié du site.
 */

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

const CATALOG_RGB: Array<{ hex: string; rgb: [number, number, number] }> =
  CLUB_ACCENT_HEXES.map((hex) => ({ hex, rgb: hexToRgb(hex) }));

/** Teinte du catalogue la plus proche, au sens de la distance euclidienne RVB. */
export function nearestCatalogAccent(r: number, g: number, b: number): string {
  let best = CATALOG_RGB[0];
  let bestD = Infinity;
  for (const c of CATALOG_RGB) {
    const d = (c.rgb[0] - r) ** 2 + (c.rgb[1] - g) ** 2 + (c.rgb[2] - b) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best.hex;
}

/** Saturation au sens HSV, sur 0..1. Sert à écarter les pixels neutres. */
function saturation(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/**
 * Teinte proposée pour ce logo, ou `null` si l'image ne porte aucune couleur exploitable
 * (logo noir et blanc, niveaux de gris, fichier illisible). L'appelant retombe alors sur le
 * bleu de marque.
 */
export async function accentFromLogo(buffer: Buffer): Promise<string | null> {
  let data: Buffer;
  try {
    // Réduction à 32×32 : on cherche une dominante, pas un détail — et ça borne le coût.
    ({ data } = await sharp(buffer)
      .resize(32, 32, { fit: 'inside' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }));
  } catch {
    return null;
  }

  // ⚠️ Les pixels NEUTRES sont écartés (fond blanc, contour noir, dégradé de gris) : sans ce
  // filtre, un logo posé sur fond blanc rendrait « blanc », c'est-à-dire le cas le plus
  // fréquent et le plus inutilisable. Le seuil bas de luminosité (`max < 40`) écarte de même
  // les aplats sombres, qui tomberaient tous sur la même teinte profonde du catalogue.
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 2 < data.length; i += 3) {
    const pr = data[i], pg = data[i + 1], pb = data[i + 2];
    if (saturation(pr, pg, pb) < 0.25 || Math.max(pr, pg, pb) < 40) continue;
    r += pr; g += pg; b += pb; n++;
  }
  if (n === 0) return null;

  return nearestCatalogAccent(Math.round(r / n), Math.round(g / n), Math.round(b / n));
}
