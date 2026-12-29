/**
 * Marques des PARTENAIRES du décor de démonstration — partagées par seed.ts (dev) et par le
 * moteur `prospectDemo/populate.ts` (démo vitrine et démos de prospects).
 *
 * Avant, un partenaire recevait la même pastille que le club : carré de couleur + initiales.
 * Trois carrés côte à côte dans la rivière « Nos partenaires » et dans le bandeau des pages
 * d'auth ne ressemblaient à rien de ce qu'un club affiche vraiment — un mur de partenaires est
 * fait de marques, pas de vignettes toutes bâties pareil. Chaque partenaire a donc son
 * LOCKUP dessiné (symbole + signature typographique), et les trois ne partagent ni la forme du
 * symbole, ni la police, ni la mise en page.
 *
 * ⚠️ Format PAYSAGE 240×80 pour les trois : les deux surfaces qui les affichent contraignent en
 * `object-fit: contain` dans des boîtes de rapports différents (112×44 sur les pages d'auth,
 * ~118×90 sur la carte du Club-house). Un carré y perdrait la moitié de sa largeur utile.
 *
 * ⚠️ La plaque de fond est OPAQUE et blanche, jamais transparente : la table de
 * `/admin/club` (onglet Partenaires) affiche le logo à même la surface de page, qui est SOMBRE
 * en thème nuit — une encre foncée sur fond transparent y disparaîtrait. Sur les deux surfaces
 * publiques, dont la tuile est déjà blanche, la plaque ne se voit pas.
 *
 * ⚠️ Tout texte porte `textLength` + `lengthAdjust` : le SVG est rendu dans une balise `<img>`,
 * donc AVEC LES POLICES DU LECTEUR (aucune police ne peut être embarquée ni chargée). Sans
 * largeur imposée, la même signature déborderait de la plaque chez qui n'a ni Arial ni Georgia.
 *
 * ⚠️ Pas de data-URI, même si le composant utilise un `<img>` natif : `assetUrl()` ne laisse
 * passer que `http(s)://` et préfixe tout le reste par l'URL de l'API — un `data:` en ressort
 * en `http://api…data:image/svg+xml…`, cassé. On écrit donc un VRAI fichier dans le volume
 * d'uploads, exactement là où le téléversement d'un logo le déposerait.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { escapeXml } from './announcementSeed';

/** Toile commune. Le décor entier est calé dessus : ne pas la changer sans relire les marques. */
export const LOGO_W = 240;
export const LOGO_H = 80;
/** Marge intérieure sous laquelle aucun texte ne doit finir (garde de `sponsorLogos.test.ts`). */
export const LOGO_SAFE_RIGHT = 236;

/** Encre neutre des signatures — la même que le nom sous la carte du Club-house (`fd-nm`). */
const INK = '#17233a';
const SANS = 'Arial, Helvetica, sans-serif';
const SERIF = "Georgia, 'Times New Roman', serif";

/**
 * Clé de catalogue : insensible à la casse et aux accents.
 * ⚠️ Volontairement locale, et non le `fold()` de `prospectDemo/populate.ts` : c'est ce module
 * que `populate` importe, l'inverse ferait un cycle.
 */
function cle(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** Un bloc de texte à largeur IMPOSÉE (cf. l'avertissement sur les polices, en tête). */
function mot(o: {
  x: number; y: number; size: number; width: number; content: string;
  fill: string; weight?: number; family?: string;
}): string {
  return `<text x="${o.x}" y="${o.y}" font-family="${o.family ?? SANS}" font-size="${o.size}"`
    + ` font-weight="${o.weight ?? 400}" fill="${o.fill}"`
    + ` textLength="${o.width}" lengthAdjust="spacingAndGlyphs">${escapeXml(o.content)}</text>`;
}

function plaque(inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LOGO_W}" height="${LOGO_H}"`
    + ` viewBox="0 0 ${LOGO_W} ${LOGO_H}" role="img">`
    + `<rect width="${LOGO_W}" height="${LOGO_H}" rx="12" fill="#ffffff"/>`
    + `${inner}</svg>`;
}

/** Initiales d'un nom, sur ses mots PORTEURS (miroir de `initialesDe`, côté démo). */
function initiales(name: string): string {
  const OUTILS = new Set(['du', 'de', 'des', 'la', 'le', 'les', 'et', 'aux', 'au']);
  return name.split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w) && !OUTILS.has(w.toLowerCase()))
    .slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

// ---------------------------------------------------------------------------
// Les marques dessinées
// ---------------------------------------------------------------------------

/** Boutique de raquettes : tuile pleine + raquette ajourée, signature sans-serif moderne. */
function raquettesEtCo(c: string): string {
  // ⚠️ La raquette est PENCHÉE et son manche est long. Debout, tête ronde et manche court, elle
  // se lisait comme un repère de carte : c'est l'inclinaison et la proportion tête/manche qui
  // font reconnaître une raquette, pas les perforations.
  // ⚠️ Inclinée dans CE sens (horaire) : le manche part vers le bas à GAUCHE et laisse le coin
  // bas-droit à la balle. Dans l'autre sens, les deux se chevauchent.
  const raquette = `<g transform="translate(38,38) rotate(20)">`
    + `<ellipse cx="0" cy="-10" rx="12.5" ry="14" fill="#ffffff"/>`
    // Les perforations sont PERCÉES (remplies de la teinte de la tuile), pas dessinées en clair :
    // sur une tuile sombre, un trou plus clair que la raquette ne se lirait pas comme un trou.
    + `<circle cx="-4.5" cy="-17" r="2" fill="${c}"/><circle cx="4.5" cy="-17" r="2" fill="${c}"/>`
    + `<circle cx="-8" cy="-10" r="2" fill="${c}"/><circle cx="0" cy="-10" r="2" fill="${c}"/>`
    + `<circle cx="8" cy="-10" r="2" fill="${c}"/>`
    + `<circle cx="-4.5" cy="-3" r="2" fill="${c}"/><circle cx="4.5" cy="-3" r="2" fill="${c}"/>`
    + `<rect x="-2.75" y="3" width="5.5" height="14" rx="2.75" fill="#ffffff"/>`
    + `<rect x="-4.5" y="15.5" width="9" height="3.5" rx="1.75" fill="#ffffff"/>`
    + `</g>`;
  return plaque(
    `<rect x="12" y="12" width="56" height="56" rx="17" fill="${c}"/>`
    + raquette
    + `<circle cx="57" cy="57" r="4.5" fill="#ffffff" opacity="0.9"/>`
    + mot({ x: 84, y: 38, size: 21, weight: 800, fill: INK, width: 132, content: 'RAQUETTES' })
    + mot({ x: 84, y: 56, size: 10, weight: 700, fill: c, width: 132, content: '& CO · PADEL SHOP' }),
  );
}

/** Brasserie : sceau circulaire et signature en serif — le registre « maison », pas « boutique ». */
function brasserieDuPort(c: string): string {
  return plaque(
    `<circle cx="44" cy="40" r="30" fill="none" stroke="${c}" stroke-width="1.8" opacity="0.55"/>`
    + `<circle cx="44" cy="40" r="26" fill="${c}"/>`
    // ⚠️ Une CHOPE, anse comprise : le verre tulipe du premier jet (corps effilé sur un pied)
    // se lisait comme un dé à coudre à 32 px. C'est l'anse qui nomme l'objet.
    + `<g transform="translate(42,40)">`
    + `<rect x="-9.5" y="-17" width="19" height="5" rx="2.5" fill="#ffffff"/>`
    + `<path d="M-8 -11.5 L8 -11.5 L6 14 L-6 14 Z" fill="#ffffff"/>`
    + `<path d="M9.5 -5 C16 -5 16 7 9.5 7" fill="none" stroke="#ffffff" stroke-width="3"`
    + ` stroke-linecap="round"/>`
    + `</g>`
    + mot({ x: 88, y: 32, size: 11.5, weight: 700, fill: c, family: SERIF, width: 104, content: 'BRASSERIE' })
    + `<rect x="88" y="38" width="132" height="1.6" fill="${c}" opacity="0.55"/>`
    + mot({ x: 88, y: 61, size: 26, weight: 700, fill: INK, family: SERIF, width: 132, content: 'DU PORT' }),
  );
}

/** Kinésithérapie : croix de soin gravée d'un tracé de pouls, signature en deux encres. */
function kineDuSport(c: string): string {
  return plaque(
    `<rect x="31.5" y="13" width="17" height="54" rx="5.5" fill="${c}"/>`
    + `<rect x="13" y="31.5" width="54" height="17" rx="5.5" fill="${c}"/>`
    // Le tracé reste DANS la barre horizontale : hors de la croix il serait blanc sur blanc.
    + `<polyline points="16,40 25,40 30,34.5 36,45.5 41,36 46,40 64,40" fill="none"`
    + ` stroke="#ffffff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`
    + mot({ x: 82, y: 42, size: 22, weight: 800, fill: c, width: 50, content: 'KINÉ' })
    + mot({ x: 137, y: 42, size: 22, weight: 400, fill: INK, width: 84, content: 'DU SPORT' })
    + mot({ x: 82, y: 58, size: 9, weight: 700, fill: INK, width: 100, content: 'SOINS · PRÉVENTION' }),
  );
}

/**
 * Repli : monogramme + nom. Sert à tout partenaire hors catalogue.
 * ⚠️ La largeur de la signature suit le NOMBRE DE CARACTÈRES, plafonnée : imposer 146 px à un
 * nom de quatre lettres l'étirerait en accordéon (`lengthAdjust` étire les glyphes).
 */
function monogramme(name: string, c: string): string {
  const texte = name.toUpperCase();
  const largeur = Math.min(146, texte.length * 13);
  return plaque(
    `<rect x="12" y="14" width="52" height="52" rx="14" fill="${c}"/>`
    + `<text x="38" y="41" font-family="${SANS}" font-size="23" font-weight="800" fill="#ffffff"`
    + ` text-anchor="middle" dominant-baseline="central">${escapeXml(initiales(name))}</text>`
    + mot({ x: 78, y: 47, size: 19, weight: 800, fill: INK, width: largeur, content: texte }),
  );
}

/**
 * Catalogue des marques dessinées, par nom de partenaire.
 * ⚠️ Renommer un partenaire du décor sans toucher cette table le fait retomber EN SILENCE sur
 * le monogramme — d'où la garde de `sponsorLogos.test.ts`, qui exige une marque pour chaque
 * entrée de `SPONSORS`.
 */
const MARQUES: Record<string, (brand: string) => string> = {
  'raquettes-co': raquettesEtCo,
  'brasserie-du-port': brasserieDuPort,
  'kine-du-sport': kineDuSport,
};

/**
 * Les partenaires du décor de démonstration — nom, teinte de marque, offre membres.
 *
 * ⚠️ Ils vivent ICI, avec leurs marques, et non dans `prospectDemo/populate.ts` : c'est la
 * seule façon pour le seed de dev de poser les mêmes partenaires sans importer tout le moteur
 * de démonstration (qui tire `match.service`, les plans d'historique et d'occupation…).
 * ⚠️ Chaque nom doit avoir sa marque dans `MARQUES` — un renommage isolé retomberait EN
 * SILENCE sur le monogramme de repli (garde dans `__tests__/sponsorLogos.test.ts`).
 */
export const SPONSORS: Array<{ name: string; color: string; offerText: string; offerCode: string }> = [
  { name: 'Raquettes & Co', color: '#096aca', offerText: '−10 % sur les raquettes en boutique', offerCode: 'CLUBDEMO10' },
  { name: 'Brasserie du Port', color: '#be3e1e', offerText: 'Une boisson offerte après le match', offerCode: 'APRESMATCH' },
  { name: 'Kiné du Sport', color: '#007a3d', offerText: 'Bilan postural offert aux membres', offerCode: 'BILANOFFERT' },
];

/** Le SVG de la marque d'un partenaire — sa marque dessinée, ou un monogramme à défaut. */
export function sponsorLogoSvg(name: string, brandColor: string): string {
  const dessin = MARQUES[cle(name)];
  return dessin ? dessin(brandColor) : monogramme(name, brandColor);
}

/** Ce partenaire a-t-il une marque dessinée ? (lu par la garde de test, pas par le décor.) */
export function hasDrawnMark(name: string): boolean {
  return cle(name) in MARQUES;
}

/**
 * Écrit la marque dans le volume d'uploads et rend son URL.
 *
 * ⚠️ **Le nom de fichier porte l'empreinte du DESSIN**, et c'est un invariant, pas une
 * coquetterie : `/uploads` est servi en `max-age=365d, immutable` (app.ts). À nom de fichier
 * constant, retoucher une marque ne changerait RIEN chez qui l'a déjà vue — pas même après un
 * rechargement, `immutable` dispensant le navigateur de revalider — pendant un an. Même
 * mécanique que le `cardVersion` des cartes de partage, et même raison : l'URL est la seule
 * chose qu'un cache regarde. Un dessin inchangé rend la même empreinte, donc le décor rejoué
 * chaque nuit n'invente pas d'URL nouvelle.
 *
 * ⚠️ Le reste du nom est DÉRIVÉ du nom du partenaire, jamais passé par l'appelant : les deux
 * seeds écrivent le même décor, et deux normalisations différentes laisseraient des fichiers
 * orphelins au lieu de réécrire les mêmes.
 *
 * ⚠️ `UPLOADS_DIR` est relu À CHAQUE APPEL, jamais figé au chargement du module comme dans
 * `utils/uploads.ts` : les suites qui écrivent dans un `tmpdir` posent la variable dans un
 * `beforeAll`, donc après l'import.
 */
export function ecrireLogoSponsor(name: string, brandColor: string): string {
  const svg = sponsorLogoSvg(name, brandColor);
  const base = `demo-${cle(name)}`;
  const empreinte = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 8);
  const fichier = `${base}-${empreinte}.svg`;
  const dir = path.join(process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads'), 'sponsors');
  fs.mkdirSync(dir, { recursive: true });
  // Les versions précédentes de CE partenaire s'en vont : sans ça, chaque retouche de marque
  // laisserait un fichier mort par partenaire et par démo. L'ancien nom sans empreinte est
  // balayé au passage. Le motif est ancré (`-` + 8 hexa) pour qu'un partenaire dont le slug
  // préfixe celui d'un autre n'emporte pas les fichiers du voisin.
  const perimes = new RegExp(`^${base}(-[0-9a-f]{8})?\\.svg$`);
  for (const f of fs.readdirSync(dir)) {
    if (f !== fichier && perimes.test(f)) fs.rmSync(path.join(dir, f), { force: true });
  }
  fs.writeFileSync(path.join(dir, fichier), svg, 'utf8');
  return `/uploads/sponsors/${fichier}`;
}
