import 'dotenv/config';
import bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, ScoreFormat, TournamentGender } from '@prisma/client';
import { TournamentDrawService } from '../src/services/tournamentDraw/tournamentDraw.service';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });
const drawService = new TournamentDrawService();

const CLUB_ID = 'club-demo';
const NAME_PREFIX = '[EXEMPLE]';
/** Ancien préfixe : nettoyé lui aussi pour que le script reste rejouable sans accumulation. */
const LEGACY_PREFIXES = ['[TEST TABLEAUX]'];

const FIRST_NAMES = [
  'Lucas', 'Emma', 'Hugo', 'Lea', 'Nathan', 'Chloe', 'Louis', 'Manon', 'Gabriel', 'Camille',
  'Arthur', 'Ines', 'Jules', 'Sarah', 'Adam', 'Julia', 'Raphael', 'Zoe', 'Ethan', 'Alice',
  'Tom', 'Lina', 'Noah', 'Jade', 'Leo', 'Rose', 'Sacha', 'Nina', 'Mael', 'Anna',
];
const LAST_NAMES = [
  'Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon',
  'Laurent', 'Michel', 'Garcia', 'David', 'Bertrand', 'Roux', 'Vincent', 'Fournier', 'Morel', 'Girard',
];

/**
 * Un exemple par cas de figure du guide fédéral, du minimum au plus gros tableau courant.
 *
 * ⚠️ **`note` dit ce que la FÉDÉRATION conseille, pas ce que Palova fait.** Aux petits
 * effectifs (4-7 et 9-11), le guide recommande des POULES — que Palova ne sait pas encore
 * composer : le moteur ne connaît qu'un format, le TMC routé. Ces exemples montrent donc ce
 * que l'application produit AUJOURD'HUI pour ces effectifs, et l'écart se lit d'un coup
 * d'œil. C'est exactement le trou que le lot « poules » comblerait.
 *
 * ⚠️ **Où s'arrête chaque exemple, et pourquoi ça compte.**
 *
 * Un tableau LANCÉ fige sa composition : les étapes 01 à 03 du cockpit se verrouillent, et
 * tous les réglages du tirage — mode, têtes de série protégées — deviennent **invisibles**.
 * Avec huit exemples tous lancés, il n'existait donc AUCUN écran où les voir, et on pouvait
 * croire qu'ils n'existaient pas. D'où trois exemples qui s'arrêtent avant :
 *
 *  - `a-composer` : rien n'est tiré. C'est le seul état où l'on voit « Comment tirer » et
 *    « Têtes de série protégées », et où le bouton « Faire le tirage » a un sens.
 *  - `compose`    : tiré mais pas lancé. La composition s'affiche place par place, on peut
 *    échanger deux paires, recomposer, ou lancer la cérémonie devant la salle.
 *  - `lance`      : le jour J et les résultats (l'état des huit exemples d'origine).
 */
type Stage = 'a-composer' | 'compose' | 'lance';

/** Le stade se lit dans le NOM du tournoi : c'est la seule chose visible depuis la liste. */
const STAGE_SUFFIX: Record<Stage, string> = {
  'a-composer': ' — à composer',
  compose: ' — tiré, pas lancé',
  lance: '',
};
const STAGE_LOG: Record<Stage, string> = {
  'a-composer': 'Créé, PAS tiré  ',
  compose: 'Créé et tiré     ',
  lance: 'Créé et lancé    ',
};

/** Taille du tableau d'un effectif, quand rien n'est encore composé. */
function nextPowerOfTwo(n: number): number {
  let size = 4;
  while (size < n) size *= 2;
  return size;
}

/**
 * Où en est un tournoi LANCÉ — ce que l'écran de salle et la page joueur ont à montrer :
 *  - `debut`   : rien de joué (mur des binômes, prochain match à l'appel) ;
 *  - `en-cours`: une partie du 1er tour jouée, et trois matchs EN COURS sur des terrains ;
 *  - `termine` : tout est joué (podium, classement final).
 */
type Progress = 'debut' | 'en-cours' | 'termine';

/**
 * ⚠️ **Un TOURNOI FLASH se joue en format COURT** (set de 9, set de 4, super jeu décisif) :
 * c'est ce qui le rend « flash » — une soirée, pas un week-end. Les scores posés par ce script
 * suivent donc le FORMAT du tournoi (`SAMPLE_SETS`), sinon `enterScore` les refuse.
 */
type Spec = {
  teams: number; category: string; gender: TournamentGender; stage: Stage; note: string;
  label: string; scoreFormat?: ScoreFormat; progress?: Progress;
};

const TOURNAMENTS: Spec[] = [
  // ── 12 équipes (tableau de 16, 4 exempts)
  { teams: 12, label: 'Open d’automne', category: 'P250', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'B1', note: 'En cours — 3 terrains en direct, un tiers du 1er tour joué' },
  { teams: 12, label: 'Flash du jeudi soir', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'termine', scoreFormat: 'D2', note: 'FLASH (set de 9) — terminé : podium et classement' },
  { teams: 12, label: 'Tournoi du samedi', category: 'P250', gender: 'MIXED', stage: 'lance', progress: 'debut', scoreFormat: 'B1', note: 'Lancé, rien de joué — binômes et prochain match à l’appel' },
  { teams: 12, label: 'Flash afterwork', category: 'P25', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'F', note: 'FLASH (set de 4) — en cours' },
  // ── 14 équipes (tableau de 16, 2 exempts)
  { teams: 14, label: 'Open de la Rentrée', category: 'P250', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'B1', note: 'En cours — 3 terrains en direct' },
  { teams: 14, label: 'Trophée du club', category: 'P500', gender: 'MIXED', stage: 'lance', progress: 'termine', scoreFormat: 'B1', note: 'Terminé — podium et classement final' },
  { teams: 14, label: 'Flash du midi', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'debut', scoreFormat: 'E', note: 'FLASH (super jeu décisif) — lancé, rien de joué' },
  { teams: 14, label: 'Flash nocturne', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'D2', note: 'FLASH (set de 9) — en cours' },
  // ── 16 équipes (tableau complet)
  { teams: 16, label: 'Grand Prix', category: 'P500', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'B1', note: 'En cours — 3 terrains en direct' },
  { teams: 16, label: 'Masters du club', category: 'P250', gender: 'MIXED', stage: 'lance', progress: 'termine', scoreFormat: 'C1', note: 'Terminé (2 sets de 4 + super TB)' },
  { teams: 16, label: 'Flash du vendredi', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'termine', scoreFormat: 'F', note: 'FLASH (set de 4) — terminé' },
  { teams: 16, label: 'Tournoi des familles', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'debut', scoreFormat: 'D2', note: 'Lancé, rien de joué' },
  // ── Les extrêmes
  { teams: 4, label: 'Flash découverte', category: 'P25', gender: 'MIXED', stage: 'lance', progress: 'termine', scoreFormat: 'F', note: 'FLASH à 4 — FFT : poules conseillées' },
  { teams: 8, label: 'Tournoi du dimanche', category: 'P100', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'B1', note: 'Tableau de 8 complet, aucun exempt' },
  { teams: 24, label: 'Open P1000', category: 'P1000', gender: 'MIXED', stage: 'lance', progress: 'en-cours', scoreFormat: 'B1', note: 'TMC à entrées échelonnées — tableau de 32, 8 exempts' },

  // Ceux qui s'arrêtent avant le lancement.
  { teams: 12, label: 'Open d’hiver', category: 'P250', gender: 'MIXED', stage: 'a-composer', note: 'RÉGLAGES DU TIRAGE visibles — tableau de 16, 4 exempts, TS protégeables : 2, 4 ou 8' },
  { teams: 14, label: 'Flash de Noël', category: 'P100', gender: 'MIXED', stage: 'a-composer', scoreFormat: 'D2', note: 'FLASH — RÉGLAGES DU TIRAGE visibles — tableau de 16, 2 exempts' },
  { teams: 16, label: 'Grand Prix d’hiver', category: 'P500', gender: 'MIXED', stage: 'compose', note: 'TIRÉ MAIS PAS LANCÉ — échanger deux paires, recomposer, ou lancer la cérémonie' },
];

/** Des scores plausibles, du point de vue de l'équipe A, pour chaque format. Le vainqueur suit. */
const SAMPLE_SETS: Record<ScoreFormat, number[][][]> = {
  A1: [[[6, 3], [6, 4]], [[4, 6], [6, 2], [7, 5]]], A2: [[[6, 3], [6, 4]], [[4, 6], [6, 2], [7, 5]]],
  B1: [[[6, 3], [6, 4]], [[6, 4], [3, 6], [10, 7]], [[7, 5], [6, 2]], [[4, 6], [7, 6], [10, 8]], [[6, 1], [6, 2]]],
  B2: [[[6, 3], [6, 4]], [[6, 4], [3, 6], [10, 7]]],
  C1: [[[4, 2], [4, 1]], [[4, 2], [2, 4], [10, 6]], [[5, 4], [4, 3]]], C2: [[[4, 2], [4, 1]], [[4, 2], [2, 4], [10, 6]]],
  D1: [[[9, 5]], [[9, 7]], [[9, 3]], [[9, 8]]], D2: [[[9, 5]], [[9, 7]], [[9, 3]], [[9, 8]]],
  E: [[[10, 7]], [[10, 5]], [[10, 8]]],
  F: [[[4, 2]], [[4, 1]], [[5, 4]], [[4, 0]]],
};

/**
 * Joue le tournoi jusqu'où il doit s'arrêter, par le MOTEUR (`enterScore`/`startMatch`) —
 * jamais en écrivant les lignes à la main : le routage, les places et le classement final ne
 * sortent que de lui.
 * ⚠️ Un vainqueur sur quatre est l'équipe B : sans ça, les têtes de série gagnent tout et
 * l'écran de salle n'a jamais de « surprise » à montrer.
 */
async function playSome(tournamentId: string, actor: string, format: ScoreFormat, progress: Progress) {
  if (progress === 'debut') return;
  const samples = SAMPLE_SETS[format];
  let k = 0;
  const playable = async () => (await drawService.getDraw(CLUB_ID, tournamentId)).matches
    .filter((m) => m.winner == null && m.teamA && m.teamB)
    .sort((a, b) => a.round - b.round || a.position - b.position);
  const score = async (matchId: string) => {
    const winner = k % 4 === 1 ? 2 : 1;
    const sets = samples[k % samples.length].map(([a, b]) => (winner === 1 ? [a, b] : [b, a]));
    k++;
    await drawService.enterScore(CLUB_ID, tournamentId, matchId, { winner, sets }, actor);
  };

  if (progress === 'termine') {
    for (let ms = await playable(); ms.length > 0; ms = await playable()) {
      for (const m of ms) await score(m.id);
    }
    return;
  }
  // En cours : un tiers du premier tour joué, puis trois matchs lancés sur des terrains.
  const ready = await playable();
  const minRound = Math.min(...ready.map((x) => x.round));
  const first = ready.filter((m) => m.round === minRound);
  for (const m of first.slice(0, Math.max(1, Math.floor(first.length / 3)))) await score(m.id);
  const rest = await playable();
  const courts = ['Court 1', 'Court 2', 'Court 4'];
  for (let i = 0; i < Math.min(3, rest.length); i++) {
    await drawService.startMatch(CLUB_ID, tournamentId, rest[i].id, courts[i], actor);
  }
}

async function main() {
  const club = await prisma.club.findUniqueOrThrow({ where: { id: CLUB_ID } });
  const clubSport = await prisma.clubSport.findFirstOrThrow({
    where: { clubId: CLUB_ID, sport: { key: 'padel' } },
  });

  // Nettoyage des tournois de test precedents (rejouable sans accumulation)
  const stale = await prisma.tournament.findMany({
    where: {
      clubId: CLUB_ID,
      OR: [NAME_PREFIX, ...LEGACY_PREFIXES].map((p) => ({ name: { startsWith: p } })),
    },
    select: { id: true },
  });
  if (stale.length) {
    await prisma.tournamentMatch.deleteMany({ where: { tournamentId: { in: stale.map((t) => t.id) } } });
    await prisma.tournamentRegistration.deleteMany({ where: { tournamentId: { in: stale.map((t) => t.id) } } });
    await prisma.tournament.deleteMany({ where: { id: { in: stale.map((t) => t.id) } } });
    console.log(`Nettoyage : ${stale.length} tournoi(s) de test precedent(s) supprime(s).`);
  }

  // Pool d'utilisateurs de test partage (le plus gros tournoi = 50 equipes = 100 joueurs)
  const maxTeams = Math.max(...TOURNAMENTS.map((t) => t.teams));
  const poolSize = maxTeams * 2;
  const passwordHash = await bcrypt.hash('password123', 10);

  const pool: { id: string; firstName: string; lastName: string }[] = [];
  for (let i = 0; i < poolSize; i++) {
    // ⚠️ Les noms TOURNENT d'un joueur à l'autre : l'ancien découpage donnait le même nom de
    // famille aux trente premiers joueurs, et tout l'écran de salle s'appelait « Martin ».
    // `7` est impair et `30` pair : la parité du prénom suit celle de `i`, donc le sexe.
    const firstName = FIRST_NAMES[(i * 7) % FIRST_NAMES.length];
    const lastName = LAST_NAMES[(i * 3 + Math.floor(i / 2)) % LAST_NAMES.length];
    const email = `test-tableaux-${String(i + 1).padStart(3, '0')}@palova.fr`;
    const user = await prisma.user.upsert({
      where: { email },
      // Comptes de test uniquement (`test-tableaux-*`) : on réaligne le nom au rejeu.
      update: { firstName, lastName, sex: i % 2 === 0 ? 'MALE' : 'FEMALE' },
      create: {
        email, password: passwordHash, firstName, lastName,
        sex: i % 2 === 0 ? 'MALE' : 'FEMALE', emailVerified: true,
      },
      select: { id: true, firstName: true, lastName: true },
    });
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: user.id, clubId: CLUB_ID } },
      update: {},
      create: { userId: user.id, clubId: CLUB_ID, status: 'ACTIVE' },
    });
    pool.push(user);
  }
  console.log(`Pool de ${pool.length} joueurs de test prets (membres de ${club.name}).`);

  // J/A designe sur chaque tournoi de test : staff@palova.fr, avec la facette activee
  const referee = await prisma.user.findUnique({ where: { email: 'staff@palova.fr' } });
  if (referee) {
    await prisma.clubMembership.upsert({
      where: { userId_clubId: { userId: referee.id, clubId: CLUB_ID } },
      update: { isReferee: true },
      create: { userId: referee.id, clubId: CLUB_ID, status: 'ACTIVE', isReferee: true },
    });
    console.log('J/A designe : staff@palova.fr (facette isReferee activee).');
  }

  const now = new Date();
  const startTime = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
  const endTime = new Date(startTime.getTime() + 24 * 3600 * 1000);
  const registrationDeadline = new Date(now.getTime() - 24 * 3600 * 1000); // close, pret pour le tirage

  let cursor = 0;
  const created: { id: string; name: string; teams: number; size: number; byes: number; stage: Stage; note: string }[] = [];
  for (const spec of TOURNAMENTS) {
    const tournament = await prisma.tournament.create({
      data: {
        clubId: CLUB_ID,
        clubSportId: clubSport.id,
        // ⚠️ Le stade fait partie du NOM : deux exemples à 12 équipes coexistent, l'un lancé,
        // l'autre à composer. Sans ce suffixe, on ouvre l'un en croyant ouvrir l'autre.
        name: `${NAME_PREFIX} ${spec.label} · ${spec.teams} équipes${STAGE_SUFFIX[spec.stage]}`,
        category: spec.category,
        gender: spec.gender,
        ...(spec.scoreFormat ? { scoreFormat: spec.scoreFormat } : {}),
        startTime, endTime, registrationDeadline,
        maxTeams: spec.teams,
        status: 'PUBLISHED',
        refereeUserId: referee?.id ?? null,
      },
    });

    const regsData = [];
    for (let i = 0; i < spec.teams; i++) {
      const captain = pool[cursor % pool.length];
      const partner = pool[(cursor + 1) % pool.length];
      cursor += 2;
      // Classements fédéraux : sans eux, le poids de paire est nul partout et la liste des
      // paires ne montre rien de son ordre de force. Des RANGS, donc croissants (petit = fort), pour que les têtes de série
      // soient lisibles, avec un pas irrégulier pour éviter les poids tous égaux.
      const captainRankPoints = 4000 + i * 1370 + (i % 3) * 210;
      const partnerRankPoints = 3600 + i * 1190 + (i % 5) * 330;
      regsData.push({
        tournamentId: tournament.id,
        captainUserId: captain.id,
        partnerUserId: partner.id,
        status: 'CONFIRMED' as const,
        captainRankPoints,
        partnerRankPoints,
        seedWeight: captainRankPoints + partnerRankPoints,
      });
    }
    await prisma.tournamentRegistration.createMany({ data: regsData });

    // Composer PUIS lancer : sans ça, ni la page joueur (onglets Tableau/Classement) ni
    // l'écran de salle n'ont rien à montrer — la route publique répond 404 tant que le
    // tirage dort. Les exemples `a-composer` s'arrêtent donc AVANT, volontairement : c'est
    // exactement ce qu'ils servent à montrer.
    const actor = referee?.id ?? (await prisma.clubMember.findFirstOrThrow({
      where: { clubId: CLUB_ID }, select: { userId: true },
    })).userId;
    if (spec.stage !== 'a-composer') {
      await drawService.composeDraw(CLUB_ID, tournament.id, actor, { mode: 'SEEDED' });
    }
    if (spec.stage === 'lance') {
      await drawService.startDraw(CLUB_ID, tournament.id, actor);
      await playSome(tournament.id, actor, spec.scoreFormat ?? 'D2', spec.progress ?? 'debut');
    }
    const view = await drawService.getDraw(CLUB_ID, tournament.id);

    // ⚠️ `config` est nul tant que rien n'est composé : l'aperçu se calcule alors depuis
    // l'effectif, comme le fait le cockpit.
    const size = view.config?.size ?? nextPowerOfTwo(spec.teams);
    const byes = view.config?.byes ?? size - spec.teams;
    created.push({
      id: tournament.id, name: tournament.name, teams: spec.teams,
      size, byes, stage: spec.stage, note: spec.note,
    });
    console.log(`${STAGE_LOG[spec.stage]} : "${tournament.name}" — tableau de ${size} (${byes} exempt(s))`);
  }

  // ⚠️ Les exemples NON lancés sont annoncés EN PREMIER : ce sont les seuls où les réglages
  // du tirage se voient, et c'est précisément ce qu'on ne trouvait pas dans la liste.
  const TITRES: Record<Stage, string> = {
    'a-composer': '=== À COMPOSER — c’est ICI que se règlent le mode de tirage et les têtes de série ===',
    compose: '=== TIRÉ, PAS LANCÉ — échanger deux paires, recomposer, lancer la cérémonie ===',
    lance: '=== LANCÉS — jour J, tableau, classement, écran de salle ===',
  };
  for (const stage of ['a-composer', 'compose', 'lance'] as Stage[]) {
    const lot = created.filter((t) => t.stage === stage);
    if (lot.length === 0) continue;
    console.log(`\n${TITRES[stage]}\n`);
    for (const t of lot) {
      console.log(`  ${String(t.teams).padStart(2)} équipes → tableau de ${t.size}, ${t.byes} exempt(s)`);
      console.log(`     ${t.note}`);
      console.log(`     cockpit J/A   /admin/tournaments/${t.id}/tableaux`);
      // Les deux surfaces publiques répondent 404 tant que le tirage n'est pas LANCÉ :
      // les annoncer sur un tournoi à composer enverrait sur une page vide.
      if (stage === 'lance') {
        console.log(`     page joueur   /tournois/${t.id}`);
        console.log(`     écran de salle /tournois/${t.id}/ecran`);
      }
      console.log('');
    }
  }
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
