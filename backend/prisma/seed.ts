import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { seedDefaultOffers, seedDefaultSubscriptionPlans, DEFAULT_PACKAGE_OFFERS, DEFAULT_OFF_PEAK_HOURS } from '../src/utils/seedOffers';
import { seedSports } from '../src/utils/seedSports';
import { seedAnnouncements } from '../src/utils/announcementSeed';
import { SPONSORS, ecrireLogoSponsor } from '../src/utils/sponsorLogos';
import { DateTime } from 'luxon';
import { splitSharesCents } from '../src/services/match/matchShares';
import { planOccupancy } from '../src/services/prospectDemo/occupancyPlan';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  // 1. Catalogue de sports (idempotent) — la liste vit dans src/utils/seedSports.ts, partagée
  //    avec le moteur de décor de prod (prospectDemo/populate.ts) pour qu'ils ne dérivent pas.
  await seedSports(prisma);
  const padel = await prisma.sport.findUniqueOrThrow({ where: { key: 'padel' } });

  // Super-admin plateforme (idempotent) — nécessaire en PROD comme en dev.
  // En production, refuser le repli sur le mot de passe de dev (compte le plus puissant).
  if (process.env.NODE_ENV === 'production' && !process.env.SUPERADMIN_PASSWORD) {
    throw new Error('SUPERADMIN_PASSWORD doit être défini pour seeder en production (compte super-admin).');
  }
  // Adresse du super-admin : SUPERADMIN_EMAIL sur une installation tierce, la nôtre sinon.
  const superEmail = (process.env.SUPERADMIN_EMAIL || 'super@palova.fr').trim().toLowerCase();
  const superPassword = await bcrypt.hash(process.env.SUPERADMIN_PASSWORD ?? 'password123', 10);
  await prisma.user.upsert({
    where: { email: superEmail },
    update: { isSuperAdmin: true, password: superPassword, emailVerified: true, preferredSportId: padel.id },
    create: {
      email: superEmail,
      password: superPassword,
      firstName: 'Super',
      lastName: 'Admin',
      isSuperAdmin: true,
      emailVerified: true,
      preferredSportId: padel.id,
    },
  });

  // En PRODUCTION, on s'arrête ici : aucune donnée de démo (club-demo, terrains,
  // comptes password123, offres…) ne doit jamais exister en prod. Le catalogue de
  // sports + le super-admin ci-dessus suffisent à démarrer une plateforme vierge ;
  // les vrais clubs se créent ensuite via /clubs/new.
  if (process.env.NODE_ENV === 'production') {
    console.log('Seed prod : catalogue de sports + super-admin (aucune donnée de démo).');
    return;
  }

  // 2. Club de démo
  const club = await prisma.club.upsert({
    where: { id: 'club-demo' },
    // Branding Palova autoritaire pour la démo (bleu + mode clair/paper).
    update: {
      accentColor: '#096aca', defaultThemeMode: 'daylight', listTournamentsNationally: true, listOpenMatchesNationally: true, offPeakHours: DEFAULT_OFF_PEAK_HOURS,
      legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '90123456700018',
      legalRepresentative: 'Camille Dupont', legalEmail: 'contact@padel-arena-paris.fr',
      legalPhone: '0140000000', mediatorName: 'CM2C — Centre de médiation de la consommation de conciliateurs de justice', mediatorUrl: 'https://cm2c.net',
    },
    create: {
      id: 'club-demo',
      slug: 'padel-arena-paris',
      offPeakHours: DEFAULT_OFF_PEAK_HOURS,
      name: 'Padel Arena Paris',
      address: '12 rue du Padel, 75011 Paris',
      city: 'Paris',
      country: 'FR',
      timezone: 'Europe/Paris',
      accentColor: '#096aca',
      defaultThemeMode: 'daylight',
      listTournamentsNationally: true,
      listOpenMatchesNationally: true,
      legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '90123456700018',
      legalRepresentative: 'Camille Dupont', legalEmail: 'contact@padel-arena-paris.fr',
      legalPhone: '0140000000', mediatorName: 'CM2C — Centre de médiation de la consommation de conciliateurs de justice', mediatorUrl: 'https://cm2c.net',
    },
  });

  // 3. Le club active le padel
  const clubSport = await prisma.clubSport.upsert({
    where: { clubId_sportId: { clubId: club.id, sportId: padel.id } },
    update: {},
    create: { clubId: club.id, sportId: padel.id },
  });

  // 4. Ressources (anciens "terrains")
  // coverage: 'indoor'|'outdoor'|'semi' ; lighting = terrain éclairé (jouable le soir). Padel : pas de surface.
  const resources = [
    { id: 'court-1', name: 'Terrain 1', attributes: { coverage: 'indoor',  format: 'double', lighting: true }, price: 25 },
    { id: 'court-2', name: 'Terrain 2', attributes: { coverage: 'indoor',  format: 'double', lighting: true }, price: 25 },
    { id: 'court-3', name: 'Terrain 3', attributes: { coverage: 'outdoor', format: 'double', lighting: true }, price: 20 },
    { id: 'court-4', name: 'Terrain 4', attributes: { coverage: 'indoor',  format: 'single', lighting: true }, price: 18 },
    { id: 'court-5', name: 'Terrain 5', attributes: { coverage: 'outdoor', format: 'single', lighting: true }, price: 16 },
  ];
  for (const r of resources) {
    await prisma.resource.upsert({
      where: { id: r.id },
      update: { name: r.name, attributes: r.attributes, price: r.price },
      create: { id: r.id, clubId: club.id, clubSportId: clubSport.id, name: r.name, attributes: r.attributes, price: r.price },
    });
  }

  // 4b. Annonces de démo : 6 annonces qui exercent 6 des 7 apparences du kiosque
  // (docs/superpowers/specs/2026-08-03-annonces-canon-seed-design.md). Le 7e item du jeu
  // d'origine (motif « obliques ») a été retiré : le kiosque plafonne à 6 diapos
  // (kiosqueSlides(), frontend/lib/club/clubhouse.ts) et ne l'aurait jamais affiché.
  await seedAnnouncements(prisma, { id: club.id, slug: club.slug, accentColor: club.accentColor });
  // 4b bis. Partenaires : les MÊMES trois marques que le décor de démonstration, avec leurs
  // logos dessinés écrits dans le volume d'uploads.
  // ⚠️ Les deux entrées précédentes (« Babolat », « Decathlon ») pointaient sur dummyimage.com :
  // de vraies marques déposées dans un jeu de données fictif, et une image SERVIE PAR UN TIERS —
  // le mur des partenaires devenait vide dès qu'on développait hors ligne.
  await prisma.sponsor.deleteMany({ where: { clubId: club.id } });
  await prisma.sponsor.createMany({ data: SPONSORS.map((s, i) => ({
    clubId: club.id, name: s.name, logoUrl: ecrireLogoSponsor(s.name, s.color),
    offerText: s.offerText, offerCode: s.offerCode, sortOrder: i + 1, pinned: i === 0,
  })) });

  // 4c. Offres prépayées par défaut (cartes Padel/Squash) — idempotent.
  await seedDefaultOffers(prisma, club.id);
  await seedDefaultSubscriptionPlans(prisma, club.id);

  // 5. Comptes de démo — un par rôle (mot de passe commun : password123)
  const hashedPassword = await bcrypt.hash('password123', 10);

  // `role` = rôle staff (ClubMember). role = null → pas de back-office (simple joueur CLIENT).
  // Tous les comptes de démo reçoivent en plus une adhésion joueur (ClubMembership) au club :
  // les sections « compte » de /me/profile (portefeuille, méthodes de paiement, licence) sont
  // gardées par `slug && club && membership`, donc invisibles tant qu'on n'a pas d'adhésion —
  // on en crée une dès le seed pour les voir sans avoir à réserver d'abord.
  // ⚠️ `sex` est POSÉ, et posé d'accord avec le prénom. Il ne l'était pas : la base dev avait
  // hérité de valeurs arbitraires (Lucas Moreau en FEMALE, Sarah Petit en MALE), et comme aucun
  // écran n'affiche le sexe, une partie mixte parfaitement valide se lisait « deux hommes dans
  // la même équipe ». Une heure d'enquête le 2026-08-19 pour une donnée de test qui mentait.
  // ⚠️ Écrit AUSSI à la mise à jour, sinon les bases déjà semées gardent leur valeur fausse.
  const demoAccounts: Array<{ email: string; firstName: string; lastName: string; sex: 'MALE' | 'FEMALE'; role: 'OWNER' | 'ADMIN' | 'STAFF' | null; isSubscriber?: boolean; membershipNo?: string }> = [
    { email: 'test@palova.fr',    firstName: 'Jean',   lastName: 'Dupont',   sex: 'MALE',   role: 'OWNER', isSubscriber: true, membershipNo: 'PAR1001' }, // compte historique
    { email: 'owner@palova.fr',   firstName: 'Olivia', lastName: 'Martin',   sex: 'FEMALE', role: 'OWNER' },
    { email: 'admin@palova.fr',   firstName: 'Adam',   lastName: 'Bernard',  sex: 'MALE',   role: 'ADMIN' },
    { email: 'staff@palova.fr',   firstName: 'Sarah',  lastName: 'Petit',    sex: 'FEMALE', role: 'STAFF' },
    { email: 'joueur@palova.fr',  firstName: 'Lucas',  lastName: 'Moreau',   sex: 'MALE',   role: null,    membershipNo: 'PAR1002' },
  ];

  let testUserId = '';
  const userIds: Record<string, string> = {}; // email â†’ id, pour les rÃ©servations de dÃ©mo
  for (const acc of demoAccounts) {
    const u = await prisma.user.upsert({
      where: { email: acc.email },
      update: { emailVerified: true, sex: acc.sex },
      create: { email: acc.email, password: hashedPassword, firstName: acc.firstName, lastName: acc.lastName, sex: acc.sex, emailVerified: true },
    });
    if (acc.email === 'test@palova.fr') testUserId = u.id;
    userIds[acc.email] = u.id;
    if (acc.role) {
      await prisma.clubMember.upsert({
        where: { userId_clubId: { userId: u.id, clubId: club.id } },
        update: { role: acc.role },
        create: { userId: u.id, clubId: club.id, role: acc.role },
      });
    }
    // Adhésion joueur (ClubMembership) — distincte du rôle staff (ClubMember).
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: u.id, clubId: club.id } },
      update: { status: 'ACTIVE', isSubscriber: acc.isSubscriber ?? false, membershipNo: acc.membershipNo ?? null },
      create: { userId: u.id, clubId: club.id, status: 'ACTIVE', isSubscriber: acc.isSubscriber ?? false, membershipNo: acc.membershipNo ?? null },
    });
  }

  // 5a. Portefeuille de démo pour le compte historique (test@palova.fr) : un abonnement
  // Padel actif + un porte-monnaie partiellement consommé, pour que la section « Portefeuille »
  // de /me/profile affiche du contenu réel dès le seed. Idempotent (find-or-create, jamais de
  // doublon ni de suppression — un MemberPackage vendu est référencé par d'éventuels Payment).
  if (testUserId) {
    const DAY = 24 * 60 * 60 * 1000;
    const now = new Date();

    const walletTpl = await prisma.packageTemplate.findFirst({
      where: { clubId: club.id, name: DEFAULT_PACKAGE_OFFERS[0].name }, // « Carte Padel 10 parties » (WALLET)
    });
    if (walletTpl) {
      const existing = await prisma.memberPackage.findFirst({
        where: { clubId: club.id, userId: testUserId, templateId: walletTpl.id },
      });
      if (!existing) {
        await prisma.memberPackage.create({
          data: {
            clubId: club.id, userId: testUserId, templateId: walletTpl.id, kind: 'WALLET',
            amountTotal: walletTpl.walletAmount, amountRemaining: 104.5, // ~25,50 € déjà consommés
            purchasedAt: new Date(now.getTime() - 20 * DAY),
            expiresAt: new Date(now.getTime() + (walletTpl.validityDays ?? 180) * DAY),
          },
        });
      }
    }

    // Abonnement TOUTES HEURES : la couverture automatique par abonnement (Caisse/Planning)
    // doit être visible en démo sur n'importe quel créneau — un plan « heures creuses » ne
    // couvrirait rien tant que le club n'a pas de plages creuses configurées.
    const padelPlan = await prisma.subscriptionPlan.findFirst({
      where: { clubId: club.id, name: 'Abonnement Padel — illimité' },
    });
    if (padelPlan) {
      // Un seul abonnement actif pour le compte de démo, quel que soit le plan (idempotence).
      const existing = await prisma.subscription.findFirst({
        where: { clubId: club.id, userId: testUserId, status: 'ACTIVE' },
      });
      if (!existing) {
        await prisma.subscription.create({
          data: {
            clubId: club.id, userId: testUserId, planId: padelPlan.id, status: 'ACTIVE',
            startedAt: new Date(now.getTime() - 30 * DAY),
            expiresAt: new Date(now.getTime() + 330 * DAY), // ~11 mois restants
            periodPriceSnapshot: padelPlan.periodPrice,
            sportKeys: padelPlan.sportKeys, offPeakOnly: padelPlan.offPeakOnly,
            benefit: padelPlan.benefit, discountPercent: padelPlan.discountPercent,
            dailyCap: padelPlan.dailyCap, weeklyCap: padelPlan.weeklyCap,
          },
        });
      }
    }
  }

  // 6. Réservations de démo — la grille du club, son passé, et l'agenda de test@palova.fr.
  //
  // Le seed de base ne posait AUCUNE réservation : le planning admin, le tableau de bord
  // (occupation, file « À traiter », 3 prochaines), la Caisse (reste à encaisser) et
  // « Mon agenda » s'ouvraient vides, et il fallait réserver à la main avant de voir quoi
  // que ce soit.
  //
  // ⚠️ Ici, QUE des réservations PRIVATE : les parties ouvertes sont le domaine de
  //    `seed-open-matches.ts`, qui a son propre marqueur — deux seeds qui posent la même
  //    chose s'empileraient.
  // ⚠️ Rejouable : on efface d'abord ce qui porte NOTRE marqueur, jamais autre chose (ni les
  //    parties ouvertes du seed voisin, ni les cours, ni ce qu'un dev a réservé à la main).
  // ⚠️ On saute tout créneau DÉJÀ OCCUPÉ : la base n'a aucune contrainte d'intervalle, un
  //    chevauchement passerait sans bruit et le planning afficherait deux réservations au
  //    même endroit (même garde-fou que le décor de démo prospect, cf. `chevauche`).
  // ⚠️ Grille alignée sur la VRAIE grille vendable : durée 90 min (défaut padel — le
  //    `ClubSport` n'en déclare aucune) et pas de grille = la durée (`effectiveSlotStep`),
  //    origine à l'ouverture. Le club n'a pas de `weeklyHours`, donc `resolveWeeklyHours`
  //    retombe sur `openHour`/`closeHour` des terrains (8h–22h) → départs de 8h00 à 20h00.
  //    Un créneau hors grille serait affiché mais pas réservable, et brouillerait la lecture.
  {
    const RESA_MARKER = 'seed:reservations';
    const DURATION_MIN = 90;
    const OPEN_HOUR = 8;   // = Resource.openHour par défaut (cf. section 4)
    const CLOSE_HOUR = 22; // = Resource.closeHour par défaut
    const TZ = club.timezone || 'Europe/Paris';

    // Heure MURALE du club, jamais UTC : un setHours(20) sur une VM en UTC donnerait 22 h
    // heure club, et le créneau tomberait à côté de la grille.
    const parisAt = (day: number, minutes: number) =>
      DateTime.now().setZone(TZ).startOf('day').plus({ days: day, minutes }).toJSDate();

    const prix = new Map(resources.map((r) => [r.id, r.price]));
    const capacite = new Map(resources.map((r) => [r.id, r.attributes.format === 'single' ? 2 : 4]));

    await prisma.reservation.deleteMany({
      where: { resourceId: { in: resources.map((r) => r.id) }, notes: RESA_MARKER },
    });

    // Ce qui occupe déjà la grille et qui n'est PAS à nous (autres seeds, essais manuels).
    const occupes = (await prisma.reservation.findMany({
      where: {
        resourceId: { in: resources.map((r) => r.id) },
        status: { in: ['PENDING', 'CONFIRMED'] },
        startTime: { gte: parisAt(-30, 0) },
      },
      select: { resourceId: true, startTime: true, endTime: true },
    })).map((r) => ({ courtId: r.resourceId, a: r.startTime.getTime(), b: r.endTime.getTime() }));

    type Ligne = {
      id: string; courtId: string; start: Date; joueurs: string[]; // [0] = organisateur
      status: 'CONFIRMED' | 'CANCELLED'; paye: boolean;
    };
    const lignes: Ligne[] = [];

    /** Pose une réservation si son intervalle est libre sur ce terrain. */
    const poser = (l: Ligne) => {
      const a = l.start.getTime();
      const b = a + DURATION_MIN * 60_000;
      if (occupes.some((o) => o.courtId === l.courtId && a < o.b && b > o.a)) return;
      occupes.push({ courtId: l.courtId, a, b });
      lignes.push(l);
    };

    const T = userIds['test@palova.fr'];
    const O = userIds['owner@palova.fr'];
    const A = userIds['admin@palova.fr'];
    const S = userIds['staff@palova.fr'];
    const J = userIds['joueur@palova.fr'];

    // Départs de la grille, en minutes depuis minuit : 8h00, 9h30, 11h00, 12h30, 14h00,
    // 15h30, 17h00, 18h30, 20h00.
    const H = { midi: 750, soir: 1110, nuit: 1200 };

    // --- Les temps forts : l'agenda de test@palova.fr, posés AVANT la grille (qui les évite).
    // ⚠️ Aucun n'est payé : le compte de démo porte un abonnement Padel illimité, un paiement
    // CASH à son nom serait une donnée de test qui MENT. Laissés dus, ils donnent au contraire
    // de quoi voir la couverture automatique par abonnement au balayage de la Caisse.
    for (const t of [
      // À venir — « Mon agenda » de test@palova.fr
      { id: 'seed-resa-avenir-1', court: 'court-1', day: 1, min: H.nuit, joueurs: [T, J, A, S] },
      { id: 'seed-resa-avenir-2', court: 'court-3', day: 3, min: H.midi, joueurs: [T] },
      // … et une où il n'est qu'INVITÉ : Mon agenda = tout ce qui m'engage, titulaire OU
      // participant (cf. « Frontière Mon agenda / Parties »).
      { id: 'seed-resa-invite', court: 'court-2', day: 2, min: H.soir, joueurs: [J, T, O] },
      // Passé — historique de fiche joueur, et deux réservations encore dues.
      // ⚠️ On évite court-1 J-2 et court-2 J-3, occupés par seed-qa-fixtures.ts.
      { id: 'seed-resa-passee-1', court: 'court-1', day: -4, min: H.nuit, joueurs: [T, J, A, S] },
      { id: 'seed-resa-passee-2', court: 'court-2', day: -5, min: H.soir, joueurs: [T, J] },
    ]) {
      poser({ id: t.id, courtId: t.court, start: parisAt(t.day, t.min), joueurs: t.joueurs, status: 'CONFIRMED', paye: false });
    }
    // Une annulée : le planning, la Caisse et l'historique doivent aussi savoir l'afficher.
    poser({ id: 'seed-resa-annulee', courtId: 'court-2', start: parisAt(-1, H.nuit), joueurs: [T], status: 'CANCELLED', paye: false });

    // --- La grille de la semaine : ce qui rend un planning CRÉDIBLE (creux le matin, rush du
    // soir, week-end en journée) est une règle produit déjà écrite et testée — on la réutilise
    // au lieu d'en recopier une deuxième.
    // ⚠️ Huit jours devant : la fenêtre de réservation d'un non-abonné va jusqu'à J+7 INCLUS.
    // ⚠️ Sept jours derrière : de quoi remplir la Caisse et l'historique sans faire exploser
    //    le temps du seed.
    // ⚠️ La grille est portée par les QUATRE comptes autres que test@palova.fr : à la rotation
    //    sur les cinq, son « Mon agenda » comptait des dizaines d'entrées et devenait illisible.
    const startWeekday = DateTime.now().setZone(TZ).weekday;
    const opts = { courts: resources.length, openHour: OPEN_HOUR, closeHour: CLOSE_HOUR, durationMin: DURATION_MIN, startWeekday };
    // ⚠️ UN SEUL appel de 15 jours, décalé de -7, jamais deux appels recollés : le tirage de
    //    planOccupancy est déterministe SUR L'INDEX DU JOUR. Deux appels partant tous deux de
    //    l'index 0 donnaient une semaine passée COPIE EXACTE de la semaine à venir (mesuré :
    //    29/45 le samedi des deux côtés, terrain par terrain) — un club dont l'historique
    //    répète l'avenir. J-7 tombe le même jour de semaine qu'aujourd'hui, donc startWeekday
    //    est inchangé et les taux de remplissage restent alignés sur les bons jours.
    const grille = planOccupancy({ ...opts, days: 15 }).map((s) => ({ ...s, day: s.day - 7 }));
    const porteurs = [O, A, S, J];
    let k = 0;
    for (const s of grille) {
      const court = resources[s.courtIndex];
      const start = parisAt(s.day, s.minutes);
      const joue = start.getTime() + DURATION_MIN * 60_000 <= Date.now();
      poser({
        id: 'seed-resa-g' + s.day + '-' + s.minutes + '-' + s.courtIndex,
        courtId: court.id, start, joueurs: [porteurs[k % porteurs.length]], status: 'CONFIRMED',
        // Un créneau à venir n'est pas payé d'avance au comptoir ; et une sur six reste due
        // même après avoir été jouée — c'est ce qui alimente « À encaisser ».
        paye: joue && k % 6 !== 0,
      });
      k++;
    }

    // --- Écriture en trois requêtes. Les identifiants sont DÉTERMINISTES (pas de cuid) : c'est
    // ce qui permet de rattacher participants et paiements sans relire chaque ligne, donc
    // createMany au lieu de ~1000 allers-retours.
    await prisma.reservation.createMany({
      data: lignes.map((l) => ({
        id: l.id, resourceId: l.courtId, userId: l.joueurs[0],
        startTime: l.start, endTime: new Date(l.start.getTime() + DURATION_MIN * 60_000),
        status: l.status, type: 'COURT' as const, visibility: 'PRIVATE' as const,
        totalPrice: prix.get(l.courtId)!, notes: RESA_MARKER,
        cancelledAt: l.status === 'CANCELLED' ? new Date(l.start.getTime() - 6 * 3_600_000) : null,
      })),
    });

    // ⚠️ Les parts passent par splitSharesCents (source UNIQUE de la répartition d'un prix) :
    // somme des parts == prix exactement, l'arrondi porté par l'organisateur. Recopier un
    // price / n ici finirait par contredire ce que la Caisse réclame.
    // ⚠️ team/slot restent nuls, l'état normal d'une réservation privée : les places sont
    // DÉRIVÉES à la lecture (effectiveTeams), dans l'ordre des joinedAt — d'où des joinedAt
    // croissants, organisateur en premier.
    await prisma.reservationParticipant.createMany({
      data: lignes.flatMap((l) => {
        const parts = splitSharesCents(
          l.joueurs.map((_, i) => ({ isOrganizer: i === 0 })),
          Math.round(prix.get(l.courtId)! * 100),
          { frozen: false, capacity: capacite.get(l.courtId)! },
        );
        return l.joueurs.map((userId, i) => ({
          reservationId: l.id, userId, isOrganizer: i === 0, share: parts[i] / 100,
          joinedAt: new Date(l.start.getTime() - (l.joueurs.length - i) * 3_600_000),
        }));
      }),
    });

    // ⚠️ Sans paiements, la Caisse s'ouvre sur une ardoise à quatre chiffres (le reste dû se
    // calcule depuis la table Payment) et « Ventes & journée » n'a rien à montrer.
    const payees = lignes.filter((l) => l.paye);
    await prisma.payment.createMany({
      data: payees.map((l, i) => ({
        reservationId: l.id, clubId: club.id, amount: prix.get(l.courtId)!,
        method: i % 3 === 0 ? ('CARD' as const) : ('CASH' as const), status: 'CAPTURED' as const,
        createdAt: new Date(l.start.getTime() + DURATION_MIN * 60_000),
      })),
    });

    console.log('Réservations de démo : ' + lignes.length + ' posées (dont ' + payees.length + ' encaissées).');
  }

  console.log('Seed dev terminé (club démo + comptes de test + réservations).');
}

main().finally(() => prisma.$disconnect());
