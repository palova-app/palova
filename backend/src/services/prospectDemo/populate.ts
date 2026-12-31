/**
 * Moteur de peuplement d'un club de DÉMONSTRATION.
 *
 * Extrait de `prisma/seed-prod-demo.ts` le 2026-08-09 pour être appelé par DEUX chemins :
 *  1. le script d'écosystème, qui monte six clubs codés en dur avant une présentation ;
 *  2. le service de démonstrations par prospect, qui en monte un à l'enseigne d'un club
 *     démarché, depuis l'écran de prospection.
 *
 * ⚠️ Toute règle ajoutée ici vaut pour les deux — c'est le but. Deux copies dériveraient, et
 * ce sont des critères de purge : une divergence laisse du contenu que rien ne retrouve.
 *
 * ⚠️ Toutes les dates sont RELATIVES à l'instant d'exécution et calculées en heure de PARIS
 * (la VM de production tourne en UTC : un `setHours(18)` y produirait un créneau à 20 h côté
 * club). Rejouer suffit à remettre tout l'écosystème en avant.
 */
import { PrismaClient, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as fs from 'fs';
import * as path from 'path';
import { DateTime } from 'luxon';
import { seedDefaultOffers, seedDefaultSubscriptionPlans, DEFAULT_OFF_PEAK_HOURS } from '../../utils/seedOffers';
import { seedSports } from '../../utils/seedSports';
import { seedAnnouncements } from '../../utils/announcementSeed';
import { DEMO_EMAIL_DOMAIN, DEMO_PHOTO_PREFIX, DEMO_SEED_MARKER } from './markers';
import { ProspectDemoDefinition } from './definition';
import { LEGAL_VERSIONS } from '../../content/legalVersions';
import { randomUUID } from 'crypto';
import { planHistory, levelTrail, withGuests, OWNER_SLOT } from './historyPlan';
import { planBackfill, lapsedMembers, memberSinceDaysAgo } from './backfillPlan';
// ⚠️ La fenêtre de confirmation vient du service, jamais recopiée : ce fichier portait un
// `72 * 3600 * 1000` en dur, et une dérive y serait MUETTE (les matchs « à confirmer » du
// décor se valideraient au premier tick du cron, la carte s'éteindrait sans explication).
import { CONFIRM_WINDOW_HOURS } from '../match/match.service';
import { planOccupancy } from './occupancyPlan';
import { planSocial, socialRows } from './socialPlan';
// Les logos partenaires ne sont PAS des pastilles d'initiales (contrairement au logo de secours
// d'un club) : chaque partenaire du décor a sa marque dessinée. La liste vit là-bas AVEC ses
// marques, pour que le seed de dev pose les mêmes sans importer ce moteur.
import { SPONSORS, ecrireLogoSponsor } from '../../utils/sponsorLogos';

export const DEMO_TZ = 'Europe/Paris';
const DURATION_MIN = 90;
/** Amplitude d'ouverture des terrains du décor — posée sur `Resource` et lue par le plan
 *  d'occupation, qui doit énumérer exactement les mêmes départs que la grille affichée. */
const OPEN_HOUR = 8;
const CLOSE_HOUR = 22;

/** Intervalles déjà occupés, par terrain — le décor pose ses parties AVANT sa grille. */
type Busy = Map<string, Array<[number, number]>>;

/** Ce terrain est-il déjà pris sur cet intervalle ? (bornes exclusives : adjacent = libre) */
function chevauche(busy: Busy, resourceId: string, start: Date, end: Date): boolean {
  const a = start.getTime(); const b = end.getTime();
  return (busy.get(resourceId) ?? []).some(([s, e]) => a < e && s < b);
}

function marquer(busy: Busy, resourceId: string, start: Date, end: Date): void {
  const list = busy.get(resourceId) ?? [];
  list.push([start.getTime(), end.getTime()]);
  busy.set(resourceId, list);
}

type Sex = 'MALE' | 'FEMALE';
type PlayingSide = 'LEFT' | 'RIGHT' | 'BOTH';
export type Gender = 'MEN' | 'WOMEN' | 'MIXED';

export interface TournamentTemplate {
  name: string; category: string; gender: Gender; status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
  startInDays: number; maxTeams: number; confirmed: number; wait: number; fee: number;
}

// ---------------------------------------------------------------------------
// Gabarits du décor
// ---------------------------------------------------------------------------

/** Réglages de COMPTE communs à tous les joueurs du décor (gérant compris) — étalés dans le
 *  `create:` ET le `update:` de chaque upsert, pour qu'un rejeu répare une base déjà semée.
 *  ⚠️ `showInLeaderboard` est un opt-in, faux par défaut sur `User` : un vrai joueur choisit d'y
 *  figurer, un compte fictif n'a personne pour cocher la case. Sans lui, les TROIS portes du
 *  classement (section du Club-house, carte en pied de /parties, tuile « Ma place » du profil)
 *  s'ouvrent sur « Aucun joueur classé » — alors que le décor a de quoi remplir la page. Les deux
 *  autres verrous du classement (`MIN_RANKED_MATCHES`, `MIN_DISTINCT_OPPONENTS`) sont, eux, déjà
 *  franchis par le bloc d'historique. Le STAFF non joueur en est volontairement exclu : sans
 *  `PlayerRating`, le poser n'aurait aucun effet et brouillerait l'intention. */
export const DEMO_PLAYER_ACCOUNT = { emailVerified: true, showInLeaderboard: true } as const;

/** Côté de jeu déclaré des membres fictifs — sans lui, tous les mini-terrains de la démo restent
 *  placés par ordre d'arrivée et le placement automatique est strictement invisible sur la
 *  surface qu'un club regarde AVANT de signer.
 *  ⚠️ DÉTERMINISTE, jamais tiré au sort : le décor est REJOUÉ chaque nuit et ne doit pas changer
 *  de forme d'une visite à l'autre.
 *  ⚠️ Les TROIS valeurs sont représentées — une démo sans « peu importe » cacherait ce cas. */
export const DEMO_SIDES = ['LEFT', 'RIGHT', 'LEFT', 'RIGHT', 'BOTH'] as const;
export function demoPlayingSide(index: number): PlayingSide {
  const n = DEMO_SIDES.length;
  return DEMO_SIDES[((index % n) + n) % n];
}

/** Niveau du gérant ET du joueur vitrine : les deux comptes qu'on ouvre pendant une démonstration
 *  sont ramenés au milieu de l'échelle, la formule de répartition les plaçant au plancher. */
export const OWNER_LEVEL = 5;
/** Niveau de départ d'un compte invité, au milieu de la grille. */
export const GUEST_LEVEL = 4;

/** Contexte des `LegalAcceptance` posées sur les comptes du décor — il DIT que ce sont des
 *  comptes semés, et permet de les reprendre à chaque rejeu sans toucher à une vraie acceptation. */
export const DEMO_LEGAL_CONTEXT = 'demo_seed';

const MALE_FIRST = ['Lucas', 'Hugo', 'Louis', 'Gabriel', 'Jules', 'Adam', 'Arthur', 'Nathan', 'Léo', 'Thomas', 'Maxime', 'Antoine', 'Paul', 'Nicolas', 'Pierre', 'Alexandre', 'Victor', 'Théo', 'Romain', 'Julien', 'Mathis', 'Enzo', 'Quentin', 'Florian', 'Raphaël', 'Ethan', 'Noah', 'Sacha', 'Tom', 'Clément', 'Baptiste', 'Valentin', 'Mathieu', 'Damien', 'Sébastien', 'Guillaume'];
const FEMALE_FIRST = ['Emma', 'Jade', 'Louise', 'Alice', 'Chloé', 'Lina', 'Léa', 'Manon', 'Camille', 'Sarah', 'Inès', 'Juliette', 'Charlotte', 'Clara', 'Anaïs', 'Marie', 'Julie', 'Laura', 'Pauline', 'Sophie', 'Eva', 'Zoé', 'Lola', 'Nina', 'Lucie', 'Margaux', 'Océane', 'Élise', 'Céline', 'Aurélie', 'Mélanie', 'Justine', 'Amandine', 'Mathilde', 'Élodie', 'Caroline'];
const LAST = ['Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'David', 'Bertrand', 'Roux', 'Vincent', 'Fournier', 'Morel', 'Girard', 'André', 'Mercier', 'Blanc', 'Guérin', 'Boyer', 'Garnier', 'Chevalier', 'François', 'Legrand', 'Gauthier', 'Perrin', 'Robin', 'Clément', 'Morin', 'Henry'];

/** Gabarits de tournois d'un club vitrine — couvrent tous les états visibles à l'écran.
 *  ⚠️ Chaque ligne doit passer `tournamentFits` avec 44 hommes / 44 femmes : un gabarit trop
 *  gros produit un tableau tronqué en silence (test de garde dans populate.test.ts). */
// ⚠️ AUCUN nom de SAISON, de JOUR ni d'HEURE ici (« Mêlée du mardi midi » tombait un jeudi,
// « Nocturne Messieurs » à 9 h — audit du 2026-12-02 ; test de garde dans populate.test.ts). Les dates sont relatives à l'instant du seed : « Open d'automne »
// tombait le 21 juillet et « Trophée d'hiver » neuf jours avant la démonstration — une
// incohérence que le gérant démarché lit sur sa propre page Events, en premier.
export const TOURNAMENTS_VITRINE: TournamentTemplate[] = [
  // Passés — l'historique du club, ce qui prouve qu'il tourne depuis un moment.
  { name: 'Trophée du club', category: 'P25', gender: 'WOMEN', status: 'PUBLISHED', startInDays: -9, maxTeams: 8, confirmed: 8, wait: 0, fee: 15 },
  { name: 'Grand Open du club', category: 'P250', gender: 'MEN', status: 'PUBLISHED', startInDays: -21, maxTeams: 12, confirmed: 12, wait: 0, fee: 30 },
  { name: 'Mixte du club', category: 'P100', gender: 'MIXED', status: 'PUBLISHED', startInDays: -34, maxTeams: 12, confirmed: 11, wait: 0, fee: 25 },
  { name: 'Challenge Messieurs', category: 'P100', gender: 'MEN', status: 'PUBLISHED', startInDays: -48, maxTeams: 12, confirmed: 12, wait: 0, fee: 22 },
  { name: 'Tournoi des familles', category: 'P25', gender: 'MIXED', status: 'PUBLISHED', startInDays: -62, maxTeams: 8, confirmed: 8, wait: 0, fee: 12 },
  { name: 'Open Dames', category: 'P250', gender: 'WOMEN', status: 'PUBLISHED', startInDays: -75, maxTeams: 12, confirmed: 10, wait: 0, fee: 28 },
  // Clôture imminente (J+2) — la carte « les inscriptions ferment bientôt ».
  { name: 'Tournoi interne du club', category: 'P25', gender: 'MIXED', status: 'PUBLISHED', startInDays: 2, maxTeams: 12, confirmed: 10, wait: 0, fee: 12 },
  // À venir, échelonnés — complet + liste d'attente, à moitié rempli, presque vide.
  { name: 'Open Messieurs', category: 'P250', gender: 'MEN', status: 'PUBLISHED', startInDays: 6, maxTeams: 16, confirmed: 16, wait: 3, fee: 30 },
  { name: 'Tournoi Dames', category: 'P100', gender: 'WOMEN', status: 'PUBLISHED', startInDays: 13, maxTeams: 8, confirmed: 6, wait: 0, fee: 25 },
  // Annulé — l'état qu'aucune carte du décor ne montrait, et celui que le club craint le plus.
  { name: 'Open du club P100', category: 'P100', gender: 'MEN', status: 'CANCELLED', startInDays: 17, maxTeams: 12, confirmed: 9, wait: 0, fee: 25 },
  { name: 'Mixte P50', category: 'P50', gender: 'MIXED', status: 'PUBLISHED', startInDays: 20, maxTeams: 12, confirmed: 9, wait: 2, fee: 20 },
  { name: 'Coupe Messieurs', category: 'P100', gender: 'MEN', status: 'PUBLISHED', startInDays: 27, maxTeams: 12, confirmed: 12, wait: 2, fee: 22 },
  { name: 'Grand Prix du club', category: 'P500', gender: 'MEN', status: 'PUBLISHED', startInDays: 34, maxTeams: 16, confirmed: 7, wait: 0, fee: 45 },
  { name: 'Coupe des Dames', category: 'P500', gender: 'WOMEN', status: 'PUBLISHED', startInDays: 41, maxTeams: 12, confirmed: 4, wait: 0, fee: 40 },
  // Brouillon — l'état « pas encore publié », visible du seul back-office.
  { name: 'Mixte de clôture', category: 'P100', gender: 'MIXED', status: 'DRAFT', startInDays: 48, maxTeams: 12, confirmed: 0, wait: 0, fee: 30 },
  { name: 'Mixte des habitués', category: 'P100', gender: 'MIXED', status: 'PUBLISHED', startInDays: 52, maxTeams: 16, confirmed: 14, wait: 1, fee: 25 },
  { name: 'Open Jeunes', category: 'P25', gender: 'MIXED', status: 'PUBLISHED', startInDays: 59, maxTeams: 12, confirmed: 8, wait: 0, fee: 10 },
  { name: 'Master 1000 du club', category: 'P1000', gender: 'MEN', status: 'PUBLISHED', startInDays: 70, maxTeams: 16, confirmed: 3, wait: 0, fee: 60 },
  { name: 'Championnat du club — Dames', category: 'P250', gender: 'WOMEN', status: 'PUBLISHED', startInDays: 81, maxTeams: 12, confirmed: 6, wait: 0, fee: 30 },
  { name: 'Master 1000 Dames', category: 'P1000', gender: 'WOMEN', status: 'PUBLISHED', startInDays: 90, maxTeams: 16, confirmed: 2, wait: 0, fee: 60 },
];

/**
 * Ce gabarit tient-il dans l'effectif ?
 *
 * ⚠️ `nextPair` ne réutilise personne dans un même tournoi : un tableau MESSIEURS de N binômes
 * consomme 2N hommes DISTINCTS. Quand le vivier manque, la boucle d'inscription sort sans une
 * ligne de journal et le tournoi s'affiche à moitié rempli — constaté sur les démonstrations
 * par prospect, qui recevaient les gabarits du club vitrine avec 36 membres au lieu de 88.
 */
export function tournamentFits(
  g: { gender: Gender; confirmed: number; wait: number },
  males: number,
  females: number,
): boolean {
  const pairs = g.confirmed + g.wait;
  if (g.gender === 'MEN') return pairs * 2 <= males;
  if (g.gender === 'WOMEN') return pairs * 2 <= females;
  return pairs <= Math.min(males, females);
}

/** Animations d'un club vitrine (onglet Events de la landing, et le club-house). */
export const EVENTS_VITRINE: Array<{
  name: string; kind: 'MELEE' | 'STAGE' | 'SOIREE' | 'INITIATION' | 'AUTRE';
  startInDays: number; hour: number; capacity: number; registered: number; price: number; description: string;
}> = [
  { name: 'Mêlée du soir', kind: 'MELEE', startInDays: 3, hour: 19, capacity: 16, registered: 13, price: 12,
    description: 'Format americano : on tourne toutes les 15 minutes, tous niveaux. Inscription à la partie, pas au binôme.' },
  { name: 'Stage perfectionnement — la volée haute', kind: 'STAGE', startInDays: 9, hour: 10, capacity: 8, registered: 6, price: 45,
    description: 'Deux heures avec le moniteur du club sur la volée haute et la sortie de vitre. Niveau intermédiaire.' },
  { name: 'Soirée du club', kind: 'SOIREE', startInDays: 16, hour: 20, capacity: 60, registered: 34, price: 0,
    description: 'Barbecue, remise des trophées de la saison et tirage au sort des binômes du prochain tournoi interne.' },
  { name: 'Portes ouvertes — découverte du padel', kind: 'INITIATION', startInDays: 24, hour: 14, capacity: 24, registered: 11, price: 0,
    description: 'Raquettes prêtées, une heure encadrée pour essayer. Ouvert à tous, membres ou non.' },
  // Complète : la carte « il ne reste plus de place », que le club doit pouvoir montrer.
  { name: 'Mêlée de midi', kind: 'MELEE', startInDays: 1, hour: 12, capacity: 12, registered: 12, price: 10,
    description: 'La mêlée de la pause déjeuner : une heure trente, on tourne à chaque manche, retour au bureau à 14 h.' },
  { name: 'Cours collectif débutants', kind: 'STAGE', startInDays: 5, hour: 18, capacity: 10, registered: 7, price: 20,
    description: 'Premiers échanges, service à la cuillère, placement à deux. Raquettes prêtées par le club.' },
  // Passées — l'onglet « c'était avant » n'est pas vide.
  { name: 'Nuit du padel', kind: 'SOIREE', startInDays: -6, hour: 20, capacity: 40, registered: 38, price: 15,
    description: 'Terrains ouverts jusqu’à 2 h, tableau surprise et pizzas à minuit.' },
  { name: 'Initiation scolaire', kind: 'INITIATION', startInDays: -18, hour: 14, capacity: 24, registered: 22, price: 0,
    description: 'Après-midi découverte avec le collège du quartier — deux terrains, six ateliers.' },
  { name: 'Mêlée du matin', kind: 'MELEE', startInDays: 7, hour: 10, capacity: 16, registered: 9, price: 12,
    description: 'On tourne toutes les deux manches, café et viennoiseries offerts à la pause. Tous niveaux.' },
  { name: 'Initiation entreprises', kind: 'INITIATION', startInDays: 12, hour: 18, capacity: 20, registered: 6, price: 0,
    description: 'Une heure et demie pour faire découvrir le padel à vos collègues. Matériel fourni, sur inscription.' },
  { name: 'Stage tactique — le lob', kind: 'STAGE', startInDays: 30, hour: 10, capacity: 8, registered: 3, price: 45,
    description: 'Quand lober, où lober, et comment défendre le lob adverse. Niveau intermédiaire à confirmé.' },
  { name: 'Soirée du championnat interne', kind: 'SOIREE', startInDays: 45, hour: 20, capacity: 60, registered: 12, price: 0,
    description: 'Repas partagé et remise des prix du championnat interne.' },
  // Passées — de quoi remplir « c'était avant » au-delà des trois dernières semaines.
  { name: 'Tournoi convivial', kind: 'SOIREE', startInDays: -30, hour: 19, capacity: 50, registered: 44, price: 8,
    description: 'Mêlée conviviale, crêpes et cidre à la mi-temps. Le rendez-vous convivial du club.' },
  { name: 'Stage enfants — vacances', kind: 'STAGE', startInDays: -12, hour: 10, capacity: 12, registered: 12, price: 60,
    description: 'Trois matinées encadrées pour les 8-14 ans : prise en main, service, premiers échanges.' },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** Date à J+`days`, à `hour`h`minute` HEURE DE PARIS — jamais l'heure locale du serveur. */
export function parisAt(days: number, hour: number, minute = 0): Date {
  return DateTime.now().setZone(DEMO_TZ).plus({ days }).set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();
}

export function daysFromNow(days: number): Date {
  return DateTime.now().setZone(DEMO_TZ).plus({ days }).toJSDate();
}

/**
 * ⚠️ Plage FICTIVE de l'ARCEP (06 39 98 00 00 à 06 39 98 99 99, réservée aux œuvres de
 * fiction) depuis le 2026-12-04. Avant, un 06 quelconque : le numéro du club de démonstration
 * (06 39 98 00 04) s'affichait sur sa page « Le club », et un prospect qui l'appelait pouvait
 * tomber sur un inconnu. Même raison que le SIRET ci-dessous : un décor n'imite pas le réel.
 */
export function phoneFor(a: number, b: number): string {
  return '063998' + String(10000 + ((a * 131 + b * 9173) % 10000)).slice(-4);
}

/** Un numéro hors de la plage fictive est ramené dedans (on garde ses 4 derniers chiffres). */
export function toFictionalPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('063998') && digits.length === 10) return phone;
  return '063998' + digits.slice(-4).padStart(4, '0');
}

/**
 * ⚠️ Les clubs de démo créés AVANT le 2026-12-04 portent dans `demo_clubs.options`
 * (`clubOverrides`) un vrai format de mobile, que la remise à neuf de 3 h réapplique chaque nuit.
 * Les ramener ICI corrige la prod au prochain rejeu, sans toucher à la base à la main.
 */
export function fictionalPhones<T extends Record<string, unknown>>(data: T): T {
  const out: Record<string, unknown> = { ...data };
  for (const key of ['contactPhone', 'legalPhone']) {
    if (typeof out[key] === 'string' && out[key]) out[key] = toFictionalPhone(out[key] as string);
  }
  return out as T;
}

// ⚠️ Un générateur `fakeSiret()` a existé ici : 14 chiffres avec une clé de Luhn correcte,
// donc « plausible à l'œil ». Supprimé le 2026-08-05. Ces numéros sont PUBLIÉS dans les
// mentions légales (`getPublicPage` replie en permanence sur le modèle), et un SIRET valide au
// sens de Luhn est une affirmation vérifiable, pas un décor : il peut désigner une société
// réelle. Ne pas le réintroduire — le socle doit DIRE qu'il est fictif, pas l'imiter.

/**
 * Logo de secours d'un club de démonstration : pastille d'initiales, au format carré attendu
 * par l'icône de club (≥ 512 px).
 *
 * ⚠️ Il RESTE une pastille, là où les partenaires ont désormais des marques dessinées
 * (`utils/sponsorLogos.ts`) : ce logo-ci est un BOUCHE-TROU, remplacé par le vrai logo du
 * prospect dès la préparation de sa démonstration. Lui inventer une marque ferait passer un
 * placeholder pour l'identité du club — exactement ce qu'on veut éviter.
 *
 * ⚠️ Sans lui, un club de démonstration sans logo affiche celui de PALOVA partout (en-tête,
 * carte « Le club », écran d'accueil du téléphone, en-tête des emails) : le prospect ouvre le
 * lien du mail et voit la marque de l'éditeur là où on lui promet « votre site, à vos
 * couleurs ». Il ne remplace JAMAIS un logo déjà posé — la démonstration personnalisée porte
 * le vrai logo du prospect, téléversé par le super-admin.
 */
export function ecrireLogoClub(slug: string, name: string, color: string): string {
  return ecrirePastille('logos', `${slug}.svg`, initialesDe(name), color, 512);
}

/**
 * Le logo à poser sur un club de démonstration, ou `null` s'il en a déjà un.
 *
 * ⚠️ La démonstration personnalisée porte le VRAI logo du prospect, téléversé par le
 * super-admin après la préparation. Ce script étant rejouable, écraser sans condition le
 * remplacerait par une pastille d'initiales au premier rafraîchissement du décor.
 */
export function logoDeSecours(
  club: { slug: string; name: string; logoUrl: string | null },
  accentColor: string,
): string | null {
  if (club.logoUrl) return null;
  return ecrireLogoClub(club.slug, club.name, accentColor);
}

/** Initiales d'un nom de club, sur ses mots PORTEURS. */
function initialesDe(name: string): string {
  // ⚠️ « Raquettes & Co » donnait « R& », et un `&` nu rend le SVG invalide (XML) — le logo
  // ne se chargeait pas du tout.
  const MOTS_OUTILS = new Set(['du', 'de', 'des', 'la', 'le', 'les', 'et', 'aux', 'au']);
  return name.split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w) && !MOTS_OUTILS.has(w.toLowerCase()))
    .slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

/** Pastille de couleur + initiales, écrite comme un VRAI fichier du volume d'uploads. */
function ecrirePastille(sousDossier: string, fichier: string, initials: string, color: string, taille: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${taille}" height="${taille}" viewBox="0 0 ${taille} ${taille}">`
    + `<rect width="${taille}" height="${taille}" rx="${Math.round(taille / 5)}" fill="${color}"/>`
    + `<text x="${taille / 2}" y="${taille / 2}" font-family="Arial,Helvetica,sans-serif"`
    + ` font-size="${Math.round(taille * 0.4)}" font-weight="700"`
    + ` fill="#ffffff" text-anchor="middle" dominant-baseline="central">${initials}</text></svg>`;
  const dir = path.join(process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads'), sousDossier);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, fichier), svg, 'utf8');
  return `/uploads/${sousDossier}/${fichier}`;
}

/**
 * Le cliché du décor, versionné dans le dépôt (une structure couverte, terrain bleu).
 *
 * ⚠️ Il vit dans `assets/`, JAMAIS dans `uploads/` : le volume d'uploads est exclu de l'image
 * Docker (`.dockerignore`) et n'existe donc pas au premier démarrage d'une machine neuve.
 * `assets/` est copié dans l'image, et `process.cwd()` vaut `/app` en production comme
 * `backend/` en développement.
 */
const PHOTO_DECOR = path.join(process.cwd(), 'assets', 'demo', 'court-couvert.jpg');

/**
 * Copie le cliché du décor dans le volume d'uploads, là où un téléversement le déposerait,
 * et rend son URL — ou `null` si l'asset manque (une image absente ne doit jamais faire
 * échouer un peuplement : le club perdrait tout son décor pour une photo).
 *
 * ⚠️ `nom` doit être UNIQUE PAR TERRAIN, jamais mutualisé entre plusieurs : remplacer la photo
 * d'un terrain depuis l'admin supprime le fichier précédent (`deleteUploadedCourtPhoto`,
 * resource.service) — sur un fichier partagé, le premier remplacement casserait l'image de
 * tous les autres terrains du club.
 */
export function ecrirePhotoDemo(sousDossier: 'courts' | 'covers', nom: string): string | null {
  if (!fs.existsSync(PHOTO_DECOR)) return null;
  const fichier = `${DEMO_PHOTO_PREFIX}${nom}.jpg`;
  const dir = path.join(process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads'), sousDossier);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(PHOTO_DECOR, path.join(dir, fichier));
  return `/uploads/${sousDossier}/${fichier}`;
}

/** Parts du prix d'une partie ouverte : organisateur = reste au centime (miroir OpenMatchService). */
export function shareFor(isOrganizer: boolean, priceCents: number, n: number): Prisma.Decimal {
  const base = Math.floor(priceCents / n);
  const organizer = priceCents - base * (n - 1);
  return new Prisma.Decimal(isOrganizer ? organizer : base).div(100);
}

// ---------------------------------------------------------------------------
// Colonnes du club
// ---------------------------------------------------------------------------

/**
 * Les colonnes `Club` d'une démonstration préparée pour un prospect.
 *
 * ⚠️ Les réglages de visibilité — et l'extinction de Stripe, plus bas — sont posés
 * EXPLICITEMENT, chacun gardé par un test :
 *  • `sitePublished: true`   — il doit voir son site au premier clic, sans compte. La
 *    confidentialité est assurée par le verrou de slug (`demo-*` + cookie d'invitation),
 *    JAMAIS par le mode « en préparation », qui lui montrerait « ouverture prochaine ».
 *  • les trois `list*: false` — un VRAI club, avec des données inventées, ne doit jamais
 *    apparaître dans l'annuaire, le calendrier national ni les parties nationales.
 *  • `billingExempt: true`   — il n'est pas client : ni facturé, ni compté dans un palier.
 *
 * ⚠️ Le socle légal DIT qu'il est fictif au lieu de l'imiter : `getPublicPage` replie EN
 * PERMANENCE sur le modèle rendu avec les valeurs du club, publiée ou non — un SIRET plausible
 * serait de fausses mentions légales publiées (constaté en production le 2026-08-05). Le filtre
 * `LEGAL_SOCLE_WHERE` ne teste que « non nul », jamais le format : un libellé explicite suffit.
 */
export function demoClubData(def: ProspectDemoDefinition) {
  return {
    slug: def.slug,
    name: def.name,
    country: 'FR',
    address: def.address,
    city: def.city,
    postalCode: def.postalCode,
    timezone: DEMO_TZ,
    weeklyHours: def.weeklyHours as unknown as Prisma.InputJsonValue,
    offPeakHours: DEFAULT_OFF_PEAK_HOURS as unknown as Prisma.InputJsonValue,

    accentColor: def.accent,
    tagline: `Le padel à ${def.city}, tous les jours.`,
    description: `Club de padel à ${def.city}.`,
    presentationText: `Le ${def.name} accueille joueuses et joueurs de tous niveaux. `
      + 'Terrains couverts et extérieurs, cours collectifs, tournois homologués et animations toute l’année. '
      + 'Réservation en ligne, paiement au club ou par carnet.',
    amenities: ['parking', 'vestiaires', 'douches', 'bar'],
    contactEmail: `contact@${DEMO_EMAIL_DOMAIN}`,
    showOffersPublicly: true,

    legalEntityName: `${def.name} — club fictif de démonstration`,
    legalForm: 'Démonstration — aucune société',
    siret: 'aucun — établissement fictif',
    legalRepresentative: 'Palova',
    legalEmail: `contact@${DEMO_EMAIL_DOMAIN}`,

    sitePublished: true,
    listedInDirectory: false,
    listTournamentsNationally: false,
    listOpenMatchesNationally: false,
    billingExempt: true,
    status: 'ACTIVE' as const,

    // ⚠️ Aucun encaissement en ligne sur une démonstration, et remis à zéro À CHAQUE REJEU
    // (l'upsert passe ce bloc en `update`) : la clé Stripe de production est une clé de TEST,
    // donc un prospect qui tenterait de payer verrait sa vraie carte refusée devant nous.
    // Conséquences assumées : tout se règle « au club », et une formule à reconduction
    // automatique (`RECURRING`, en ligne seulement) disparaît de la vitrine du club.
    stripeAccountId: null,
    stripeAccountStatus: 'NONE' as const,
    requireOnlinePayment: false,
    requireCardFingerprint: false,
  };
}

// ---------------------------------------------------------------------------
// Peuplement
// ---------------------------------------------------------------------------

export interface PopulateOptions {
  /** Mot de passe des comptes fictifs. ⚠️ 12 caractères minimum : ils vivent en PRODUCTION. */
  password: string;
  /**
   * Mot de passe des comptes JOUEURS, et d'eux seuls.
   *
   * ⚠️ C'est le seul mot de passe qu'on annonce au prospect. Le gérant et le staff gardent
   * `password` : leur adresse se devine depuis l'URL (`gerant.<slug>@demo.palova.fr`), donc
   * un mot de passe commun ouvrirait le back-office à qui possède un lien.
   *
   * Absent ou trop court ⇒ les joueurs gardent `password`, et rien n'est annoncé.
   */
  playerPassword?: string;
  /** Effectif du club. ⚠️ Plancher imposé par les tournois : un binôme MESSIEURS consomme
   *  2 hommes, donc un tableau de N binômes exige 2N hommes = N×4 membres au total. Sous ce
   *  seuil, les inscriptions s'arrêtent en silence et le tournoi s'affiche « 6/12 ». */
  members?: number;
  /** Contenu enrichi : animations, annonces, partenaires, grille de réservation remplie. */
  vitrine?: boolean;
  /** Gabarits de tournois. Défaut : ceux du club vitrine. */
  tournaments?: TournamentTemplate[];
  /** Colonnes supplémentaires posées sur le Club (géolocalisation, opt-ins, visuel). */
  clubOverrides?: Record<string, unknown>;
  /** Décale les numéros de téléphone générés — deux clubs ne doivent pas les partager. */
  phoneSeed?: number;
  /**
   * Discriminant des adresses des MEMBRES fictifs.
   *
   * ⚠️ Change les adresses, donc l'identité des comptes upsertés : le script d'écosystème
   * passe l'index du club (`'0'`, `'1'`…) pour retrouver EXACTEMENT les comptes qu'il a créés
   * les fois précédentes. Un défaut différent lui ferait créer des doublons à chaque rejeu et
   * laisserait les anciens orphelins en production.
   */
  memberScope?: string;
  /** Suffixe des adresses du STAFF fictif. `''` pour le club vitrine historique
   *  (`admin@`, `accueil@`), `.<slug>` pour un club de prospect. */
  staffScope?: string;
  /**
   * Adresses de VRAIS comptes à faire vivre dans le décor — celui qu'on a donné au club
   * démarché. Ils reçoivent une adhésion, un niveau, des matchs joués, des scores à saisir et à
   * confirmer, et quelques réservations : sans ça, le compte qu'il ouvre en premier est vide.
   *
   * ⚠️ Jamais créés ici : une adresse absente de la base est ignorée (le décor se rejoue en dev,
   * où ces comptes n'existent pas). ⚠️ Gardée dans `DemoClub.options`, donc la remise à neuf de
   * la nuit les refait vivre — c'est la seule façon qu'ils survivent au `match.deleteMany`.
   */
  guestEmails?: string[];
}

export interface PopulateResult {
  clubId: string;
  ownerEmail: string;
  /** ⚠️ Le compte JOUEUR de la démonstration — les surfaces « à saisir / à confirmer » sont par
   *  joueur, et le prospect navigue sans compte : sans cette adresse, personne ne sait avec
   *  quoi se connecter pour les voir, et tout le bloc d'historique reste invisible. */
  playerEmail: string;
  members: number;
  tournaments: number;
  registrations: number;
  openMatches: number;
  reservations: number;
  /** Matchs semés, toutes familles confondues. */
  matches: number;
  /** Amitiés semées, confirmées et en attente confondues. */
  friendships: number;
  /** Favoris ★ semés (`Follow`, sens unique). */
  favorites: number;
}

/**
 * Le mot de passe à poser sur les comptes joueurs.
 *
 * ⚠️ Pur et exporté pour être testable : le backend n'a pas de base de test, et c'est
 * l'invariant le plus coûteux du module si on se trompe.
 */
export function playerPasswordFor(opts: Pick<PopulateOptions, 'password' | 'playerPassword'>): string {
  const p = opts.playerPassword ?? '';
  return p.length >= 12 ? p : opts.password;
}

/** Ce qu'on enregistre pour pouvoir rejouer un décor à l'identique. */
export interface DemoClubRow {
  definition: ProspectDemoDefinition;
  options: Omit<PopulateOptions, 'password' | 'playerPassword'>;
  playerUserId: string;
  playerEmail: string;
}

/**
 * Construit la ligne `DemoClub`.
 *
 * ⚠️ Les deux mots de passe sont retirés par déstructuration nommée et non par une liste de
 * champs à garder : un champ ajouté un jour à `PopulateOptions` sera conservé (c'est ce qu'on
 * veut, il sert au rejeu), mais un mot de passe ne peut pas s'y glisser par inadvertance.
 */
export function demoClubRow(
  def: ProspectDemoDefinition,
  opts: PopulateOptions,
  player: { userId: string; email: string },
): DemoClubRow {
  const { password: _p, playerPassword: _pp, ...rest } = opts;
  return { definition: def, options: rest, playerUserId: player.userId, playerEmail: player.email };
}

/**
 * Monte un club de démonstration complet à partir d'une fiche.
 *
 * Idempotent : rejouable pour rafraîchir les dates. Les clubs, comptes et adhésions sont
 * upsertés ; le contenu daté (tournois, animations, parties ouvertes, réservations, annonces,
 * partenaires) est effacé puis recréé — uniquement celui qui porte notre marqueur, jamais ce
 * qui aurait été saisi à la main pendant une présentation.
 */
export async function populateDemoClub(
  prisma: PrismaClient,
  def: ProspectDemoDefinition,
  opts: PopulateOptions,
): Promise<PopulateResult> {
  if ((opts.password || '').length < 12) {
    throw new Error('DEMO_PASSWORD manquant ou trop court (12 caractères minimum).');
  }
  const hashed = await bcrypt.hash(opts.password, 10);
  // ⚠️ Deux hachages, deux familles de comptes. `hashedPlayer` ne doit JAMAIS servir au gérant
  // ni au staff — un test de source compte ses occurrences pour le garantir.
  const hashedPlayer = await bcrypt.hash(playerPasswordFor(opts), 10);
  const vitrine = opts.vitrine ?? true;
  const memberCount = opts.members ?? 36;
  const gabarits = opts.tournaments ?? TOURNAMENTS_VITRINE;
  const seed = opts.phoneSeed ?? 0;
  const memberScope = opts.memberScope ?? fold(def.slug);
  const staffScope = opts.staffScope ?? `.${fold(def.slug)}`;

  // Catalogue de sports — idempotent (une base fraîchement seedée l'a déjà). C'est le SEUL
  // chemin qui pose le catalogue en production : le décor de démo tourne là-bas, le seed de dev
  // non. On pose donc les CINQ sports, pas seulement le padel — sans quoi aucun club de tennis
  // n'est créable (`addClubSport` n'a aucun `Sport` à rattacher).
  await seedSports(prisma);
  const padel = await prisma.sport.findUniqueOrThrow({ where: { key: 'padel' } });

  const base = demoClubData(def);
  const data = fictionalPhones({ ...base, ...(opts.clubOverrides ?? {}) }) as typeof base;

  const club = await prisma.club.upsert({
    where: { slug: def.slug },
    update: data,
    create: data,
  });

  // Sans logo, le club afficherait celui de PALOVA partout — cf. `logoDeSecours`.
  const logoUrl = logoDeSecours(club, data.accentColor);
  if (logoUrl) {
    await prisma.club.update({ where: { id: club.id }, data: { logoUrl } });
    club.logoUrl = logoUrl;
  }

  // Couverture : la grande image servie avec la description (page du club, carte d'annuaire).
  // Sans elle, c'est une illustration auto-générée qui s'affiche — le prospect voit un motif
  // de remplissage là où on lui promet son club.
  // ⚠️ Même règle que le logo : JAMAIS par-dessus une image déjà posée. Le décor est rejoué
  // chaque nuit, écraser sans condition effacerait la vraie couverture du club à la première
  // remise à neuf.
  if (!club.coverImageUrl) {
    const coverImageUrl = ecrirePhotoDemo('covers', club.id);
    if (coverImageUrl) {
      await prisma.club.update({ where: { id: club.id }, data: { coverImageUrl } });
      club.coverImageUrl = coverImageUrl;
    }
  }

  const clubSport = await prisma.clubSport.upsert({
    where: { clubId_sportId: { clubId: club.id, sportId: padel.id } },
    update: {},
    create: { clubId: club.id, sportId: padel.id, durationsMin: [90] },
  });

  // --- Terrains ---
  // ⚠️ `weeklyHours: null` sur le terrain : il HÉRITE du club. Lui donner sa propre semaine
  // ferait diverger les deux grilles jumelles (lecture / écriture) au premier réglage.
  for (const [i, court] of def.courts.entries()) {
    const id = `${def.slug}-court-${i + 1}`;
    const resource = await prisma.resource.upsert({
      where: { id },
      update: {
        name: court.name, price: court.price, offPeakPrice: court.offPeakPrice, isActive: true,
        attributes: { coverage: court.coverage, format: court.format ?? 'double', lighting: true },
      },
      create: {
        id, clubId: club.id, clubSportId: clubSport.id,
        name: court.name,
        attributes: { coverage: court.coverage, format: court.format ?? 'double', lighting: true },
        price: court.price, offPeakPrice: court.offPeakPrice,
        openHour: 8, closeHour: 22, weeklyHours: undefined,
      },
    });

    // Photo de fiche — ⚠️ sur les terrains ABRITÉS seulement : le cliché montre une structure
    // couverte, le poser sur un terrain déclaré extérieur se voit immédiatement (et c'est le
    // genre de détail faux qui coûte la confiance qu'une démonstration cherche à gagner).
    // ⚠️ Jamais par-dessus une photo existante, comme le logo et la couverture.
    if (court.coverage !== 'outdoor' && !resource.photoUrl) {
      const photoUrl = ecrirePhotoDemo('courts', id);
      if (photoUrl) await prisma.resource.update({ where: { id }, data: { photoUrl } });
    }
  }

  // Carnets + formules d'abonnement par défaut (idempotents).
  await seedDefaultOffers(prisma, club.id);
  await seedDefaultSubscriptionPlans(prisma, club.id);

  // --- Équipe du club ---
  const ownerEmail = `gerant.${def.slug}@${DEMO_EMAIL_DOMAIN}`;
  // Tous les comptes du décor, pour l'acceptation légale posée en fin de peuplement.
  const comptes: string[] = [];

  // Le gérant est aussi le partenaire le plus fréquent du décor : il porte un niveau et des
  // matchs, il a donc sa place au classement comme n'importe quel joueur.
  const owner = await prisma.user.upsert({
    where: { email: ownerEmail },
    // Le gérant joue à DROITE et le joueur vitrine (`demoPlayingSide(0)`) à gauche : les deux
    // comptes qu'on ouvre pendant une démonstration forment donc une paire G/D naturelle.
    // ⚠️ `sex` est posé À LA MISE À JOUR aussi, contrairement aux membres : sans lui, les
    // comptes déjà semés restent sans sexe pour toujours, et une partie MIXTE qui les contient
    // devient impossible à régler (`GENDER_PARTICIPANTS_CONFLICT` à chaque appel — constaté en
    // prod le 2026-08-18). Ces comptes sont fictifs et réécrits chaque nuit : rien à préserver.
    update: { password: hashed, playingSide: 'RIGHT', sex: 'FEMALE', ...DEMO_PLAYER_ACCOUNT },
    create: {
      email: ownerEmail, password: hashed, playingSide: 'RIGHT', sex: 'FEMALE',
      firstName: 'Camille', lastName: 'Durand', phone: phoneFor(seed, 2), ...DEMO_PLAYER_ACCOUNT,
    },
  });
  comptes.push(owner.id);
  await prisma.clubMember.upsert({
    where: { userId_clubId: { userId: owner.id, clubId: club.id } },
    update: { role: 'OWNER' },
    create: { userId: owner.id, clubId: club.id, role: 'OWNER' },
  });

  if (vitrine) {
    for (const s of [
      { email: `admin${staffScope}@${DEMO_EMAIL_DOMAIN}`, first: 'Nadia', last: 'Bernard', role: 'ADMIN' as const, sex: 'FEMALE' as const },
      { email: `accueil${staffScope}@${DEMO_EMAIL_DOMAIN}`, first: 'Théo', last: 'Marchand', role: 'STAFF' as const, sex: 'MALE' as const },
    ]) {
      const u = await prisma.user.upsert({
        where: { email: s.email },
        // ⚠️ `sex` à la mise à jour aussi — même raison que le gérant ci-dessus : le staff
        // joue avec les membres, et un participant sans sexe rend une partie mixte irréglable.
        update: { password: hashed, emailVerified: true, sex: s.sex },
        create: { email: s.email, password: hashed, firstName: s.first, lastName: s.last, emailVerified: true, sex: s.sex },
      });
      comptes.push(u.id);
      await prisma.clubMember.upsert({
        where: { userId_clubId: { userId: u.id, clubId: club.id } },
        update: { role: s.role },
        create: { userId: u.id, clubId: club.id, role: s.role },
      });
    }
  }

  // --- Membres : adhésion ACTIVE + niveau de jeu (sinon les cartes de partie sont muettes) ---
  const males: string[] = [];
  const females: string[] = [];
  // Repli sur le gérant : un club sans membre n'a pas de compte joueur à proposer.
  let playerEmail = ownerEmail;
  let playerUserId = owner.id;
  const prefix = def.slug.replace(/[^a-z]/g, '').slice(0, 3).toUpperCase() || 'CLB';
  let totalMembres = 0;
  // Niveau final de chaque compte — c'est de là que part, à rebours, la trajectoire de niveau
  // posée sur chaque ligne de match (`levelTrail`). Indexé par userId et non par slot : la
  // correspondance slot → compte passe par `resolve`, qui applique un modulo.
  const niveaux = new Map<string, number>();
  for (let k = 0; k < memberCount / 2; k++) {
    for (const sex of ['MALE', 'FEMALE'] as Sex[]) {
      const first = sex === 'MALE' ? MALE_FIRST[k % MALE_FIRST.length] : FEMALE_FIRST[k % FEMALE_FIRST.length];
      const last = LAST[(k * 2 + (sex === 'MALE' ? 0 : 1)) % LAST.length];
      const email = `${fold(first)}.${fold(last)}.${memberScope}${k}@${DEMO_EMAIL_DOMAIN}`;
      const u = await prisma.user.upsert({
        where: { email },
        // ⚠️ `firstName`/`lastName` sont REMIS à chaque rejeu : le compte joueur est partagé par
        // tous les visiteurs, et l'un d'eux peut l'avoir renommé dans « Mon profil ». Sans ça,
        // le décor garde le sobriquet du visiteur précédent pour toujours.
        // ⚠️ `playingSide` est REMIS au rejeu comme le nom : un visiteur peut l'avoir changé
        // depuis « Mon profil », et le décor doit retrouver sa forme.
        update: { password: hashedPlayer, firstName: first, lastName: last, playingSide: demoPlayingSide(k * 2 + (sex === 'MALE' ? 0 : 1)), ...DEMO_PLAYER_ACCOUNT },
        create: {
          email, password: hashedPlayer, firstName: first, lastName: last, sex,
          playingSide: demoPlayingSide(k * 2 + (sex === 'MALE' ? 0 : 1)),
          phone: phoneFor(seed, sex === 'MALE' ? k + 10 : k + 110), ...DEMO_PLAYER_ACCOUNT,
        },
      });
      // Le premier homme créé est le « joueur vitrine » : c'est lui qui portera l'historique le
      // plus fourni, et son adresse est remontée à l'écran de prospection.
      if (k === 0 && sex === 'MALE') { playerEmail = email; playerUserId = u.id; }
      await prisma.clubMembership.upsert({
        where: { userId_clubId: { userId: u.id, clubId: club.id } },
        update: { status: 'ACTIVE' },
        create: {
          userId: u.id, clubId: club.id, status: 'ACTIVE',
          isSubscriber: k % 3 === 0, membershipNo: `${prefix}${1000 + k}`,
          isReferee: false,
        },
      });
      // Niveau réparti sur 2,5 → 7 : une grille où tout le monde est à 3 ne montre rien.
      const level = Math.round((2.5 + ((k * 7 + (sex === 'MALE' ? 0 : 3)) % 10) * 0.5) * 2) / 2;
      await prisma.playerRating.upsert({
        where: { userId_sportId: { userId: u.id, sportId: padel.id } },
        // ⚠️ `matchesPlayed` est remis à ZÉRO À CHAQUE REJEU, pas seulement à la création : le
        // bloc d'historique, plus bas, ne repasse que sur le noyau d'actifs. Sans cette remise
        // à zéro, une base déjà semée par l'ANCIEN moteur (qui écrivait `8 + (k % 15)`, une
        // valeur inventée) garde son compteur menteur pour tous les autres membres — mesuré le
        // 2026-08-11 : 59 fiches du club vitrine annonçaient des matchs sans en avoir joué un
        // seul. Une fiche qui annonce 12 matchs et en liste 0 est exactement ce qu'un prospect
        // ouvre en premier. C'est aussi ce qui rend le décor RÉELLEMENT rejouable.
        update: { displayLevel: level, matchesPlayed: 0 },
        create: {
          userId: u.id, sportId: padel.id, displayLevel: level,
          rating: 1200 + level * 120, rd: 120, matchesPlayed: 0, isProvisional: false,
        },
      });
      totalMembres++;
      comptes.push(u.id);
      niveaux.set(u.id, level);
      (sex === 'MALE' ? males : females).push(u.id);
    }
  }

  // Le gérant d'un club vitrine porte la facette juge-arbitre — la gestion des binômes en a besoin.
  if (vitrine) {
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: owner.id, clubId: club.id } },
      update: { isReferee: true, isOrganizer: true, status: 'ACTIVE' },
      create: { userId: owner.id, clubId: club.id, status: 'ACTIVE', isReferee: true, isOrganizer: true, membershipNo: `${prefix}0001` },
    });
  }

  // --- Tournois (recréés à chaque passage : les dates sont relatives) ---
  await prisma.tournament.deleteMany({ where: { clubId: club.id } });
  let totalInscriptions = 0;
  for (let t = 0; t < gabarits.length; t++) {
    const g = gabarits[t];
    const tour = await prisma.tournament.create({
      data: {
        clubId: club.id, clubSportId: clubSport.id, name: g.name, category: g.category,
        gender: g.gender, status: g.status, startTime: parisAt(g.startInDays, 9),
        endTime: parisAt(g.startInDays, 18),
        registrationDeadline: parisAt(g.startInDays - 3, 20),
        maxTeams: g.maxTeams, entryFee: g.fee,
        refereeUserId: vitrine ? owner.id : null,
        description: `${g.category} ${g.gender === 'MEN' ? 'Messieurs' : g.gender === 'WOMEN' ? 'Dames' : 'Mixte'} — ${def.name}. `
          + 'Tableau à élimination progressive : tout le monde joue tous ses matchs, classement final du 1er au dernier.',
      },
    });

    // Rotation des joueurs d'un tournoi à l'autre → des binômes différents partout.
    // ⚠️ Le décalage est pris MODULO l'effectif : à 20 tournois, `t * 3` dépasse les 44 membres
    // d'un genre dès le 15ᵉ, `slice` rend alors un tableau vide et la rotation repart de zéro —
    // les derniers tournois affichaient exactement les binômes du premier.
    const decM = males.length ? (t * 3) % males.length : 0;
    const decF = females.length ? (t * 3) % females.length : 0;
    const rotM = males.slice(decM).concat(males.slice(0, decM));
    const rotF = females.slice(decF).concat(females.slice(0, decF));
    let mi = 0, fi = 0;
    const nextPair = (): [string, string] | null => {
      if (g.gender === 'MEN') { if (mi + 2 > rotM.length) return null; return [rotM[mi++], rotM[mi++]]; }
      if (g.gender === 'WOMEN') { if (fi + 2 > rotF.length) return null; return [rotF[fi++], rotF[fi++]]; }
      if (mi >= rotM.length || fi >= rotF.length) return null;
      return [rotM[mi++], rotF[fi++]];
    };

    const teams = g.confirmed + g.wait;
    const debut = Date.now() - teams * 60000; // inscriptions échelonnées → liste d'attente crédible
    for (let i = 0; i < teams; i++) {
      const pair = nextPair();
      if (!pair) break;
      await prisma.tournamentRegistration.create({
        data: {
          tournamentId: tour.id, captainUserId: pair[0], partnerUserId: pair[1],
          status: i < g.confirmed ? 'CONFIRMED' : 'WAITLISTED',
          // Rangs fédéraux (petit = fort) : alimentent le poids de paire (têtes de série calculées).
          captainRankPoints: 4200 + i * 1370, partnerRankPoints: 5100 + i * 1190,
          createdAt: new Date(debut + i * 60000),
        },
      });
      totalInscriptions++;
    }
  }

  // --- Parties ouvertes : J+1 à J+6, dans la fenêtre de réservation publique (7 jours) ---
  const courts = await prisma.resource.findMany({
    where: { clubId: club.id }, select: { id: true, price: true, attributes: true }, orderBy: { id: 'asc' },
  });
  // ⚠️ AVANT les réservations, et par `clubId` : `Match.reservationId` est en `SetNull`, donc
  // effacer les réservations laisserait les matchs orphelins, et le décor s'empilerait à chaque
  // rejeu au lieu de se remplacer.
  await prisma.match.deleteMany({ where: { clubId: club.id } });
  await prisma.reservation.deleteMany({ where: { resourceId: { in: courts.map((r) => r.id) }, notes: DEMO_SEED_MARKER } });

  const doubles = courts.filter((r) => ((r.attributes as { format?: string } | null)?.format ?? 'double') === 'double');
  const singles = courts.filter((r) => ((r.attributes as { format?: string } | null)?.format ?? 'double') === 'single');
  const membres = [...males, ...females];

  // --- Les comptes invités : de VRAIS comptes, jamais créés ici (cf. `guestEmails`) ---
  const guestRows = (opts.guestEmails?.length ?? 0) > 0
    ? await prisma.user.findMany({
      where: { email: { in: opts.guestEmails }, deletedAt: null },
      select: { id: true, email: true },
    })
    : [];
  // Dans l'ordre de la liste, pas de la base : c'est l'ordre qui fixe le slot, donc le décor.
  const guests = (opts.guestEmails ?? [])
    .map((e) => guestRows.find((g) => g.email === e)?.id)
    .filter((id): id is string => !!id);
  for (const id of guests) {
    // ⚠️ `update` vide : un vrai compte garde son statut, son numéro et ses facettes.
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: id, clubId: club.id } },
      update: {},
      create: { userId: id, clubId: club.id, status: 'ACTIVE' },
    });
    // ⚠️ Niveau posé à la CRÉATION seulement : le relever chaque nuit effacerait une
    // réévaluation faite pendant l'essai.
    const rating = await prisma.playerRating.upsert({
      where: { userId_sportId: { userId: id, sportId: padel.id } },
      update: {},
      create: {
        userId: id, sportId: padel.id, displayLevel: GUEST_LEVEL,
        rating: 1200 + GUEST_LEVEL * 120, rd: 120, matchesPlayed: 0, isProvisional: false,
      },
      select: { displayLevel: true },
    });
    niveaux.set(id, rating.displayLevel ?? GUEST_LEVEL);
  }

  // --- Des adhésions étalées dans le temps : ancienneté, rythme et « nouveaux ce mois-ci » ---
  // ⚠️ Toutes nées au premier semis, les fiches membres annonçaient la même ancienneté partout.
  if (vitrine) {
    for (const [i, userId] of membres.entries()) {
      await prisma.clubMembership.updateMany({
        where: { userId, clubId: club.id },
        data: { createdAt: new Date(Date.now() - memberSinceDaysAgo(i, membres.length) * 86_400_000) },
      });
    }
  }
  // Les habitués qui décrochent ne doivent revenir NULLE PART — ni dans la grille de la semaine.
  const lapsed = new Set(lapsedMembers(membres.length).map((i) => membres[i]));
  const actifs = membres.filter((m) => !lapsed.has(m));

  // Places libres variées : une grille où tout est complet ne donne rien à faire au prospect.
  const parties: Array<{ court: number; single?: boolean; day: number; hour: number; joueurs: number; niveau: [number, number] | null }> = vitrine
    ? [
      { court: 0, day: 1, hour: 18, joueurs: 1, niveau: null },
      { court: 1, day: 1, hour: 20, joueurs: 2, niveau: [4, 5.5] },
      { court: 2, day: 1, hour: 12, joueurs: 3, niveau: null },
      { court: 2, day: 2, hour: 19, joueurs: 3, niveau: null },
      { court: 0, day: 2, hour: 21, joueurs: 4, niveau: [5, 6.5] },
      { court: 1, day: 2, hour: 12, joueurs: 2, niveau: [3, 4.5] },
      { court: 1, day: 3, hour: 18, joueurs: 2, niveau: null },
      { court: 2, day: 3, hour: 21, joueurs: 3, niveau: [5.5, 7] },
      { court: 0, single: true, day: 4, hour: 17, joueurs: 1, niveau: [3, 4.5] },
      { court: 1, day: 4, hour: 20, joueurs: 3, niveau: null },
      { court: 2, day: 5, hour: 20, joueurs: 3, niveau: [3.5, 5] },
      { court: 0, day: 5, hour: 18, joueurs: 1, niveau: null },
      { court: 1, day: 6, hour: 19, joueurs: 2, niveau: [4.5, 6] },
      // ⚠️ Les six suivantes portent des triplets (terrain, jour, heure) LIBRES : le décor pose
      // les parties AVANT la grille, qui s'écarte d'elles — mais rien ne protège les parties
      // les unes des autres, et deux sur la même case se recouvriraient dans le planning.
      { court: 1, day: 1, hour: 21, joueurs: 2, niveau: [4, 5.5] },
      { court: 0, day: 3, hour: 20, joueurs: 3, niveau: [4.5, 6] },
      { court: 2, day: 4, hour: 12, joueurs: 1, niveau: null },
      { court: 1, day: 5, hour: 12, joueurs: 2, niveau: [3, 4.5] },
      { court: 2, day: 6, hour: 18, joueurs: 3, niveau: null },
      { court: 0, day: 6, hour: 21, joueurs: 1, niveau: [5, 6.5] },
      // ⚠️ J+7 est le DERNIER jour atteignable : la fenêtre publique est de 7 jours. Au-delà,
      // la partie existerait sans être visible d'un non-abonné.
      { court: 2, day: 7, hour: 11, joueurs: 3, niveau: null },
    ]
    : [
      { court: 0, day: 1, hour: 19, joueurs: 2, niveau: null },
      { court: 1, day: 2, hour: 20, joueurs: 3, niveau: [4, 5.5] },
      { court: 2, day: 2, hour: 12, joueurs: 1, niveau: null },
      { court: 0, day: 3, hour: 18, joueurs: 3, niveau: [3.5, 5] },
      { court: 2, day: 4, hour: 18, joueurs: 1, niveau: null },
      { court: 1, day: 5, hour: 21, joueurs: 2, niveau: null },
      { court: 0, day: 6, hour: 20, joueurs: 3, niveau: [4, 6] },
    ];

  // Les créneaux que le décor occupe au fil de sa construction : les parties ouvertes d'abord,
  // la grille de réservation ensuite, qui doit les éviter.
  const occupes: Busy = new Map();

  let cursor = 0;
  let totalParties = 0;
  for (const p of parties) {
    const pool = p.single ? singles : doubles;
    if (pool.length === 0 || membres.length === 0) continue;
    const court = pool[p.court % pool.length];
    const cap = ((court.attributes as { format?: string } | null)?.format === 'single') ? 2 : 4;
    const n = Math.min(p.joueurs, cap, actifs.length);
    const start = parisAt(p.day, p.hour);
    const joueurs = Array.from({ length: n }, (_, i) => actifs[(cursor + i) % actifs.length]);
    cursor = (cursor + n) % actifs.length;
    const priceCents = Math.round(Number(court.price) * 100);

    const resa = await prisma.reservation.create({
      data: {
        resourceId: court.id, userId: joueurs[0], startTime: start,
        endTime: new Date(start.getTime() + DURATION_MIN * 60 * 1000),
        status: 'CONFIRMED', type: 'COURT', visibility: 'PUBLIC', title: 'Partie ouverte',
        totalPrice: court.price, notes: DEMO_SEED_MARKER,
        targetLevelMin: p.niveau ? p.niveau[0] : null, targetLevelMax: p.niveau ? p.niveau[1] : null,
      },
    });
    marquer(occupes, court.id, start, new Date(start.getTime() + DURATION_MIN * 60 * 1000));
    const joinBase = Date.now() - n * 60000;
    for (let i = 0; i < n; i++) {
      await prisma.reservationParticipant.create({
        data: {
          reservationId: resa.id, userId: joueurs[i], isOrganizer: i === 0,
          share: shareFor(i === 0, priceCents, n), joinedAt: new Date(joinBase + i * 60000),
        },
      });
    }
    totalParties++;
  }

  // --- Grille de réservation : le planning de la semaine, rempli comme celui d'un club qui
  //     tourne (creux le matin, rush du soir, week-end en journée). Cf. `occupancyPlan`. ---
  // ⚠️ Il y en avait SIX, codées en dur, toutes sur le même terrain : le prospect ouvrait un
  // planning désert et un tableau de bord à 2 % d'occupation — l'inverse de ce qu'on lui montre.
  // ⚠️ Le PASSÉ du club (matchs joués, scores à saisir) est écrit plus bas, mais son plan est
  // PUR et déterministe : on le calcule ICI pour marquer ses créneaux AVANT la grille. Sans ça,
  // la grille étendue au passé (juste en dessous) se pose sur les mêmes cases — l'historique,
  // lui, ne vérifie rien : il arrive après et écrit sans regarder.
  const planPasse = (vitrine && doubles.length > 0 && membres.length >= 8) ? withGuests(planHistory(membres.length), guests.length) : [];
  for (const e of planPasse) {
    const court = doubles[e.courtIndex % doubles.length];
    const start = parisAt(-e.daysAgo, e.hour);
    marquer(occupes, court.id, start, new Date(start.getTime() + DURATION_MIN * 60 * 1000));
  }

  let totalResas = 0;
  if (vitrine && doubles.length > 0 && membres.length > 0) {
    const plan = planOccupancy({
      courts: doubles.length,
      // ⚠️ UN SEUL appel, décalé de -7 : sept jours derrière, aujourd'hui, et au moins sept
      // devant. Sept devant et pas six, parce que la fenêtre de réservation d'un non-abonné
      // va jusqu'à J+7 INCLUS : plus court, le dernier jour que le visiteur peut ouvrir est le
      // seul désert de la semaine — et c'est celui qu'il regarde s'il clique « › » au bout.
      // ⚠️ Sept jours DERRIÈRE, parce que l'historique ne commence qu'à J-8
      // (`RECORD_WINDOW_DAYS` + 1) : le prospect qui cliquait « ‹ » sur le planning tombait sur
      // une semaine écoulée VIDE — un club qui n'aurait rien vendu la semaine d'avant, juste
      // avant de nous recevoir. Les 5 lignes de `planHistory` posées à J-2..J-6 n'y suffisaient
      // pas (60 des 65 matchs sont à J-8 ou plus loin).
      // ⚠️ UN SEUL appel, jamais deux recollés : le tirage est déterministe sur l'INDEX du
      // jour, donc deux appels partant tous deux de 0 donnent une semaine passée COPIE EXACTE
      // de la semaine à venir, terrain par terrain (mesuré : 29/45 des deux côtés).
      // ⚠️ 29 jours depuis le 2026-12-04 (sept derrière, aujourd'hui, VINGT ET UN devant) : le
      // joueur de démonstration est abonné et ouvre deux semaines ; au-delà de J+7 le planning
      // était vide. Le remplissage décroît après J+7 (`fadeFromDay`), sans jamais s'éteindre.
      days: 29,
      fadeFromDay: 15,
      openHour: OPEN_HOUR,
      closeHour: CLOSE_HOUR,
      durationMin: DURATION_MIN,
      // J-7 tombe le même jour de semaine qu'aujourd'hui : le jour 0 du plan porte donc bien
      // le weekday du jour, et les taux de remplissage restent alignés sur les bons jours.
      startWeekday: DateTime.now().setZone(DEMO_TZ).weekday,
    }).map((s) => ({ ...s, day: s.day - 7 }));
    let k = 0;
    for (const s of plan) {
      const court = doubles[s.courtIndex];
      const start = parisAt(s.day, Math.floor(s.minutes / 60), s.minutes % 60);
      const end = new Date(start.getTime() + DURATION_MIN * 60 * 1000);
      // ⚠️ Les parties ouvertes sont posées AVANT, à des heures pleines qui ne tombent pas sur
      // la grille (18h, 19h, 21h) : elles CHEVAUCHENT donc deux cases sans en occuper aucune
      // exactement. Comparer les instants de début ne suffit pas — il faut l'intervalle, sinon
      // le décor se double-réserve tout seul et la grille affiche deux parties au même endroit.
      if (chevauche(occupes, court.id, start, end)) continue;
      const joue = end.getTime() <= Date.now();
      // Un créneau sur neuf revient à un compte invité : son agenda et sa fiche membre
      // montrent aussi des réservations à lui, passées et à venir.
      const titulaire = guests.length > 0 && k % 9 === 4
        ? guests[Math.floor(k / 9) % guests.length]
        : actifs[(k * 7) % actifs.length];
      const resa = await prisma.reservation.create({
        data: {
          resourceId: court.id, userId: titulaire, startTime: start, endTime: end,
          status: 'CONFIRMED', type: 'COURT', visibility: 'PRIVATE',
          totalPrice: court.price, notes: DEMO_SEED_MARKER,
        },
      });
      await prisma.reservationParticipant.create({
        data: { reservationId: resa.id, userId: titulaire, isOrganizer: true, share: court.price },
      });
      // ⚠️ Un créneau DÉJÀ JOUÉ doit être encaissé : sinon la semaine écoulée qu'on vient
      // d'ajouter arrive en tête du tableau de bord comme une semaine de terrains vendus et
      // jamais payés. Une case sur six reste due EXPRÈS — c'est ce qui donne à la Caisse et à
      // la file « À traiter » quelque chose à montrer. Un créneau à venir, lui, n'est jamais
      // payé d'avance au comptoir.
      if (joue && k % 6 !== 0) {
        await prisma.payment.create({
          data: {
            reservationId: resa.id, clubId: club.id, amount: court.price,
            method: k % 3 === 0 ? 'CARD' : 'CASH', status: 'CAPTURED', createdAt: end,
          },
        });
      }
      marquer(occupes, court.id, start, end);
      totalResas++;
      k++;
    }
  }

  // --- Le passé LONG du club (J−400 → J−8) : ce que lisent les statistiques du back-office ---
  // Chiffre d'affaires sur 12 mois, repère « l'an dernier » de la Comptabilité, habitués qui
  // décrochent, occupation des 8 dernières semaines. Cf. `backfillPlan`.
  // ⚠️ En `createMany` avec des identifiants posés ici : ~5 000 à 10 000 réservations, qu'un
  // `create` par ligne ferait durer plusieurs minutes — et le décor se rejoue chaque nuit.
  if (vitrine && doubles.length > 0 && membres.length >= 8) {
    const plan = planBackfill({
      courts: doubles.length, openHour: OPEN_HOUR, closeHour: CLOSE_HOUR, durationMin: DURATION_MIN,
      todayWeekday: DateTime.now().setZone(DEMO_TZ).weekday, poolSize: membres.length,
    });
    const resas: Prisma.ReservationCreateManyInput[] = [];
    const parts: Prisma.ReservationParticipantCreateManyInput[] = [];
    const pays: Prisma.PaymentCreateManyInput[] = [];
    for (const [n, s] of plan.entries()) {
      const court = doubles[s.courtIndex];
      const start = parisAt(-s.daysAgo, Math.floor(s.minutes / 60), s.minutes % 60);
      const end = new Date(start.getTime() + DURATION_MIN * 60 * 1000);
      // Les cases de l'historique des matchs (marquées plus haut) restent aux matchs.
      if (chevauche(occupes, court.id, start, end)) continue;
      const id = randomUUID();
      const holder = membres[s.holder];
      const cancelled = s.status === 'CANCELLED';
      resas.push({
        id, resourceId: court.id, userId: holder, startTime: start, endTime: end,
        status: s.status, type: 'COURT', visibility: 'PRIVATE',
        totalPrice: court.price, notes: DEMO_SEED_MARKER,
        // Réservée quelques jours avant de jouer, comme au comptoir.
        createdAt: new Date(start.getTime() - (1 + (n % 6)) * 86_400_000),
        cancelledAt: cancelled ? new Date(start.getTime() - 86_400_000) : null,
      });
      const ids = [holder, ...s.partners.map((p) => membres[p])];
      const priceCents = Math.round(Number(court.price) * 100);
      ids.forEach((userId, p) => parts.push({
        reservationId: id, userId, isOrganizer: p === 0,
        team: ids.length === 4 ? (p < 2 ? 1 : 2) : null, slot: ids.length === 4 ? p % 2 : null,
        share: shareFor(p === 0, priceCents, ids.length),
      }));
      if (!cancelled) {
        pays.push({
          reservationId: id, clubId: club.id, amount: court.price,
          method: n % 7 === 0 ? 'TRANSFER' : n % 3 === 0 ? 'CARD' : 'CASH',
          status: 'CAPTURED', createdAt: end,
        });
      }
      marquer(occupes, court.id, start, end);
    }
    // ⚠️ Par lots : Postgres plafonne une requête à 65 535 paramètres.
    for (let i = 0; i < resas.length; i += 2000) await prisma.reservation.createMany({ data: resas.slice(i, i + 2000) });
    for (let i = 0; i < parts.length; i += 2000) await prisma.reservationParticipant.createMany({ data: parts.slice(i, i + 2000) });
    for (let i = 0; i < pays.length; i += 2000) await prisma.payment.createMany({ data: pays.slice(i, i + 2000) });
    totalResas += resas.length;
  }

  // --- Le passé du club : matchs joués, scores à saisir, scores à confirmer ---
  // ⚠️ Vitrine seulement : les cinq clubs comparses de l'écosystème n'existent que pour peupler
  // l'annuaire, personne n'ouvre leur fiche joueur.
  let totalMatchs = 0;
  let totalAmis = 0;
  let totalFavoris = 0;
  if (vitrine && doubles.length > 0 && membres.length >= 8) {
    const joues = new Map<string, number>();   // userId → matchs CONFIRMED semés
    const resolve = (slot: number) => (slot === OWNER_SLOT ? owner.id
      : slot < OWNER_SLOT ? guests[OWNER_SLOT - 1 - slot]
      : membres[slot % membres.length]);

    // ⚠️ LE MÊME plan que celui marqué plus haut, jamais un second appel : c'est ce qui
    // garantit que les cases évitées par la grille sont exactement celles qu'on écrit ici.
    const plan = planPasse;
    // ⚠️ Le gérant et le joueur vitrine sont ramenés à `OWNER_LEVEL` — le premier ici même (son
    // `playerRating` est créé après la boucle), le second par l'`updateMany` en fin de bloc. La
    // trajectoire doit partir de ces niveaux-LÀ, pas de celui que la formule de répartition leur
    // avait donné, sinon leur dernier match atterrit ailleurs que le niveau de leur fiche.
    niveaux.set(owner.id, OWNER_LEVEL);
    niveaux.set(membres[0], OWNER_LEVEL);
    // ⚠️ Sans niveau posé LIGNE PAR LIGNE, le classement du club n'a rien à trier : « Qui monte »
    // servait la liste « Niveau » à l'identique, et la fiche joueur n'avait pas de courbe. La
    // trajectoire est calculée à rebours depuis le niveau que porte déjà chaque fiche, donc le
    // dernier match y atterrit exactement — aucune contradiction à l'écran.
    const trail = levelTrail(plan, (slot) => niveaux.get(resolve(slot)) ?? OWNER_LEVEL);

    for (const [i, e] of plan.entries()) {
      const court = doubles[e.courtIndex % doubles.length];
      const start = parisAt(-e.daysAgo, e.hour);
      const end = new Date(start.getTime() + DURATION_MIN * 60 * 1000);
      const ids = e.players.map(resolve);
      // Un doublon de compte ferait échouer la contrainte d'unicité des participants ; il ne
      // peut venir que d'un vivier plus petit que le noyau prévu.
      if (new Set(ids).size !== ids.length) continue;
      const priceCents = Math.round(Number(court.price) * 100);

      const resa = await prisma.reservation.create({
        data: {
          resourceId: court.id, userId: ids[0], startTime: start, endTime: end,
          status: 'CONFIRMED', type: 'COURT', visibility: e.visibility,
          title: e.visibility === 'PUBLIC' ? 'Partie ouverte' : null,
          totalPrice: court.price, notes: DEMO_SEED_MARKER,
        },
      });
      const joinBase = start.getTime() - 4 * 3600 * 1000;
      for (let p = 0; p < ids.length; p++) {
        await prisma.reservationParticipant.create({
          data: {
            reservationId: resa.id, userId: ids[p], isOrganizer: p === 0,
            team: p < 2 ? 1 : 2, slot: p % 2,
            share: shareFor(p === 0, priceCents, ids.length),
            joinedAt: new Date(joinBase + p * 60000),
          },
        });
      }

      // ⚠️ Sans paiement, la Caisse de la démonstration s'ouvre sur une ardoise à quatre
      // chiffres : le « reste à encaisser » se calcule depuis la table Payment. Bénéfice
      // annexe : « Ventes & journée » a enfin quelque chose à montrer.
      await prisma.payment.create({
        data: {
          reservationId: resa.id, clubId: club.id, amount: court.price,
          method: i % 2 === 0 ? 'CASH' : 'CARD', status: 'CAPTURED', createdAt: end,
        },
      });

      if (e.family !== 'TO_RECORD') {
        const auteur = e.authorIndex != null ? ids[e.authorIndex] : ids[0];
        const confirme = e.family === 'PLAYED';
        const match = await prisma.match.create({
          data: {
            clubId: club.id, sportId: padel.id, reservationId: resa.id,
            playedAt: start, status: confirme ? 'CONFIRMED' : 'PENDING',
            createdByUserId: auteur,
            sets: e.sets as unknown as Prisma.InputJsonValue,
            winningTeam: e.winner ?? null, competitive: true,
            // Un match confirmé a vu sa date limite passer ; un match en attente doit garder la
            // sienne DEVANT lui, sinon `autoValidateDue` le valide au premier tick et la carte
            // « Résultats à confirmer » s'éteint toute seule.
            confirmDeadline: confirme
              ? new Date(end.getTime() + CONFIRM_WINDOW_HOURS * 3600 * 1000)
              : new Date(Date.now() + (e.deadlineInHours ?? 8) * 3600 * 1000),
            // ⚠️ Pas de recalcul Glicko : on ne rejoue pas `finalize()`, on marque simplement
            // les matchs comme appliqués. Les niveaux restent ceux que le seed a répartis.
            ratingsAppliedAt: confirme ? end : null,
            createdAt: end,
          },
        });
        for (let p = 0; p < ids.length; p++) {
          // Absent hors PLAYED : un match en attente n'a pas encore vu son niveau appliqué,
          // exactement comme le fait `finalize`, qui ne les pose qu'à la confirmation.
          const t = trail.get(`${i}:${e.players[p]}`);
          await prisma.matchPlayer.create({
            data: {
              matchId: match.id, userId: ids[p], team: p < 2 ? 1 : 2,
              confirmation: confirme || ids[p] === auteur ? 'CONFIRMED' : 'PENDING',
              ratingBefore: t?.before ?? null, ratingAfter: t?.after ?? null,
            },
          });
        }
        if (confirme) for (const id of ids) joues.set(id, (joues.get(id) ?? 0) + 1);
        totalMatchs++;
      }
    }

    // ⚠️ Le gérant n'avait AUCUN niveau : le seed n'en pose que dans la boucle des membres. Sans
    // lui, il apparaît muet sur le mini-terrain des parties qu'il rejoint et sur sa propre fiche.
    await prisma.playerRating.upsert({
      where: { userId_sportId: { userId: owner.id, sportId: padel.id } },
      update: { matchesPlayed: joues.get(owner.id) ?? 0 },
      create: {
        userId: owner.id, sportId: padel.id, displayLevel: OWNER_LEVEL,
        rating: 1800, rd: 120, matchesPlayed: joues.get(owner.id) ?? 0, isProvisional: false,
      },
    });

    // `matchesPlayed` dit enfin la vérité : une fiche qui annonce 12 matchs et en liste 3 est
    // exactement ce qu'un prospect remarque.
    for (const [userId, n] of joues) {
      if (userId === owner.id) continue;
      await prisma.playerRating.updateMany({
        where: { userId, sportId: padel.id },
        data: { matchesPlayed: n },
      });
    }

    // ⚠️ Le joueur vitrine est le compte qu'on OUVRE pendant la démonstration, et la formule de
    // répartition le place au plancher de la grille (2,5) parce qu'il est le premier membre
    // créé : trente matchs joués affichés sous un niveau de débutant se remarquent tout de
    // suite. On le ramène au milieu, comme le gérant.
    await prisma.playerRating.updateMany({
      where: { userId: membres[0], sportId: padel.id },
      data: { displayLevel: OWNER_LEVEL, rating: 1800 },
    });

    // --- Le cercle social des deux comptes de démonstration ---
    // ⚠️ Sans lui, `/me/friends` n'a qu'une section vivante (« Suggestions ») : la section Amis,
    // la rangée Favoris, le bandeau des demandes et « Ça joue bientôt » sont tous vides — et
    // c'est une page que le prospect ouvre depuis son menu de profil.
    const demoIds = [owner.id, ...membres];
    // ⚠️ Purger AVANT d'écrire, comme les matchs : sans ça, un plan qui change laisse ses
    // anciennes relations derrière lui à chaque rejeu et le décor s'empile au lieu de se
    // remplacer. Le double critère (les DEUX côtés fictifs) épargne une relation qu'un compte
    // de démonstration aurait nouée avec un vrai joueur pendant l'essai.
    await prisma.friendship.deleteMany({
      where: { userAId: { in: demoIds }, userBId: { in: demoIds } },
    });
    await prisma.follow.deleteMany({
      where: { followerId: { in: demoIds }, followingId: { in: demoIds } },
    });

    const social = socialRows(planSocial(plan), resolve);
    await prisma.friendship.createMany({
      data: social.friendships.map((f) => ({
        userAId: f.userAId,
        userBId: f.userBId,
        requestedById: f.requestedById,
        status: f.status,
        // ⚠️ La seule trace de la date d'acceptation : une amitié ACCEPTED sans elle est un état
        // que le produit ne fabrique jamais.
        respondedAt: f.status === 'ACCEPTED' ? new Date() : null,
      })),
    });
    await prisma.follow.createMany({ data: social.follows });
    totalAmis = social.friendships.length;
    totalFavoris = social.follows.length;
  }

  // --- Contenu propre à un club vitrine : animations, annonces, partenaires ---
  if (vitrine) {
    await prisma.clubEvent.deleteMany({ where: { clubId: club.id } });
    const inscrits = await prisma.clubMembership.findMany({
      where: { clubId: club.id, status: 'ACTIVE' }, select: { userId: true }, orderBy: { createdAt: 'asc' },
    });
    for (let i = 0; i < EVENTS_VITRINE.length; i++) {
      const e = EVENTS_VITRINE[i];
      const ev = await prisma.clubEvent.create({
        data: {
          clubId: club.id, clubSportId: clubSport.id, name: e.name, kind: e.kind,
          description: e.description, startTime: parisAt(e.startInDays, e.hour),
          endTime: parisAt(e.startInDays, e.hour + 2),
          registrationDeadline: parisAt(e.startInDays - 1, 20),
          capacity: e.capacity, price: e.price, memberOnly: e.kind !== 'INITIATION',
          status: 'PUBLISHED', organizerUserId: owner.id,
        },
      });
      const depart = inscrits.length ? i % inscrits.length : 0;
      // ⚠️ Une ROTATION, jamais un pas de 3 : `(k * 3 + i) % n` repasse sur les mêmes membres
      // dès que leur nombre est divisible par 3 — deux inscriptions du même joueur à la même
      // animation, et le script meurt sur la contrainte d'unicité au rafraîchissement.
      const choisis = [...inscrits.slice(depart), ...inscrits.slice(0, depart)]
        .slice(0, Math.min(e.registered, inscrits.length));
      const debut = Date.now() - e.registered * 60000;
      for (let k = 0; k < choisis.length; k++) {
        await prisma.eventRegistration.create({
          data: {
            eventId: ev.id, userId: choisis[k].userId,
            status: 'CONFIRMED', createdAt: new Date(debut + k * 60000),
          },
        });
      }
    }

    // Les prix du 1er terrain : l'annonce des heures creuses les cite.
    await seedAnnouncements(prisma, {
      id: club.id, slug: club.slug, accentColor: club.accentColor,
      price: def.courts[0]?.price, offPeakPrice: def.courts[0]?.offPeakPrice,
    });

    await prisma.sponsor.deleteMany({ where: { clubId: club.id } });
    for (let i = 0; i < SPONSORS.length; i++) {
      const s = SPONSORS[i];
      await prisma.sponsor.create({
        data: {
          clubId: club.id, name: s.name, logoUrl: ecrireLogoSponsor(s.name, s.color),
          offerText: s.offerText, offerCode: s.offerCode, offerUntil: daysFromNow(45),
          pinned: i === 0, sortOrder: i, isActive: true,
        },
      });
    }
  }

  // --- Acceptation des conditions, pour les comptes du décor ---
  // ⚠️ Sans elle, `LegalUpdateBanner` coiffe CHAQUE page dès qu'on se connecte avec un compte de
  // démonstration : « Nos conditions ont évolué » est la première chose que lit le gérant
  // démarché, sur un club qu'il découvre. Le bandeau s'affiche dès qu'un document n'a AUCUNE
  // acceptation — ce qui est le cas de tout compte semé.
  // ⚠️ Le contexte dit la vérité : `demo_seed`, jamais `register`. Ce sont des comptes fictifs ;
  // écrire une acceptation sous un contexte de vraie inscription fabriquerait une preuve de
  // consentement qui n'a pas eu lieu (même règle que `platform_create`, qui n'écrit que CGV).
  // ⚠️ Effacé puis réécrit : la table n'a pas de contrainte d'unicité, un `createMany` seul
  // empilerait deux lignes de plus à chaque rejeu du seed.
  if (comptes.length > 0) {
    await prisma.legalAcceptance.deleteMany({ where: { userId: { in: comptes }, context: DEMO_LEGAL_CONTEXT } });
    await prisma.legalAcceptance.createMany({
      data: comptes.flatMap((userId) => ([
        { userId, document: 'CGU' as const, version: LEGAL_VERSIONS.CGU, context: DEMO_LEGAL_CONTEXT },
        { userId, document: 'PRIVACY' as const, version: LEGAL_VERSIONS.PRIVACY, context: DEMO_LEGAL_CONTEXT },
        // ⚠️ Le GÉRANT fictif seul reçoit aussi les CGV Palova : sans elles, `CgvSaasGate` bloque
        // le back-office d'un OWNER qui ne les a jamais acceptées — et c'est précisément sur ce
        // compte qu'ouvre le bouton « Ouvrir votre espace gérant » de la lettre « ouverture
        // prochaine » (2026-12-06). Même doctrine que ci-dessus : contexte `demo_seed`.
        ...(userId === owner.id
          ? [{ userId, document: 'CGV_SAAS' as const, version: LEGAL_VERSIONS.CGV_SAAS, context: DEMO_LEGAL_CONTEXT }]
          : []),
      ])),
    });
  }

  // ⚠️ Écrite ICI, dans le moteur, pour que les DEUX appelants la posent sans y penser.
  // ⚠️ `definition` et `options` sont des colonnes Json : Prisma attend `InputJsonValue`, que
  // des interfaces TypeScript ne satisfont pas structurellement (pas d'index signature). La
  // double assertion est le passage obligé, et elle est sûre — ce sont des objets littéraux.
  // Portefeuille du joueur vitrine : sans abonnement réel, la carte « Mon portefeuille » de
  // palova.fr restait absente alors que sa fiche affichait « Abonné » (audit du 2026-12-02).
  // ⚠️ Jamais sur le gérant (repli quand le club n'a pas de membre) : son compte n'est pas une vitrine.
  if (playerUserId !== owner.id) {
    const plan = await prisma.subscriptionPlan.findFirst({
      where: { clubId: club.id, name: 'Abonnement Padel — illimité' },
    });
    const dejaAbonne = plan && await prisma.subscription.findFirst({
      where: { clubId: club.id, userId: playerUserId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (plan && !dejaAbonne) {
      const JOUR = 24 * 3600 * 1000;
      await prisma.subscription.create({
        data: {
          clubId: club.id, userId: playerUserId, planId: plan.id, status: 'ACTIVE',
          startedAt: new Date(Date.now() - 60 * JOUR),
          expiresAt: new Date(Date.now() + 305 * JOUR),
          periodPriceSnapshot: plan.periodPrice,
          sportKeys: plan.sportKeys, offPeakOnly: plan.offPeakOnly,
          benefit: plan.benefit, discountPercent: plan.discountPercent,
          dailyCap: plan.dailyCap, weeklyCap: plan.weeklyCap,
        },
      });
    }
  }

  const row = demoClubRow(def, opts, { userId: playerUserId, email: playerEmail });
  const jsonRow = {
    definition: row.definition as unknown as Prisma.InputJsonValue,
    options: row.options as unknown as Prisma.InputJsonValue,
    playerUserId: row.playerUserId,
    playerEmail: row.playerEmail,
  };
  await prisma.demoClub.upsert({
    where: { clubId: club.id },
    update: jsonRow,
    create: { clubId: club.id, ...jsonRow },
  });

  return {
    clubId: club.id,
    ownerEmail,
    playerEmail,
    members: totalMembres,
    tournaments: gabarits.length,
    registrations: totalInscriptions,
    openMatches: totalParties,
    reservations: totalResas,
    matches: totalMatchs,
    friendships: totalAmis,
    favorites: totalFavoris,
  };
}
