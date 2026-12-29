/**
 * Écosystème de DÉMONSTRATION — destiné à une base de PRODUCTION tenue PRIVÉE
 * (verrou Basic Auth `SITE_USER`/`SITE_PASS`), pour présenter Palova à un club prospect.
 *
 * Pourquoi un script distinct de `seed-demo.ts` : celui-là refuse de tourner en production
 * (données de dev, mot de passe `password123`, clubs aux noms de villes réelles). Celui-ci
 * est pensé POUR la prod : mot de passe imposé par l'environnement, noms de clubs inventés,
 * aucune page légale publiée (voir plus bas), et surtout RÉVERSIBLE en une commande.
 *
 * Ce qu'il peuple — les deux surfaces de la démo :
 *  1. La LANDING plateforme (palova.fr) : l'annuaire, la carte de France, le calendrier
 *     national des tournois et les parties ouvertes nationales. Un club n'y apparaît que
 *     s'il est ACTIVE + `listedInDirectory` + socle légal complet (services/club/legalSocle.ts),
 *     et chaque rail a son propre opt-in (`listTournamentsNationally`,
 *     `listOpenMatchesNationally`) — les trois sont posés ici.
 *  2. Le CLUB VITRINE `demo` (« Padel Club Démo ») : club-house personnalisé, terrains,
 *     membres, tournois, animations, parties ouvertes, grille de réservation déjà occupée.
 *
 * ⚠️ **CORRIGÉ le 2026-08-05** — ce fichier affirmait : « aucune page légale n'est publiée
 * (pas de `ClubPage`), donc aucune mention légale fictive n'est rendue publique ». C'EST FAUX,
 * et ça a été vérifié en production : `getPublicPage` replie EN PERMANENCE sur le modèle
 * Palova rendu avec les valeurs du club (`clubPageTemplates.ts` injecte raison sociale, SIRET
 * et directeur de la publication), qu'une `ClubPage` existe ou non. Ne pas en créer n'empêche
 * donc rien du tout. Le socle porte désormais des libellés qui DISENT la fiction
 * (« aucun — établissement fictif ») au lieu de l'imiter : le filtre `LEGAL_SOCLE_WHERE` ne
 * teste que « non nul », jamais le format. Le site peut ainsi être ouvert sans publier de
 * fausses mentions légales.
 *
 * ⚠️ Toutes les dates sont RELATIVES à l'instant d'exécution et calculées en heure de PARIS
 * (la VM tourne en UTC : un `setHours(18)` y produirait un créneau à 20 h heure club).
 * Rejouer le script la veille d'un rendez-vous suffit à remettre tout l'écosystème en avant.
 *
 * Rejouable : upsert sur clubs/comptes/adhésions ; le contenu daté (tournois, animations,
 * parties ouvertes, réservations, annonces) est effacé puis recréé — uniquement celui qui
 * porte notre marqueur, jamais ce qui aurait été saisi à la main.
 *
 * Lancement (dossier backend/, ou `docker compose exec backend` en prod) :
 *   DEMO_PASSWORD='…' npx ts-node prisma/seed-prod-demo.ts            # peupler / rafraîchir les 6
 *   DEMO_PASSWORD='…' npx ts-node prisma/seed-prod-demo.ts --slugs=demo   # … ce club-là seulement
 *
 * ⚠️ EN PRODUCTION, toujours `--slugs=demo` : les cinq clubs comparses y ont été SUPPRIMÉS le
 * 2026-08-05 (décision d'Emil avant l'ouverture au pilote). Un rejeu sans filtre les recrée, et
 * ils repartent dans l'annuaire public et le calendrier national (`listedInDirectory: true`).
 *   npx ts-node prisma/seed-prod-demo.ts --eteindre                   # retirer des surfaces plateforme
 *   npx ts-node prisma/seed-prod-demo.ts --allumer                    # les y remettre
 *   npx ts-node prisma/seed-prod-demo.ts --purger                     # supprimer les 6 clubs de démo
 *   npx ts-node prisma/seed-prod-demo.ts --purger --slugs=a,b --essai # RÉPÉTITION : annule tout à la fin
 *   npx ts-node prisma/seed-prod-demo.ts --purger --slugs=a,b         # supprimer ces clubs-là, définitivement
 *
 * ⚠️ `--slugs=` vise EXACTEMENT ce qu'on lui donne, y compris un club hors démo (le vieux club
 * de test, par exemple). Toujours répéter avec `--essai` d'abord : la purge tourne en entier,
 * dans une transaction, et annule — c'est le seul moyen de savoir sur les VRAIES données si une
 * contrainte de clé étrangère va la bloquer.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as fs from 'fs';
import * as path from 'path';
import { ANNOUNCEMENTS_DIR } from '../src/utils/uploads';
import { parsePurgeSlugs, parseSeedSlugs, parsePurgeDomains, parsePurgeAccounts, memberWhere, accountWhere } from '../src/utils/purgeTargets';
import { demoPasswordsFromEnv, DemoPasswords } from '../src/services/prospectDemo/passwords';
// ⚠️ Ces deux constantes sont PARTAGÉES avec le service de démonstrations par prospect
// (`src/services/prospectDemo/markers.ts`) : ce sont des critères de purge, et deux valeurs
// divergentes laisseraient du contenu orphelin derrière elles.
import { DEMO_EMAIL_DOMAIN } from '../src/services/prospectDemo/markers';
// Le moteur de peuplement : ce script en est l'un des DEUX appelants (l'autre est le service
// de démonstrations par prospect). Les gabarits du décor y vivent aussi — deux copies
// dériveraient, et ce sont des critères de purge.
import { populateDemoClub, phoneFor, TOURNAMENTS_VITRINE, TournamentTemplate } from '../src/services/prospectDemo/populate';
import { ProspectDemoDefinition } from '../src/services/prospectDemo/definition';
import { weeklyFromLegacy } from '../src/services/reservation/openingHours';

/** Message de sortie de la transaction d'essai — annuler une transaction Prisma demande de
 *  lever ; l'appelant reconnaît celui-ci et le traite comme un succès. */
const ESSAI_ROLLBACK = '__essai_annule__';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

type Gender = 'MEN' | 'WOMEN' | 'MIXED';

interface ClubDef {
  slug: string; name: string; city: string; postalCode: string;
  department: string; departmentCode: string; region: string;
  lat: number; lng: number;
  accent: string; theme: 'daylight' | 'floodlit';
  tint: 'brume' | 'sable' | 'neige' | 'sauge' | 'lavande' | 'terre' | 'ardoise';
  font: 'sport' | 'classique' | 'neon' | 'ronde';
  /** Effectif du club. ⚠️ Plancher imposé par les tournois : un binôme MESSIEURS consomme
   *  2 hommes, donc un tableau de N binômes exige 2N hommes = N×4 membres au total. Sous ce
   *  seuil, les inscriptions s'arrêtent en silence et le tournoi s'affiche « 6/12 ». */
  tagline: string; founded: number; members: number;
  /** Club présenté en démo : contenu enrichi (annonces, animations, partenaires, grille remplie). */
  vitrine?: boolean;
}

/**
 * Six clubs : le vitrine + cinq comparses qui donnent du corps à l'annuaire et à la carte.
 * Noms volontairement INVENTÉS et villes réparties loin de la zone du prospect — un club qui
 * reconnaît un faux voisin perd confiance en une seconde. Accents pris dans les 24 teintes
 * validées de `frontend/lib/theme/clubAccents.ts` (contraste garanti), une famille par club.
 */
const CLUBS: ClubDef[] = [
  { slug: 'demo', name: 'Padel Club Démo', city: 'Bordeaux', postalCode: '33000',
    department: 'Gironde', departmentCode: '33', region: 'Nouvelle-Aquitaine', lat: 44.8378, lng: -0.5792,
    accent: '#096aca', theme: 'daylight', tint: 'brume', font: 'sport',
    tagline: 'Le padel, tous les jours, à deux pas du centre.', founded: 2019, members: 88, vitrine: true },
  { slug: 'rive-gauche-padel', name: 'Rive Gauche Padel', city: 'Paris', postalCode: '75013',
    department: 'Paris', departmentCode: '75', region: 'Île-de-France', lat: 48.8322, lng: 2.3561,
    accent: '#a2479c', theme: 'floodlit', tint: 'ardoise', font: 'neon',
    tagline: 'Six terrains couverts, ouverts jusqu’à minuit.', founded: 2021, members: 36 },
  { slug: 'les-terrains-du-nord', name: 'Les Terrains du Nord', city: 'Lille', postalCode: '59000',
    department: 'Nord', departmentCode: '59', region: 'Hauts-de-France', lat: 50.6292, lng: 3.0573,
    accent: '#5c6c7e', theme: 'daylight', tint: 'neige', font: 'classique',
    tagline: 'Le club où l’on joue par tous les temps.', founded: 2018, members: 36 },
  { slug: 'padel-estuaire', name: 'Padel Estuaire', city: 'Nantes', postalCode: '44200',
    department: 'Loire-Atlantique', departmentCode: '44', region: 'Pays de la Loire', lat: 47.2072, lng: -1.5536,
    accent: '#007a3d', theme: 'daylight', tint: 'brume', font: 'ronde',
    tagline: 'Padel et convivialité au bord de l’eau.', founded: 2022, members: 36 },
  { slug: 'confluence-padel', name: 'Confluence Padel', city: 'Lyon', postalCode: '69002',
    department: 'Rhône', departmentCode: '69', region: 'Auvergne-Rhône-Alpes', lat: 45.7405, lng: 4.8188,
    accent: '#be3e1e', theme: 'floodlit', tint: 'terre', font: 'sport',
    tagline: 'Le rendez-vous padel de la presqu’île.', founded: 2020, members: 36 },
  { slug: 'baie-des-anges-padel', name: 'Baie des Anges Padel', city: 'Nice', postalCode: '06000',
    department: 'Alpes-Maritimes', departmentCode: '06', region: 'Provence-Alpes-Côte d’Azur', lat: 43.7102, lng: 7.2620,
    accent: '#816800', theme: 'daylight', tint: 'neige', font: 'classique',
    tagline: 'Jouer face à la mer, toute l’année.', founded: 2017, members: 36 },
];

/**
 * Deux tournois par club comparse — de quoi remplir le calendrier national, pas plus.
 *
 * ⚠️ Reste ICI, contrairement aux gabarits du club vitrine (`TOURNAMENTS_VITRINE`, dans le
 * moteur) : ces tournois n'existent que pour donner du corps aux surfaces d'agrégation de
 * cet écosystème. Un club de prospect n'en a aucun usage.
 */
const TOURNAMENTS_AUTRES: TournamentTemplate[] = [
  { name: 'Open Messieurs', category: 'P100', gender: 'MEN', status: 'PUBLISHED', startInDays: 11, maxTeams: 12, confirmed: 8, wait: 1, fee: 25 },
  { name: 'Mixte du club', category: 'P50', gender: 'MIXED', status: 'PUBLISHED', startInDays: 25, maxTeams: 8, confirmed: 6, wait: 0, fee: 20 },
];

const DEMO_SLUGS = CLUBS.map((c) => c.slug);

// ---------------------------------------------------------------------------
// Modes réversibles
// ---------------------------------------------------------------------------

/**
 * Retire les clubs de démo de TOUTES les surfaces d'agrégation d'un coup (annuaire, carte,
 * calendrier national, parties nationales) sans rien supprimer. Les clubs restent joignables
 * par leur sous-domaine — c'est le geste du jour où un vrai club arrive sur la plateforme.
 */
async function eteindre(): Promise<void> {
  const r = await prisma.club.updateMany({
    where: { slug: { in: DEMO_SLUGS } },
    data: { listedInDirectory: false, listTournamentsNationally: false, listOpenMatchesNationally: false },
  });
  console.log(`✔ ${r.count} club(s) de démo retiré(s) de l'annuaire, du calendrier national et des parties nationales.`);
  console.log('  (rien n\'est supprimé : `--allumer` fait le chemin inverse)');
}

async function allumer(): Promise<void> {
  const r = await prisma.club.updateMany({
    where: { slug: { in: DEMO_SLUGS } },
    data: { listedInDirectory: true, listTournamentsNationally: true, listOpenMatchesNationally: true },
  });
  console.log(`✔ ${r.count} club(s) de démo remis sur les surfaces plateforme.`);
}

/**
 * Suppression définitive.
 *
 * ⚠️ Le critère n'est PAS « tout compte @demo.palova.fr » : d'autres scripts ont pu semer des
 * comptes sur ce domaine (la base de dev en portait 42, rattachés à un tout autre club), et
 * une purge par domaine seul les emporterait. Le critère est donc DOUBLE — appartenir à un
 * club de démo ET porter le domaine de démo — ce qui épargne aussi bien ces comptes-là qu'un
 * vrai joueur qui aurait rejoint un club de démo avec sa propre adresse.
 *
 * Ordre imposé : on RELÈVE les comptes concernés d'abord (après suppression des clubs, les
 * adhésions ont disparu et le lien est perdu), on supprime les clubs (cascade sur terrains →
 * réservations, tournois, animations, annonces…), les comptes ensuite. Plusieurs relations
 * joueur sont en `onDelete: Restrict` : un compte encore rattaché ailleurs fait échouer sa
 * suppression, et c'est voulu — un refus clair vaut mieux qu'une perte muette.
 */
async function purger(slugs: string[], domaines: string[], comptes: string[], essai: boolean): Promise<void> {
  const clubs = await prisma.club.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  const clubIds = clubs.map((c) => c.id);
  // Un slug qui ne correspond à rien est un REFUS, pas un silence : sur une suppression
  // définitive, « je n'ai rien trouvé » doit s'entendre, sinon une faute de frappe passe pour
  // un succès et le club visé reste en ligne.
  const introuvables = slugs.filter((s) => !clubs.some((c) => c.slug === s));
  if (introuvables.length) {
    throw new Error(`Slug(s) introuvable(s) : ${introuvables.join(', ')} (déjà supprimé ? faute de frappe ?)`);
  }
  console.log(`Clubs visés (${clubs.length}) : ${clubs.map((c) => c.slug).join(', ')}`);
  // Les affiches générées par seedAnnouncements ne sont pas couvertes par la cascade Prisma
  // (ce sont des fichiers sur disque, pas des lignes en base) — les retirer explicitement,
  // sinon la promesse de réversibilité en une commande de --purger devient fausse.
  // ⚠️ Jamais en essai : un fichier effacé ne revient pas avec l'annulation de la transaction,
  // et l'essai ne doit RIEN laisser derrière lui.
  if (!essai && fs.existsSync(ANNOUNCEMENTS_DIR)) {
    for (const c of clubs) {
      for (const f of fs.readdirSync(ANNOUNCEMENTS_DIR).filter((f) => f.startsWith(`demo-${c.slug}-`))) {
        fs.unlinkSync(path.join(ANNOUNCEMENTS_DIR, f));
      }
    }
  }
  console.log(`Domaines de compte emportés : ${domaines.join(', ')}`);
  const where = memberWhere(clubIds, domaines);
  const [membres, staff] = await Promise.all([
    prisma.clubMembership.findMany({ where, select: { userId: true } }),
    prisma.clubMember.findMany({ where, select: { userId: true } }),
  ]);
  // Comptes nommés (`--comptes=`) : ceux qui ne sont rattachés à aucun club visé et qu'aucun
  // critère de domaine ne rattraperait — reliquats du seed principal, par exemple.
  const nommes = comptes.length
    ? await prisma.user.findMany({ where: accountWhere(comptes), select: { id: true, email: true } })
    : [];
  if (comptes.length) {
    console.log(`Comptes nommés trouvés (${nommes.length}/${comptes.length}) : ${nommes.map((u) => u.email).join(', ') || '—'}`);
    // ⚠️ Un super-admin demandé est écarté par `accountWhere`, silencieusement du point de vue
    // SQL : on le dit à voix haute, sinon l'écart entre demandé et trouvé passe inaperçu.
    const absents = comptes.filter((e) => !nommes.some((u) => u.email.toLowerCase() === e));
    if (absents.length) console.log(`  (ignorés — inexistants ou super-admin : ${absents.join(', ')})`);
  }
  const userIds = [...new Set([...membres, ...staff].map((m) => m.userId).concat(nommes.map((u) => u.id)))];

  const resources = await prisma.resource.findMany({ where: { clubId: { in: clubIds } }, select: { id: true } });
  const resourceIds = resources.map((r) => r.id);

  // ⚠️ TOUT en une transaction : une purge à moitié faite en production laisserait un club
  // sans ses terrains, invisible et irréparable. Elle échoue en bloc ou elle réussit.
  const compte = await prisma.$transaction(async (tx) => {
    // Trois familles tiennent leur parent en `onDelete: Restrict` alors que le club les
    // emporte en `Cascade` : la suppression du club déclenche les deux chemins et Postgres
    // refuse. On retire donc les enfants d'abord, dans cet ordre.
    //   • réservations et séries → terrain (schema l.933 et l.1592)
    //   • carnets vendus → modèle de carnet (l.1126)
    //   • abonnements souscrits → formule (l.1197)
    // Les deux dernières ne concernent pas les clubs de démo (aucune vente) mais bloquent net
    // un club réellement exploité, comme le vieux club de test `padel-arena-paris`.
    await tx.reservationSeries.deleteMany({ where: { resourceId: { in: resourceIds } } });
    await tx.reservation.deleteMany({ where: { resourceId: { in: resourceIds } } });
    await tx.memberPackage.deleteMany({ where: { clubId: { in: clubIds } } });
    await tx.subscription.deleteMany({ where: { clubId: { in: clubIds } } });
    // Les sessions d'usurpation tiennent leur CIBLE en `Restrict` : c'est une trace d'audit,
    // volontairement protégée. Un compte de démonstration usurpé pendant une présentation
    // bloquait donc sa propre suppression. On retire ses sessions — jamais celles où le
    // super-admin est l'acteur, puisqu'il n'est de toute façon jamais supprimé.
    await tx.impersonationSession.deleteMany({ where: { targetUserId: { in: userIds } } });

    const deletedClubs = await tx.club.deleteMany({ where: { id: { in: clubIds } } });
    // ⚠️ `isSuperAdmin: false` répété ici, en plus d'`accountWhere` : c'est la dernière barrière
    // avant l'irréparable, et elle doit tenir même si les ids viennent d'ailleurs (adhésions).
    const deletedUsers = await tx.user.deleteMany({ where: { id: { in: userIds }, isSuperAdmin: false } });
    if (essai) {
      console.log(`  [à blanc] ${deletedClubs.count} club(s) et ${deletedUsers.count} compte(s) supprimables — annulation.`);
      // Sortir par une erreur est le SEUL moyen d'annuler une transaction Prisma : le message
      // est reconnu par l'appelant, qui le traite comme un succès.
      throw new Error(ESSAI_ROLLBACK);
    }
    return { clubs: deletedClubs.count, users: deletedUsers.count };
  }, { timeout: 120_000 });

  console.log(`✔ Purge terminée : ${compte.clubs} club(s), ${compte.users} compte(s) de démonstration.`);
  console.log(`  (les comptes @${DEMO_EMAIL_DOMAIN} rattachés à d'autres clubs sont intacts)`);
}

// ---------------------------------------------------------------------------
// Peuplement
// ---------------------------------------------------------------------------

async function peupler(slugs: string[]): Promise<void> {
  // ⚠️ Les DEUX mots de passe, par le lecteur partagé : le staff garde le sien, les joueurs
  // prennent celui qu'on ANNONCE (bandeau du site de démonstration). Une lecture à la main ici
  // laisserait ce script poser l'ancien mot de passe unique sur le club vitrine — le plus
  // visité de tous — jusqu'à la remise à neuf suivante.
  let passwords: DemoPasswords;
  try {
    passwords = demoPasswordsFromEnv();
  } catch {
    throw new Error(
      'DEMO_PASSWORD manquant ou trop court (12 caractères minimum).\n'
      + 'Ces comptes vivent en PRODUCTION : pas de mot de passe de dev ici.\n'
      + "Exemple :  DEMO_PASSWORD='…' npx ts-node prisma/seed-prod-demo.ts",
    );
  }

  let totalMembres = 0, totalTournois = 0, totalInscriptions = 0, totalParties = 0, totalResas = 0, totalMatchs = 0;
  let totalAmis = 0, totalFavoris = 0;
  // ⚠️ L'adresse du compte JOUEUR du club vitrine : « Résultats à saisir » et « à confirmer »
  // sont des surfaces PAR JOUEUR — sans elle, on ne sait pas avec quoi se connecter pour les
  // montrer. Repli sur l'adresse historique si le club vitrine n'est pas dans le lot.
  let vitrinePlayerEmail = `lucas.martin.00@${DEMO_EMAIL_DOMAIN}`;

  let clubsSemes = 0;
  for (let c = 0; c < CLUBS.length; c++) {
    const def = CLUBS[c];
    // ⚠️ On saute APRÈS avoir pris l'index, jamais en filtrant `CLUBS` : `c` alimente
    // `memberScope`, donc les ADRESSES des comptes fictifs. Un tableau filtré décalerait les
    // index, le script créerait un jeu de comptes en double et laisserait les anciens
    // orphelins — en production.
    if (!slugs.includes(def.slug)) continue;
    clubsSemes++;
    const courtCount = def.vitrine ? 5 : 4;

    // Fiche construite À LA MAIN, sans passer par `validateDefinition` : celle-ci PRÉFIXE le
    // slug (`demo-…`), ce qui vaut pour un club de prospect mais renommerait les six clubs de
    // cet écosystème. Les données d'ici sont sûres, elles n'ont rien à valider.
    const fiche: ProspectDemoDefinition = {
      slug: def.slug,
      name: def.name,
      address: `${10 + c} avenue des Sports`,
      city: def.city,
      postalCode: def.postalCode,
      accent: def.accent,
      // ⚠️ Semaine 8 h – 22 h explicite : `demoClubData` pose `weeklyHours` sur le club, et une
      // semaine vide fermerait les sept jours. C'est la traduction des `openHour`/`closeHour`
      // que ce script posait sur chaque terrain avant l'arrivée des horaires par jour.
      weeklyHours: weeklyFromLegacy(8, 22),
      courts: Array.from({ length: courtCount }, (_, i) => {
        const n = i + 1;
        return {
          name: `Terrain ${n}`,
          coverage: (n <= 3 ? 'indoor' : n === 4 ? 'semi' : 'outdoor') as 'indoor' | 'semi' | 'outdoor',
          price: n <= 3 ? 25 : 20,
          offPeakPrice: n <= 3 ? 20 : 16,
          format: (n === courtCount && def.vitrine ? 'single' : 'double') as 'single' | 'double',
        };
      }),
    };

    const r = await populateDemoClub(prisma, fiche, {
      ...passwords,
      members: def.members,
      vitrine: !!def.vitrine,
      tournaments: def.vitrine
        ? TOURNAMENTS_VITRINE
        : TOURNAMENTS_AUTRES.map((t) => ({ ...t, status: 'PUBLISHED' as const })),
      phoneSeed: c,
      // ⚠️ Adresses HISTORIQUES : l'index du club pour les membres, aucun suffixe pour le
      // staff. Un autre discriminant créerait des comptes en double à chaque rejeu et
      // laisserait les anciens orphelins en production.
      memberScope: String(c),
      staffScope: '',
      clubOverrides: {
        department: def.department, departmentCode: def.departmentCode, region: def.region,
        latitude: def.lat, longitude: def.lng,
        defaultThemeMode: def.theme, backgroundTint: def.tint, titleFont: def.font,
        tagline: def.tagline, foundedYear: def.founded,
        openingHoursText: 'Tous les jours, 8 h – 22 h',
        contactPhone: phoneFor(c, 1), legalPhone: phoneFor(c, 0),
        description: `Club de padel à ${def.city} — ${def.tagline}`,
        presentationText: `Le ${def.name} accueille joueuses et joueurs de tous niveaux depuis ${def.founded}. `
          + 'Terrains couverts et extérieurs, cours collectifs, tournois homologués et animations toute l’année. '
          + 'Réservation en ligne, paiement au club ou par carnet.',
        // ⚠️ Contrairement à un club de prospect, l'écosystème de démonstration EXISTE pour
        // peupler les surfaces d'agrégation : c'est tout son objet.
        listedInDirectory: true, listTournamentsNationally: true, listOpenMatchesNationally: true,
        // ⚠️ Ces clubs ne sont pas des clients : jamais facturés, jamais comptés dans un palier.
        billingExempt: true,
      },
    });

    totalMembres += r.members;
    totalTournois += r.tournaments;
    totalInscriptions += r.registrations;
    totalParties += r.openMatches;
    totalResas += r.reservations;
    totalMatchs += r.matches;
    totalAmis += r.friendships;
    totalFavoris += r.favorites;
    if (def.vitrine) vitrinePlayerEmail = r.playerEmail;
    console.log(`✔ ${def.name.padEnd(24)} ${def.city.padEnd(10)} — ${courtCount} terrains, ${r.members} membres, ${r.tournaments} tournois, ${r.openMatches} parties ouvertes`);
  }

  console.log(`\nÉcosystème de démonstration prêt : ${clubsSemes} clubs, ${totalMembres} membres, `
    + `${totalTournois} tournois (${totalInscriptions} inscriptions), ${totalParties} parties ouvertes, `
    + `${totalResas} réservations, ${totalMatchs} matchs, `
    + `${totalAmis} amitiés et ${totalFavoris} favoris.`);
  // ⚠️ DEUX mots de passe depuis le 2026-08-11, et le récapitulatif doit le dire : annoncer
  // « mot de passe = $DEMO_PASSWORD » pour tout le monde enverrait quelqu'un essayer celui du
  // staff sur un compte joueur — et surtout laisserait croire que celui qu'on donne au prospect
  // ouvre aussi le back-office. C'est précisément ce que la séparation empêche.
  const motDePasseJoueur = passwords.playerPassword ? '$DEMO_PLAYER_PASSWORD' : '$DEMO_PASSWORD (non séparé)';
  console.log('\n=== COMPTES DE DÉMONSTRATION ===');
  console.log(`  --- Équipe du club (mot de passe = $DEMO_PASSWORD, jamais annoncé au prospect) ---`);
  console.log(`  Gérant du club vitrine   : gerant.demo@${DEMO_EMAIL_DOMAIN}   → /admin (tous droits, aussi juge-arbitre)`);
  console.log(`  Admin du club            : admin@${DEMO_EMAIL_DOMAIN}         → /admin`);
  console.log(`  Accueil (STAFF)          : accueil@${DEMO_EMAIL_DOMAIN}       → /admin, droits réduits`);
  console.log(`  Gérants des autres clubs : gerant.<slug>@${DEMO_EMAIL_DOMAIN}`);
  console.log(`  --- Joueuses et joueurs (mot de passe = ${motDePasseJoueur}) ---`);
  console.log(`  Joueur du club vitrine   : ${vitrinePlayerEmail}   → historique, résultats à saisir et à confirmer`);
  console.log(`  Autres joueuses/joueurs  : <prenom>.<nom>.0<k>@${DEMO_EMAIL_DOMAIN}  (ex. lucas.martin.00@${DEMO_EMAIL_DOMAIN})`);
  if (!passwords.playerPassword) {
    console.log(`  ⚠️ DEMO_PLAYER_PASSWORD non posée : les joueurs gardent le mot de passe du staff,`);
    console.log(`     et le bandeau de connexion du site de démonstration ne s'affiche PAS.`);
  }
  console.log('\nÀ FAIRE À LA MAIN avant la présentation (ce qu\'un script ne peut pas inventer) :');
  console.log('  • Logo + photo de couverture du club vitrine (/admin/settings) — le reste du branding est déjà posé.');
  // ⚠️ Cette liste conseillait aussi de « lancer le tableau du tournoi Open Messieurs » via
  // /admin/tournaments/<id>/tableaux, avec l'écran TV /tournois/<id>/ecran. Retiré le
  // 2026-08-05 : ces surfaces ont été ÔTÉES du site le 2026-08-03 (décision d'Emil, cf.
  // CLAUDE.md « Surfaces de tableau retirées du site »). Le code des routes existe toujours,
  // mais plus aucun lien n'y mène — la consigne envoyait donc préparer une démo invisible.
  // Ne pas la remettre sans avoir d'abord rebranché les surfaces.
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  // `--slugs=` et `--essai` qualifient `--purger` : on cherche donc le mode parmi les options
  // connues, sans supposer qu'il arrive en premier.
  const mode = argv.find((a) => ['--eteindre', '--allumer', '--purger'].includes(a));
  if (mode === '--eteindre') return eteindre();
  if (mode === '--allumer') return allumer();
  if (mode === '--purger') {
    try {
      return await purger(
        parsePurgeSlugs(argv, DEMO_SLUGS),
        parsePurgeDomains(argv, DEMO_EMAIL_DOMAIN),
        parsePurgeAccounts(argv),
        argv.includes('--essai'),
      );
    } catch (err) {
      // L'essai s'annule en levant : c'est un succès, pas un échec.
      if ((err as Error).message === ESSAI_ROLLBACK) {
        console.log('✔ Essai terminé — RIEN n\'a été supprimé. Relancez sans --essai pour exécuter.');
        return;
      }
      throw err;
    }
  }
  const connues = ['--slugs=', '--domaines=', '--comptes='];
  const inconnu = argv.find((a) => a.startsWith('--') && !connues.some((c) => a.startsWith(c)) && a !== '--essai');
  if (inconnu) throw new Error(`Option inconnue : ${inconnu} (attendu : --eteindre | --allumer | --purger [--slugs=a,b] [--domaines=x.fr] [--comptes=a@b.fr] [--essai])`);
  return peupler(parseSeedSlugs(argv, DEMO_SLUGS));
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
