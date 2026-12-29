/**
 * Jeu d'annonces de démonstration partagé par seed.ts (dev) et seed-prod-demo.ts (prod démo).
 * Six annonces qui exercent six des sept apparences du kiosque (affiche en héros / billet daté /
 * couverture générée) — voir docs/superpowers/specs/2026-08-03-annonces-canon-seed-design.md. Un
 * 7e item existait (couverture motif « stripes ») mais a été retiré : voir la note au-dessus de
 * `dayIso` — le kiosque ne rend jamais plus de 6 diapos.
 */
import fs from 'fs';
import path from 'path';
import { DateTime } from 'luxon';
import type { Prisma } from '@prisma/client';
import { ANNOUNCEMENTS_DIR } from './uploads';
import { clubAppUrl } from '../email/links';

const TZ = 'Europe/Paris';

/** Échappe les cinq caractères XML spéciaux — un `&` nu rend un SVG invalide (déjà vu sur un logo partenaire). */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Miroir de frontend/lib/theme/theme.ts `relativeLuminance` — le backend n'importe pas le frontend. */
export function relativeLuminance(hex: string): number {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Assombrit un hex par paliers de 5 % jusqu'à passer sous `maxLum` — l'encre blanche du poster
 * (jamais dynamique, contrairement à `inkOn`) doit rester la plus lisible des deux quelle que
 * soit la teinte du club. Miroir du seuil `INK_CROSSOVER` (0,185) de frontend/lib/theme.ts.
 */
export function darkenUntilLuminance(hex: string, maxLum: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const channel = (shift: number, factor: number) =>
    Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * factor)));
  let factor = 1;
  let out = hex;
  while (relativeLuminance(out) > maxLum && factor > 0.05) {
    factor -= 0.05;
    out = `#${((1 << 24) | (channel(16, factor) << 16) | (channel(8, factor) << 8) | channel(0, factor)).toString(16).slice(1)}`;
  }
  return out;
}

export type PosterFormat = 'A4' | 'paysage';
export type PosterMotif = 'bracket' | 'grid';

const POSTER_SIZE: Record<PosterFormat, { w: number; h: number }> = {
  A4: { w: 1000, h: 1414 },
  paysage: { w: 1600, h: 900 },
};

export interface PosterSpec {
  format: PosterFormat;
  motif: PosterMotif;
  baseColor: string;
  kicker: string;
  lignes: string[];
  date?: { jour: string; mois: string };
  pied?: string;
}

/** Motif de fond en traits/points blancs, léger écho du motif de couverture générée du kiosque
 *  (`frontend/components/clubhouse/AnnouncementCover.tsx`) — l'affiche et son repli parlent
 *  la même langue graphique. Proportions relatives à w/h, pas de coordonnées mesurées. */
function motifOverlay(motif: PosterMotif, w: number, h: number): string {
  if (motif === 'grid') {
    const cols = Math.ceil(w / 140) + 1;
    const rows = Math.ceil(h / 140) + 1;
    const dots: string[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        dots.push(`<circle cx="${40 + c * 140}" cy="${40 + r * 140}" r="6" fill="#fff" fill-opacity="0.16"/>`);
      }
    }
    return dots.join('');
  }
  const paths = [
    `M${w * 0.08} ${h * 0.14} H${w * 0.22} V${h * 0.20} H${w * 0.36}`,
    `M${w * 0.08} ${h * 0.26} H${w * 0.22} V${h * 0.20}`,
    `M${w * 0.08} ${h * 0.72} H${w * 0.22} V${h * 0.78} H${w * 0.36}`,
    `M${w * 0.08} ${h * 0.84} H${w * 0.22} V${h * 0.78}`,
    `M${w * 0.36} ${h * 0.20} H${w * 0.50} V${h * 0.49} H${w * 0.64}`,
    `M${w * 0.36} ${h * 0.78} H${w * 0.50} V${h * 0.49}`,
  ];
  return `<g fill="none" stroke="#fff" stroke-opacity="0.16" stroke-width="6" stroke-linecap="round">`
    + paths.map((d) => `<path d="${d}"/>`).join('') + `</g>`;
}

/**
 * L'affiche complète : fond en dégradé de la teinte de la nature, motif en traits blancs,
 * kicker/pied en polices système (pas de webfont possible dans un SVG isolé rendu en `<img>`),
 * date optionnelle en gros chiffres. Tout le texte reste au-dessus de 0,75×h : le voile du
 * kiosque (`linear-gradient(...0.74 90%)`) assombrit le quart bas de la diapo.
 *
 * ⚠️ `spec.lignes` (le titre de l'annonce) n'est PAS rendu ici, volontairement : `KioskSlide`
 * affiche déjà le titre de l'annonce en HTML par-dessus l'affiche (`textCol`, pour tout
 * traitement hors billet). Le graver aussi dans le SVG produisait un doublon visible — surtout
 * en mobile, où l'espace resserre les deux blocs de texte l'un sur l'autre (trouvé à la
 * vérification visuelle finale, corrigé 2026-08-03). Le champ reste dans `PosterSpec` (repris
 * par le jeu de données) pour ne pas propager ce changement aux appelants — juste inerte ici.
 */
export function buildPosterSvg(spec: PosterSpec): string {
  const { w, h } = POSTER_SIZE[spec.format];
  // Fond assombri à deux paliers (0,24 en haut, 0,12 en bas) : suffisant pour le texte BLANC GRAS
  // de grande taille utilisé ici (~3,68:1 minimum au palier le plus clair), mais ce n'est PAS la
  // garantie AA générale (≤0,185) que `darkenUntilLuminance` promet en isolation — ne pas réutiliser
  // ces seuils pour du texte fin ou petit.
  const fondHaut = darkenUntilLuminance(spec.baseColor, 0.24);
  const fondBas = darkenUntilLuminance(spec.baseColor, 0.12);
  const kicker = `<text x="${w * 0.09}" y="${h * 0.10}" font-family="Arial,Helvetica,sans-serif" font-size="${Math.round(h * 0.024)}" font-weight="700" letter-spacing="3" fill="#fff" fill-opacity="0.8">${escapeXml(spec.kicker.toUpperCase())}</text>`;
  const dateBlock = spec.date ? (
    `<text x="${w * 0.09}" y="${h * 0.55}" font-family="Consolas,Menlo,monospace" font-size="${Math.round(h * 0.11)}" font-weight="700" fill="#fff">${escapeXml(spec.date.jour)}</text>`
    + `<text x="${w * 0.09}" y="${h * 0.61}" font-family="Arial,Helvetica,sans-serif" font-size="${Math.round(h * 0.032)}" letter-spacing="4" fill="#fff" fill-opacity="0.86">${escapeXml(spec.date.mois.toUpperCase())}</text>`
  ) : '';
  const pied = spec.pied
    ? `<text x="${w * 0.09}" y="${h * 0.68}" font-family="Arial,Helvetica,sans-serif" font-size="${Math.round(h * 0.028)}" fill="#fff" fill-opacity="0.86">${escapeXml(spec.pied)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="${fondHaut}"/><stop offset="1" stop-color="${fondBas}"/>`
    + `</linearGradient></defs>`
    + `<rect width="${w}" height="${h}" fill="url(#g)"/>`
    + motifOverlay(spec.motif, w, h) + kicker + dateBlock + pied
    + `</svg>`;
}

/** Écrit l'affiche dans `dir` (le vrai `ANNOUNCEMENTS_DIR` en usage réel, un tmpdir en test)
 *  et renvoie le chemin PUBLIC — toujours `/uploads/announcements/...`, indépendant de `dir`. */
export function writePosterFile(dir: string, fileName: string, spec: PosterSpec): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, fileName), buildPosterSvg(spec), 'utf8');
  return `/uploads/announcements/${fileName}`;
}

export type AnnouncementKind = 'INFO' | 'OFFER' | 'TOURNAMENT' | 'EVENT';

// Miroir de frontend/lib/theme/theme.ts ACCENTS.{coral,apricot} — cosmétique seulement, aucune règle
// métier n'en dépend (le backend n'importe pas le frontend).
const CORAL = '#ff7a4d';
const APRICOT = '#ef9f6a';

/** Miroir de frontend/lib/club/announcementCover.ts MOTIF_BY_KIND, réduit à bracket/grid : seuls
 *  TOURNAMENT et EVENT portent un poster dans ce jeu (cf. ANNOUNCEMENT_SEED_ITEMS). */
function posterMotifFor(kind: AnnouncementKind): PosterMotif {
  return kind === 'TOURNAMENT' ? 'bracket' : 'grid';
}

function tintFor(kind: AnnouncementKind, accentColor: string): string {
  if (kind === 'OFFER') return CORAL;
  if (kind === 'EVENT') return APRICOT;
  return accentColor; // TOURNAMENT, INFO
}

export interface AnnouncementSeedItem {
  title: string;
  body: string;
  kind: AnnouncementKind;
  pinned?: boolean;
  /** Chemin relatif combiné à `clubAppUrl(slug, ...)` — jamais une URL externe inventée. */
  linkPath?: string;
  eventAtDays?: number;
  validUntilDays?: number;
  poster?: { format: PosterFormat; kicker: string; lignes: string[]; pied?: string; showDate?: boolean };
}

/**
 * Six annonces, six apparences — voir le tableau de
 * docs/superpowers/specs/2026-08-03-annonces-canon-seed-design.md §1 (le 7e item du tableau
 * d'origine, une couverture « stripes », a été retiré — cf. note ci-dessous).
 */
export const OFF_PEAK_TITLE = 'Les heures creuses, moins chères';

/** Corps de l'annonce des heures creuses, aux prix DU club (repli : ceux du club de dev). */
export function offPeakBody(price = 25, offPeakPrice = 20): string {
  const eur = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} €`;
  return `Aux heures creuses, le terrain passe de ${eur(price)} à ${eur(offPeakPrice)}. Rien à faire, le tarif s'applique tout seul à la réservation.`;
}

// ⚠️ CHAQUE annonce datée (tournoi, event) reprend une épreuve qui EXISTE dans le décor du club
// vitrine, même nom et même jour (`TOURNAMENTS_VITRINE`, `EVENTS_VITRINE` de prospectDemo/populate,
// gardé par `announcementsMatchDecor.test.ts`). Constat du 2026-12-04 sur la prod : l'accueil
// mettait en avant un « Open du club P250 », une « Soirée mix & match », un « Stage jeunes »…
// qu'aucune liste ne contenait — le prospect cliquait et ne trouvait rien.
export const ANNOUNCEMENT_SEED_ITEMS: AnnouncementSeedItem[] = [
  {
    title: 'Tournoi Dames — P100',
    body: 'Huit binômes, un tableau à la journée. Il reste des places : inscription par binôme.',
    kind: 'TOURNAMENT', pinned: true, linkPath: '/tournois',
    eventAtDays: 13, validUntilDays: 12,
    poster: { format: 'A4', kicker: 'Tournoi', lignes: ['Tournoi', 'Dames'], pied: 'P100 · 8 binômes', showDate: true },
  },
  {
    // ⚠️ Le corps est RÉÉCRIT avec les prix du club (`offPeakBody`) : écrit en dur à « 25 € → 20 € »,
    // il était faux sur toutes les démos de prospect (et « avant midi » ne correspond à aucune
    // plage creuse réellement posée).
    title: OFF_PEAK_TITLE,
    body: "Aux heures creuses, le terrain passe de 25 € à 20 €. Rien à faire, le tarif s'applique tout seul à la réservation.",
    // ⚠️ Vers la grille, pas vers /offres : le prix d'heure creuse se lit sur la grille, la page
    // des offres ne montre que les abonnements et les cartes.
    kind: 'OFFER', linkPath: '/reserver', validUntilDays: 21,
  },
  {
    title: 'Soirée du club',
    body: 'Barbecue, remise des trophées de la saison et tirage au sort des binômes du prochain tournoi interne. Gratuit, inscription obligatoire.',
    kind: 'EVENT', linkPath: '/events', eventAtDays: 16,
    poster: { format: 'paysage', kicker: 'Soirée du club', lignes: ['Soirée', 'du club'], pied: 'Barbecue · remise des trophées' },
  },
  {
    title: 'Stage perfectionnement — la volée haute',
    body: 'Deux heures avec le moniteur du club sur la volée haute et la sortie de vitre. Huit places.',
    kind: 'EVENT', linkPath: '/events', eventAtDays: 9,
  },
  {
    title: 'Mixte P50',
    body: 'Un tournoi mixte ouvert à tous les niveaux, douze binômes. Le tableau se compose au poids de paire.',
    kind: 'TOURNAMENT', linkPath: '/tournois', eventAtDays: 20,
  },
  {
    // ⚠️ Rien qui dépende du NOMBRE de terrains : « Les terrains 6 et 7 ouvrent » s'affichait sur
    // une démo de 5 terrains et sur un club de 8 pistes pas encore ouvert (audit du 2026-12-02).
    title: 'Nouvel éclairage sur les terrains',
    body: 'Les terrains passent à l’éclairage LED : on y voit comme en plein jour, même le soir.',
    kind: 'INFO',
  },
];

/** Titres des annonces du décor — seules effacées au rejeu. Garde l'ancien titre des heures
 *  creuses, pour que les démos déjà semées ne le gardent pas en double. */
const SEED_TITLES = [
  ...ANNOUNCEMENT_SEED_ITEMS.map((i) => i.title),
  'Les créneaux du matin à −20 %', 'Deux terrains couverts de plus', 'Tournoi mixte de fin de mois',
  // Titres d'avant le 2026-12-04 (annonces qui ne pointaient vers rien du décor).
  'Open du club — P250, tableau de 16', 'Soirée mix & match', 'Stage jeunes des vacances', 'Tournoi mixte P100',
];
// Un 7e item (« Carte 10 parties, la 10ᵉ offerte », OFFER/couverture stripes, sans poster) a existé
// puis a été retiré (2026-08-03) : le kiosque plafonne à 6 diapos (`kiosqueSlides()` dans
// frontend/lib/club/clubhouse.ts, `.slice(0, 6)`, pré-existant, hors périmètre de ce module). Il ne se
// serait donc jamais affiché dans le kiosque réel — trouvé en vérification visuelle. Décision
// d'Emil : retirer l'item plutôt que relever le plafond ou réordonner ; le motif « stripes » n'est
// plus démontré par ce jeu de données, assumé.

function dayIso(days: number): string {
  return DateTime.now().setZone(TZ).plus({ days }).toFormat('yyyy-LL-dd');
}
/** Midi UTC — même convention que `parseEventAt` du service (le jour civil ne glisse pas). */
const eventAtDate = (days: number): Date => new Date(`${dayIso(days)}T12:00:00.000Z`);
/** Fin de journée UTC — même convention que `parseValidUntil` du service. */
const validUntilDate = (days: number): Date => new Date(`${dayIso(days)}T23:59:59.999Z`);

/** Jour/mois abrégés en français, dérivés du MÊME décalage que l'`eventAt` réel — la date
 *  imprimée sur l'affiche ne peut donc jamais diverger de celle stockée en base. */
function stubParts(days: number): { jour: string; mois: string } {
  const dt = DateTime.now().setZone(TZ).plus({ days });
  return { jour: dt.toFormat('d'), mois: dt.setLocale('fr').toFormat('LLL').replace('.', '') };
}

/**
 * Sous-ensemble structurel de `PrismaClient` réellement utilisé par `seedAnnouncements` —
 * juste assez pour que le compilateur attrape un `data`/`where` mal formé, sans forcer les
 * tests à construire un vrai `PrismaClient` (le faux objet `{ announcement: { deleteMany,
 * create } }` des tests le satisfait tel quel).
 */
export interface AnnouncementSeedPrisma {
  announcement: {
    deleteMany(args: { where: { clubId: string; title: { in: string[] } } }): Promise<unknown>;
    create(args: { data: Prisma.AnnouncementUncheckedCreateInput }): Promise<unknown>;
  };
}

/**
 * Efface puis recrée les 6 annonces de démonstration d'un club.
 * `postersDir` par défaut = le vrai dossier d'upload ; un test passe un tmpdir pour ne jamais
 * écrire dans le dépôt.
 */
export async function seedAnnouncements(
  prisma: AnnouncementSeedPrisma,
  club: { id: string; slug: string; accentColor: string; price?: number; offPeakPrice?: number },
  postersDir: string = ANNOUNCEMENTS_DIR,
): Promise<number> {
  // ⚠️ N'efface QUE les annonces du décor (par leur titre), jamais celles posées à la main ou
  // par un script de démo : la remise à neuf de 3 h rejoue ce seed, et un `deleteMany` sur tout
  // le club emportait chaque nuit les affiches propres à une démo (Club Exemple).
  await prisma.announcement.deleteMany({ where: { clubId: club.id, title: { in: SEED_TITLES } } });
  for (let i = 0; i < ANNOUNCEMENT_SEED_ITEMS.length; i++) {
    const base = ANNOUNCEMENT_SEED_ITEMS[i];
    const item = base.title === OFF_PEAK_TITLE ? { ...base, body: offPeakBody(club.price, club.offPeakPrice) } : base;
    let imageUrl: string | null = null;
    if (item.poster) {
      imageUrl = writePosterFile(postersDir, `demo-${club.slug}-${i}.svg`, {
        format: item.poster.format,
        motif: posterMotifFor(item.kind),
        baseColor: tintFor(item.kind, club.accentColor),
        kicker: item.poster.kicker,
        lignes: item.poster.lignes,
        pied: item.poster.pied,
        date: item.poster.showDate && item.eventAtDays !== undefined ? stubParts(item.eventAtDays) : undefined,
      });
    }
    await prisma.announcement.create({
      data: {
        clubId: club.id, title: item.title, body: item.body, kind: item.kind,
        pinned: item.pinned ?? false, sortOrder: i, isPublished: true,
        linkUrl: item.linkPath ? clubAppUrl(club.slug, item.linkPath) : null,
        imageUrl,
        eventAt: item.eventAtDays !== undefined ? eventAtDate(item.eventAtDays) : null,
        validUntil: item.validUntilDays !== undefined ? validUntilDate(item.validUntilDays) : null,
      },
    });
  }
  return ANNOUNCEMENT_SEED_ITEMS.length;
}
