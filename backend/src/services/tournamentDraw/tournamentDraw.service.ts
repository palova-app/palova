import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { occupiesSpotWhere } from '../tournament/registrationPayment';
import { sportHasLevels } from '../rating/level';
import { buildBracket, downstreamKeys } from './bracket';
import { composeSlots, seedTeams } from './compose';
import { DEFAULT_SCORE_FORMAT, isScoreFormat, validateSets, type ScoreFormatKey } from './scoreFormat';
import { pairWeight, validateRankPoints } from './pairWeight';
import { isTournamentPalette, resolveTournamentPalette, type TournamentPaletteKey } from './tournamentPalette';
import { drawVisible, isVisibility, myDrawVisible, resolveDrawVisibility, resolvePairsVisibility, type Visibility } from './detailsVisibility';
import { normalizeRefereeDefaults } from './refereeDefaults';
import {
  downstreamScored,
  fillFirstRound,
  isComplete,
  propagate,
  ranking,
  recomputeFlow,
} from './flow';
import type { DrawMode, EngineMatch, Rng, SlotState } from './types';
import { fftPoints } from './fftPoints';
import { FftRankingService, type FftRankHint } from '../fftRanking/fftRanking.service';
import { csvFr } from '../../utils/csvFr';

const fftRanking = new FftRankingService();

export type DrawStatus = 'NONE' | 'COMPOSING' | 'RUNNING' | 'COMPLETED';

export interface DrawTeamRef {
  regId: string;
  seed: number | null;
  players: [string, string];
}

export interface DrawMatchView {
  id: string;
  round: number;
  position: number;
  label: string;
  bracketFrom: number;
  bracketTo: number;
  teamA: DrawTeamRef | null;
  teamB: DrawTeamRef | null;
  teamABye: boolean;
  teamBBye: boolean;
  sets: number[][] | null;
  winner: 1 | 2 | null;
  forfeitTeam: 1 | 2 | null;
  walkover: boolean;
  winnerRank: number | null;
  loserRank: number | null;
  playedAt: Date | null;
  startedAt: Date | null;
  courtLabel: string | null;
  winnerToMatchId: string | null;
  winnerToSlot: number | null;
  loserToMatchId: string | null;
  loserToSlot: number | null;
}

export interface DrawRegistrationRow {
  regId: string;
  seedWeight: number | null;
  captainRankPoints: number | null;
  partnerRankPoints: number | null;
  /** Rang de la liste FFT, PROPOSÉ au J/A tant que le tableau n'est pas lancé — jamais écrit tout seul ici. */
  captainFft: FftRankHint | null;
  partnerFft: FftRankHint | null;
  avgRating: number;
  captainName: string;
  partnerName: string;
}

export interface DrawConfigView {
  mode: DrawMode;
  teamCount: number;
  size: number;
  byes: number;
  seedCount: number;
}

export interface DrawView {
  tournament: {
    id: string; name: string; category: string; gender: string; scoreFormat: ScoreFormatKey; palette: TournamentPaletteKey;
    pairsVisibility: Visibility; drawVisibility: Visibility;
    /** Les joueurs voient classements et poids (`null` en base = oui). */
    showRankPoints: boolean;
    /** Le groupe de discussion est un fil d'annonces, même paires visibles. */
    groupChatAnnounceOnly: boolean;
    /** Ce que le J/A désigné préfère au tirage — PRÉ-SÉLECTION du cockpit, jamais imposée. */
    drawDefaults: { drawMode: DrawMode | null; seedCount: number | null | undefined };
  };
  drawStatus: DrawStatus;
  config: DrawConfigView | null;
  compositionStale: boolean;
  rounds: number;
  registrations: DrawRegistrationRow[];
  matches: DrawMatchView[];
  /**
   * `points` = barème FFT de la place finale, ou `null` quand le barème ne sait pas
   * répondre. **Calculé ici et nulle part ailleurs** : l'écran de fin de tournoi et
   * l'export lisent le même nombre, sinon ils finiraient par diverger (famille des
   * « DEUX calculs jumeaux »).
   */
  ranking: { rank: number; regId: string; players: [string, string]; points: number | null }[];
}

/** `drawConfig` persisté sur le tournoi (Json). */
interface DrawConfig {
  mode: DrawMode;
  teamCount: number;
  size: number;
  byes: number;
  seedCount: number;
  regIds: string[]; // ordre seed 1..N au moment de la composition
  composedAt: string;
  startedAt: string | null;
}

/** Ligne `tournament_matches` telle que lue/écrite (sous-ensemble utile). */
interface MatchRow {
  id: string;
  round: number;
  position: number;
  label: string;
  bracketFrom: number;
  bracketTo: number;
  teamARegistrationId: string | null;
  teamBRegistrationId: string | null;
  teamABye: boolean;
  teamBBye: boolean;
  winnerToMatchId: string | null;
  winnerToSlot: number | null;
  loserToMatchId: string | null;
  loserToSlot: number | null;
  winnerRank: number | null;
  loserRank: number | null;
  sets: Prisma.JsonValue | null;
  winner: number | null;
  forfeitTeam: number | null;
  playedAt: Date | null;
  startedAt: Date | null;
  courtLabel: string | null;
}

interface NamedRegistration {
  id: string;
  captain: { firstName: string; lastName: string };
  partner: { firstName: string; lastName: string };
}

const fullName = (u: { firstName: string; lastName: string }) =>
  `${u.firstName} ${u.lastName}`.trim();

const isHumanRow = (r: Pick<MatchRow, 'winner' | 'sets' | 'forfeitTeam'>): boolean =>
  r.winner !== null && (r.sets !== null || r.forfeitTeam !== null);

/**
 * Moteur de tableaux TMC — CŒUR PARTAGÉ sans gate (pattern table de marque) :
 * les routes appelantes posent l'autorité (resolveReferee + propriété côté J/A,
 * requireClubMember('STAFF') côté admin). Toutes les mutations : transaction
 * Serializable + SELECT FOR UPDATE sur la ligne tournoi, journal DANS la transaction.
 */
export class TournamentDrawService {
  // ------------------------------------------------------------------ Gardes & projections

  /** Vérifie que le tournoi appartient au club, charge l'état draw. TOURNAMENT_NOT_FOUND sinon. */
  private async assertDrawTournament(clubId: string, tournamentId: string) {
    const t = await prisma.tournament.findFirst({
      where: { id: tournamentId, clubId },
      select: {
        id: true,
        name: true,
        category: true,
        gender: true,
        status: true,
        drawStatus: true,
        drawConfig: true,
        scoreFormat: true,
        palette: true,
        pairsVisibility: true,
        drawVisibility: true,
        showRankPoints: true,
        groupChatAnnounceOnly: true,
        refereeUserId: true,
        clubSport: { select: { sportId: true, sport: { select: { key: true } } } },
      },
    });
    if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    return t;
  }

  /** Copie locale du writeLog de la table de marque : DANS la transaction de l'acte. */
  private async writeLog(
    tx: Prisma.TransactionClient,
    tournamentId: string,
    actorUserId: string,
    kind: string,
    data: Record<string, unknown>,
  ) {
    await tx.tournamentLogEntry.create({
      data: { tournamentId, actorUserId, kind, data: data as Prisma.InputJsonValue },
    });
  }

  /** Inscriptions occupant une place (CONFIRMED payées/gratuites ou DUE non échue). */
  private async occupantRegistrations(tournamentId: string, now: Date) {
    return prisma.tournamentRegistration.findMany({
      where: { tournamentId, ...occupiesSpotWhere(now) },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        seedWeight: true,
        captainRankPoints: true,
        partnerRankPoints: true,
        createdAt: true,
        captainUserId: true,
        partnerUserId: true,
        captain: { select: { firstName: true, lastName: true } },
        partner: { select: { firstName: true, lastName: true } },
      },
    });
  }

  /** Rating moyen du binôme par inscription (1500 par défaut, comme le moteur Glicko). */
  private async avgRatings(
    regs: { id: string; captainUserId: string; partnerUserId: string }[],
    sportId: string,
  ): Promise<Map<string, number>> {
    const userIds = [...new Set(regs.flatMap((r) => [r.captainUserId, r.partnerUserId]))];
    const rows = userIds.length
      ? await prisma.playerRating.findMany({
          where: { sportId, userId: { in: userIds } },
          select: { userId: true, rating: true },
        })
      : [];
    const byUser = new Map(rows.map((r) => [r.userId, r.rating]));
    return new Map(
      regs.map((r) => [
        r.id,
        ((byUser.get(r.captainUserId) ?? 1500) + (byUser.get(r.partnerUserId) ?? 1500)) / 2,
      ]),
    );
  }

  /** La composition est-elle périmée (les inscriptions occupantes ≠ celles composées) ? */
  private isStale(occupantIds: string[], config: DrawConfig): boolean {
    const composed = new Set(config.regIds);
    return occupantIds.length !== composed.size || occupantIds.some((id) => !composed.has(id));
  }

  // ------------------------------------------------------------------ Conversion moteur ↔ base

  private toEngine(rows: MatchRow[], regIds: string[]): EngineMatch[] {
    const keyById = new Map(rows.map((r) => [r.id, `r${r.round}-p${r.position}`]));
    const seedByReg = new Map(regIds.map((id, i) => [id, i + 1]));
    const slotFrom = (regId: string | null, bye: boolean): SlotState =>
      bye ? 'BYE' : regId ? { team: seedByReg.get(regId)! } : null;
    return rows.map((r) => ({
      key: keyById.get(r.id)!,
      round: r.round,
      position: r.position,
      label: r.label,
      bracketFrom: r.bracketFrom,
      bracketTo: r.bracketTo,
      winnerTo: r.winnerToMatchId
        ? { key: keyById.get(r.winnerToMatchId)!, slot: (r.winnerToSlot ?? 1) as 1 | 2 }
        : null,
      loserTo: r.loserToMatchId
        ? { key: keyById.get(r.loserToMatchId)!, slot: (r.loserToSlot ?? 1) as 1 | 2 }
        : null,
      winnerRank: r.winnerRank,
      loserRank: r.loserRank,
      slots: [
        slotFrom(r.teamARegistrationId, r.teamABye),
        slotFrom(r.teamBRegistrationId, r.teamBBye),
      ],
      sets: r.sets as number[][] | null,
      winner: r.winner as 1 | 2 | null,
      forfeitTeam: r.forfeitTeam as 1 | 2 | null,
    }));
  }

  /** Persiste la différence moteur → base, colonne par colonne, uniquement ce qui a changé. */
  private async persistEngineDiff(
    tx: Prisma.TransactionClient,
    rows: MatchRow[],
    engine: EngineMatch[],
    regIds: string[],
  ) {
    const byKey = new Map(engine.map((m) => [m.key, m]));
    const regOf = (s: SlotState): string | null =>
      s !== null && s !== 'BYE' ? regIds[s.team - 1] : null;
    for (const r of rows) {
      const m = byKey.get(`r${r.round}-p${r.position}`)!;
      const data: Record<string, unknown> = {};
      const teamA = regOf(m.slots[0]);
      const teamB = regOf(m.slots[1]);
      const teamABye = m.slots[0] === 'BYE';
      const teamBBye = m.slots[1] === 'BYE';
      if (teamA !== r.teamARegistrationId) data.teamARegistrationId = teamA;
      if (teamB !== r.teamBRegistrationId) data.teamBRegistrationId = teamB;
      if (teamABye !== r.teamABye) data.teamABye = teamABye;
      if (teamBBye !== r.teamBBye) data.teamBBye = teamBBye;
      if (m.winner !== r.winner) data.winner = m.winner;
      if (m.forfeitTeam !== r.forfeitTeam) data.forfeitTeam = m.forfeitTeam;
      if (JSON.stringify(m.sets) !== JSON.stringify(r.sets ?? null)) {
        data.sets = m.sets === null ? Prisma.DbNull : (m.sets as Prisma.InputJsonValue);
      }
      if (m.winner === null && r.playedAt !== null) data.playedAt = null;
      if (Object.keys(data).length > 0) {
        await tx.tournamentMatch.update({ where: { id: r.id }, data });
      }
    }
  }

  // ------------------------------------------------------------------ Lecture

  async getDraw(clubId: string, tournamentId: string): Promise<DrawView> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    const now = new Date();
    const regs = await this.occupantRegistrations(tournamentId, now);
    const ratings = await this.avgRatings(regs, t.clubSport.sportId);
    const ordered = seedTeams(
      regs.map((r) => ({
        regId: r.id,
        seedWeight: r.seedWeight,
        avgRating: ratings.get(r.id) ?? 1500,
        createdAt: r.createdAt,
      })),
    );
    const regById = new Map(regs.map((r) => [r.id, r]));
    // Tableau lancé = poids figés : la proposition n'aurait plus d'effet, on n'interroge rien.
    const hints = t.drawStatus === 'NONE' || t.drawStatus === 'COMPOSING'
      ? await fftRanking.tournamentRanks(t.clubSport.sport.key, regs.flatMap((r) => [r.captainUserId, r.partnerUserId]))
      : new Map<string, FftRankHint>();
    const registrations: DrawRegistrationRow[] = ordered.map((o) => {
      const r = regById.get(o.regId)!;
      return {
        regId: o.regId,
        seedWeight: o.seedWeight,
        captainRankPoints: r.captainRankPoints,
        partnerRankPoints: r.partnerRankPoints,
        captainFft: hints.get(r.captainUserId) ?? null,
        partnerFft: hints.get(r.partnerUserId) ?? null,
        avgRating: o.avgRating,
        captainName: fullName(r.captain),
        partnerName: fullName(r.partner),
      };
    });

    const tournament = {
      id: t.id, name: t.name, category: t.category, gender: t.gender,
      scoreFormat: (t.scoreFormat ?? DEFAULT_SCORE_FORMAT) as ScoreFormatKey,
      palette: resolveTournamentPalette(t.palette),
      pairsVisibility: resolvePairsVisibility(t.pairsVisibility),
      drawVisibility: resolveDrawVisibility(t.drawVisibility),
      showRankPoints: t.showRankPoints !== false,
      groupChatAnnounceOnly: t.groupChatAnnounceOnly === true,
      drawDefaults: await this.refereeDrawDefaults(clubId, t.refereeUserId),
    };
    if (t.drawStatus === 'NONE') {
      return {
        tournament,
        drawStatus: 'NONE',
        config: null,
        compositionStale: false,
        rounds: 0,
        registrations,
        matches: [],
        ranking: [],
      };
    }

    const config = t.drawConfig as unknown as DrawConfig;
    const rows = (await prisma.tournamentMatch.findMany({
      where: { tournamentId },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    })) as unknown as MatchRow[];

    const namesByReg = new Map<string, [string, string]>(
      regs.map((r) => [r.id, [fullName(r.captain), fullName(r.partner)] as [string, string]]),
    );
    const missing = [
      ...new Set(
        rows
          .flatMap((r) => [r.teamARegistrationId, r.teamBRegistrationId])
          .filter((id): id is string => id !== null && !namesByReg.has(id)),
      ),
    ];
    if (missing.length > 0) {
      const extra = (await prisma.tournamentRegistration.findMany({
        where: { id: { in: missing } },
        select: {
          id: true,
          captain: { select: { firstName: true, lastName: true } },
          partner: { select: { firstName: true, lastName: true } },
        },
      })) as NamedRegistration[];
      for (const r of extra) namesByReg.set(r.id, [fullName(r.captain), fullName(r.partner)]);
    }

    const seedOf = (regId: string): number | null => {
      const i = config.regIds.indexOf(regId);
      return i >= 0 ? i + 1 : null;
    };
    const teamRef = (regId: string | null): DrawTeamRef | null =>
      regId === null
        ? null
        : { regId, seed: seedOf(regId), players: namesByReg.get(regId) ?? ['?', '?'] };

    const engine = this.toEngine(rows, config.regIds);
    const ranks = ranking(engine).map((r) => {
      const regId = config.regIds[r.team - 1];
      return {
        rank: r.rank,
        regId,
        players: namesByReg.get(regId) ?? (['?', '?'] as [string, string]),
        points: fftPoints(t.category, t.gender, config.teamCount, r.rank),
      };
    });

    return {
      tournament,
      drawStatus: t.drawStatus as DrawStatus,
      config: {
        mode: config.mode,
        teamCount: config.teamCount,
        size: config.size,
        byes: config.byes,
        seedCount: config.seedCount,
      },
      compositionStale:
        t.drawStatus === 'COMPOSING' && this.isStale(regs.map((r) => r.id), config),
      rounds: Math.log2(config.size),
      registrations,
      matches: rows.map((r) => ({
        id: r.id,
        round: r.round,
        position: r.position,
        label: r.label,
        bracketFrom: r.bracketFrom,
        bracketTo: r.bracketTo,
        teamA: teamRef(r.teamARegistrationId),
        teamB: teamRef(r.teamBRegistrationId),
        teamABye: r.teamABye,
        teamBBye: r.teamBBye,
        sets: r.sets as number[][] | null,
        winner: r.winner as 1 | 2 | null,
        forfeitTeam: r.forfeitTeam as 1 | 2 | null,
        walkover: r.winner !== null && r.sets === null && r.forfeitTeam === null,
        winnerRank: r.winnerRank,
        loserRank: r.loserRank,
        playedAt: r.playedAt,
        startedAt: r.startedAt,
        courtLabel: r.courtLabel,
        winnerToMatchId: r.winnerToMatchId,
        winnerToSlot: r.winnerToSlot,
        loserToMatchId: r.loserToMatchId,
        loserToSlot: r.loserToSlot,
      })),
      ranking: ranks,
    };
  }

  /**
   * Le classement final en CSV — la feuille que le J/A remet au club et à la fédération.
   *
   * ⚠️ **Les points sont ceux de `getDraw`, jamais un second calcul** : l'écran et le fichier
   * doivent annoncer le même nombre à la même paire, sinon c'est un litige avec la fédération.
   * ⚠️ Dialecte Excel FR partagé (`utils/csvFr`) : `;`, CRLF, BOM, échappement anti-formule.
   * ⚠️ La licence vit sur l'ADHÉSION au club (`ClubMembership.membershipNo`), pas sur le compte —
   * un joueur peut porter un numéro différent d'un club à l'autre.
   */
  async exportRanking(clubId: string, tournamentId: string): Promise<{ filename: string; csv: string }> {
    const view = await this.getDraw(clubId, tournamentId);
    if (view.drawStatus === 'NONE' || view.drawStatus === 'COMPOSING') throw new Error('DRAW_NOT_RUNNING');

    const regs = await prisma.tournamentRegistration.findMany({
      where: { tournamentId },
      select: { id: true, captainUserId: true, partnerUserId: true },
    });
    const userIds = [...new Set(regs.flatMap((r) => [r.captainUserId, r.partnerUserId]))];
    const memberships = userIds.length
      ? await prisma.clubMembership.findMany({
          where: { clubId, userId: { in: userIds } },
          select: { userId: true, membershipNo: true },
        })
      : [];
    const licenceOf = new Map(memberships.map((m) => [m.userId, m.membershipNo ?? '']));
    const sidesOf = new Map(regs.map((r) => [r.id, [r.captainUserId, r.partnerUserId] as const]));

    /** « V 6-3 4-6 10-7 · D 2-6 3-6 » — les manches sont toujours vues du côté de CETTE paire. */
    const parcours = (regId: string): string =>
      view.matches
        .filter((m) => m.winner !== null && (m.teamA?.regId === regId || m.teamB?.regId === regId))
        .sort((a, b) => a.round - b.round || a.position - b.position)
        .map((m) => {
          const side = m.teamA?.regId === regId ? 1 : 2;
          const issue = m.winner === side ? 'V' : 'D';
          if (m.forfeitTeam !== null) return `${issue} (forfait)`;
          if (!m.sets) return `${issue} (exempt)`;
          const sets = m.sets.map(([a, b]) => (side === 1 ? `${a}-${b}` : `${b}-${a}`)).join(' ');
          return `${issue} ${sets}`;
        })
        .join(' · ');

    const rows = view.ranking.map((r) => {
      const [capId, parId] = sidesOf.get(r.regId) ?? ['', ''];
      return [
        String(r.rank),
        r.players[0], licenceOf.get(capId) ?? '',
        r.players[1], licenceOf.get(parId) ?? '',
        // Colonne vide, jamais un zéro : « pas de barème saisi » n'est pas « zéro point ».
        r.points != null ? String(r.points) : '',
        parcours(r.regId),
      ];
    });

    const slug = view.tournament.name.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'tournoi';
    return {
      filename: `classement-${slug}.csv`,
      csv: csvFr(
        ['Place', 'Joueur 1', 'Licence 1', 'Joueur 2', 'Licence 2', 'Points FFT', 'Parcours'],
        rows,
      ),
    };
  }

  // ------------------------------------------------------------------ Composition

  /**
   * Classements des joueurs et/ou poids manuel. Le poids persisté (`seedWeight`) est
   * recalculé à chaque écriture : somme des deux classements si connus, sinon le poids
   * manuel. NONE/COMPOSING seulement.
   */
  async updateSeedWeights(
    clubId: string,
    tournamentId: string,
    rows: {
      regId: string;
      seedWeight?: number | null;
      captainRankPoints?: number | null;
      partnerRankPoints?: number | null;
    }[],
    _actorUserId: string,
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus === 'RUNNING' || t.drawStatus === 'COMPLETED') throw new Error('DRAW_RUNNING');
    for (const r of rows) {
      if (r.seedWeight !== undefined) validateRankPoints(r.seedWeight ?? null);
      if (r.captainRankPoints !== undefined) validateRankPoints(r.captainRankPoints ?? null);
      if (r.partnerRankPoints !== undefined) validateRankPoints(r.partnerRankPoints ?? null);
    }
    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      for (const r of rows) {
        // Lecture d'abord : une écriture partielle (seul le capitaine) doit recalculer
        // le poids avec la valeur déjà en base de l'autre joueur.
        const current = await tx.tournamentRegistration.findFirst({
          where: { id: r.regId, tournamentId },
          select: { seedWeight: true, captainRankPoints: true, partnerRankPoints: true },
        });
        if (!current) continue;
        const captainPts = r.captainRankPoints !== undefined ? r.captainRankPoints : current.captainRankPoints;
        const partnerPts = r.partnerRankPoints !== undefined ? r.partnerRankPoints : current.partnerRankPoints;
        const manual = r.seedWeight !== undefined ? r.seedWeight : current.seedWeight;
        await tx.tournamentRegistration.update({
          where: { id: r.regId },
          data: {
            captainRankPoints: captainPts ?? null,
            partnerRankPoints: partnerPts ?? null,
            seedWeight: pairWeight(captainPts ?? null, partnerPts ?? null, manual ?? null),
          },
        });
      }
    }, { timeout: 10_000 });
  }

  /** Change le format de score. Interdit dès que le tableau est lancé. */
  async setScoreFormat(
    clubId: string,
    tournamentId: string,
    format: unknown,
    _actorUserId: string,
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus === 'RUNNING' || t.drawStatus === 'COMPLETED') throw new Error('DRAW_RUNNING');
    if (!isScoreFormat(format)) throw new Error('SCORE_FORMAT_INVALID');
    await prisma.tournament.update({ where: { id: tournamentId }, data: { scoreFormat: format } });
  }

  /**
   * Change la couleur de la section pour ce tournoi.
   *
   * ⚠️ **Aucune garde `DRAW_RUNNING`, contrairement à `setScoreFormat` juste au-dessus — et
   * c'est la seule chose à retenir ici.** Le format de score décide qui gagne : le figer une
   * fois le tableau lancé est vital. Une couleur ne décide de rien. Interdire de la changer le
   * jour J, c'est-à-dire exactement quand le juge-arbitre voit son écran en vrai et sur la télé
   * de la salle, serait un verrou sans objet posé au pire moment.
   */
  async setPalette(clubId: string, tournamentId: string, palette: unknown): Promise<void> {
    await this.assertDrawTournament(clubId, tournamentId);
    if (!isTournamentPalette(palette)) throw new Error('PALETTE_INVALID');
    await prisma.tournament.update({ where: { id: tournamentId }, data: { palette } });
  }

  /**
   * Ce que les joueurs voient : la liste des paires et/ou le tableau (cf. `detailsVisibility.ts`).
   * Chaque champ est facultatif — on n'écrit que ce qui est envoyé.
   *
   * ⚠️ Pas de garde `DRAW_RUNNING`, comme `setPalette` : « Jamais » garde son sens tableau lancé,
   * le J/A doit pouvoir le poser ou le lever le jour J.
   */
  async setVisibility(clubId: string, tournamentId: string, body: {
    pairsVisibility?: unknown; drawVisibility?: unknown; showRankPoints?: unknown; groupChatAnnounceOnly?: unknown;
  }): Promise<void> {
    await this.assertDrawTournament(clubId, tournamentId);
    const data: { pairsVisibility?: Visibility; drawVisibility?: Visibility; showRankPoints?: boolean; groupChatAnnounceOnly?: boolean } = {};
    for (const key of ['pairsVisibility', 'drawVisibility'] as const) {
      if (body[key] === undefined) continue;
      if (!isVisibility(body[key])) throw new Error('VISIBILITY_INVALID');
      data[key] = body[key] as Visibility;
    }
    for (const key of ['showRankPoints', 'groupChatAnnounceOnly'] as const) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== 'boolean') throw new Error('VISIBILITY_INVALID');
      data[key] = body[key] as boolean;
    }
    if (Object.keys(data).length === 0) throw new Error('VISIBILITY_INVALID');
    await prisma.tournament.update({ where: { id: tournamentId }, data });
  }

  /** Mode de tirage et têtes de série préférés du J/A désigné (`undefined` = pas de préférence). */
  private async refereeDrawDefaults(clubId: string, refereeUserId: string | null) {
    if (!refereeUserId) return { drawMode: null, seedCount: undefined };
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: refereeUserId, clubId } },
      select: { refereeTournamentDefaults: true },
    });
    const d = normalizeRefereeDefaults(m?.refereeTournamentDefaults);
    return { drawMode: d.drawMode ?? null, seedCount: d.seedCount };
  }

  /** (Re)compose le tableau : supprime et recrée tous les matchs. Idempotent. */
  async composeDraw(
    clubId: string,
    tournamentId: string,
    actorUserId: string,
    // `seedCount` : combien de paires le J/A veut protéger. Omis = le nombre fédéral.
    // Ignoré en mode RANDOM, qui protège zéro paire par définition.
    opts: { mode: DrawMode; seedCount?: number | null; rng?: Rng },
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (!sportHasLevels(t.clubSport.sport.key)) throw new Error('NOT_PADEL_TOURNAMENT');
    if (t.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    if (t.drawStatus === 'RUNNING' || t.drawStatus === 'COMPLETED') throw new Error('DRAW_RUNNING');
    // ⚠️ Validé ICI et pas dans les routes : les deux routeurs (staff et J/A) sont des
    // miroirs, et un contrôle recopié des deux côtés finit par ne plus dire la même chose.
    // Le PLAFOND, lui, appartient au moteur (il dépend de la taille du tableau) : `composeSlots`
    // ramène une valeur trop grande au maximum possible.
    if (opts.seedCount != null && (!Number.isInteger(opts.seedCount) || opts.seedCount < 0)) {
      throw new Error('VALIDATION_ERROR');
    }

    const now = new Date();
    const regs = await this.occupantRegistrations(tournamentId, now);
    if (regs.length < 4 || regs.length > 50) throw new Error('DRAW_SIZE_INVALID');
    const ratings = await this.avgRatings(regs, t.clubSport.sportId);
    const ordered = seedTeams(
      regs.map((r) => ({
        regId: r.id,
        seedWeight: r.seedWeight,
        avgRating: ratings.get(r.id) ?? 1500,
        createdAt: r.createdAt,
      })),
    );
    const regIds = ordered.map((o) => o.regId);
    const comp = composeSlots(
      regs.length, opts.mode, opts.rng ?? Math.random, opts.seedCount ?? undefined,
    );
    const engine = buildBracket(comp.size);
    // Pas de propagate en COMPOSING : l'aperçu montre le tour 1 brut, les walkovers
    // ne se résolvent qu'au lancement (startDraw).
    fillFirstRound(engine, comp.slots);

    const idByKey = new Map(engine.map((m) => [m.key, randomUUID()]));
    const regOf = (s: SlotState): string | null =>
      s !== null && s !== 'BYE' ? regIds[s.team - 1] : null;
    const rows = engine.map((m) => ({
      id: idByKey.get(m.key)!,
      tournamentId,
      round: m.round,
      position: m.position,
      label: m.label,
      bracketFrom: m.bracketFrom,
      bracketTo: m.bracketTo,
      teamARegistrationId: regOf(m.slots[0]),
      teamBRegistrationId: regOf(m.slots[1]),
      teamABye: m.slots[0] === 'BYE',
      teamBBye: m.slots[1] === 'BYE',
      winnerToMatchId: m.winnerTo ? idByKey.get(m.winnerTo.key)! : null,
      winnerToSlot: m.winnerTo?.slot ?? null,
      loserToMatchId: m.loserTo ? idByKey.get(m.loserTo.key)! : null,
      loserToSlot: m.loserTo?.slot ?? null,
      winnerRank: m.winnerRank,
      loserRank: m.loserRank,
    }));
    const config: DrawConfig = {
      mode: opts.mode,
      teamCount: regs.length,
      size: comp.size,
      byes: comp.byeCount,
      seedCount: comp.seedCount,
      regIds,
      composedAt: now.toISOString(),
      startedAt: null,
    };

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      await tx.tournamentMatch.deleteMany({ where: { tournamentId } });
      await tx.tournamentMatch.createMany({ data: rows });
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { drawStatus: 'COMPOSING', drawConfig: config as unknown as Prisma.InputJsonValue },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'DRAW_COMPOSE', {
        mode: opts.mode,
        size: comp.size,
        teamCount: regs.length,
        byes: comp.byeCount,
      });
    }, { timeout: 10_000 });
  }

  /** Retouche manuelle : échange deux équipes réelles du tour 1 (jamais un bye). */
  async swapSlots(
    clubId: string,
    tournamentId: string,
    _actorUserId: string,
    a: { matchId: string; slot: 1 | 2 },
    b: { matchId: string; slot: 1 | 2 },
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'COMPOSING') throw new Error('DRAW_NOT_COMPOSING');

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const rows = (await tx.tournamentMatch.findMany({
        where: { tournamentId },
      })) as unknown as MatchRow[];
      const pick = (ref: { matchId: string; slot: 1 | 2 }) => {
        const row = rows.find((r) => r.id === ref.matchId && r.round === 1);
        if (!row) throw new Error('MATCH_NOT_FOUND');
        const regId = ref.slot === 1 ? row.teamARegistrationId : row.teamBRegistrationId;
        const bye = ref.slot === 1 ? row.teamABye : row.teamBBye;
        if (bye || regId === null) throw new Error('VALIDATION_ERROR');
        return { row, regId };
      };
      const pa = pick(a);
      const pb = pick(b);
      await tx.tournamentMatch.update({
        where: { id: pa.row.id },
        data: a.slot === 1 ? { teamARegistrationId: pb.regId } : { teamBRegistrationId: pb.regId },
      });
      await tx.tournamentMatch.update({
        where: { id: pb.row.id },
        data: b.slot === 1 ? { teamARegistrationId: pa.regId } : { teamBRegistrationId: pa.regId },
      });
    }, { timeout: 10_000 });
  }

  /** Lance le tableau : re-vérifie la fraîcheur, propage les walkovers, RUNNING. */
  async startDraw(clubId: string, tournamentId: string, actorUserId: string): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'COMPOSING') throw new Error('DRAW_NOT_COMPOSING');
    if (t.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    const config = t.drawConfig as unknown as DrawConfig;

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const occupants = await tx.tournamentRegistration.findMany({
        where: { tournamentId, ...occupiesSpotWhere(new Date()) },
        select: { id: true },
      });
      if (this.isStale(occupants.map((r) => r.id), config)) throw new Error('DRAW_STALE');
      const rows = (await tx.tournamentMatch.findMany({
        where: { tournamentId },
      })) as unknown as MatchRow[];
      const engine = this.toEngine(rows, config.regIds);
      propagate(engine);
      await this.persistEngineDiff(tx, rows, engine, config.regIds);
      await tx.tournament.update({
        where: { id: tournamentId },
        data: {
          drawStatus: 'RUNNING',
          drawConfig: {
            ...config,
            startedAt: new Date().toISOString(),
          } as unknown as Prisma.InputJsonValue,
        },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'DRAW_START', {});
    }, { timeout: 10_000 });
  }

  /** Abandonne une composition : tout est supprimé, retour NONE. */
  async discardDraw(clubId: string, tournamentId: string, actorUserId: string): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'COMPOSING') throw new Error('DRAW_NOT_COMPOSING');
    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      await tx.tournamentMatch.deleteMany({ where: { tournamentId } });
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { drawStatus: 'NONE', drawConfig: Prisma.DbNull },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'DRAW_RESET', { toStatus: 'NONE' });
    }, { timeout: 10_000 });
  }

  /** Soupape : efface scores et propagation, retour COMPOSING (confirmation forte côté UI). */
  async resetDraw(clubId: string, tournamentId: string, actorUserId: string): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'RUNNING' && t.drawStatus !== 'COMPLETED') throw new Error('DRAW_NOT_RUNNING');
    const config = t.drawConfig as unknown as DrawConfig;
    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      await tx.tournamentMatch.updateMany({
        where: { tournamentId },
        data: { sets: Prisma.DbNull, winner: null, forfeitTeam: null, playedAt: null },
      });
      await tx.tournamentMatch.updateMany({
        where: { tournamentId, round: { gte: 2 } },
        data: { teamARegistrationId: null, teamBRegistrationId: null, teamABye: false, teamBBye: false },
      });
      await tx.tournament.update({
        where: { id: tournamentId },
        data: {
          drawStatus: 'COMPOSING',
          drawConfig: { ...config, startedAt: null } as unknown as Prisma.InputJsonValue,
        },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'DRAW_RESET', { toStatus: 'COMPOSING' });
    }, { timeout: 10_000 });
  }

  // ------------------------------------------------------------------ Scores

  /** Saisie (ou correction) d'un score par le J/A ou le staff. */
  async enterScore(
    clubId: string,
    tournamentId: string,
    matchId: string,
    input: { sets?: unknown; winner: number; forfeitTeam?: number },
    actorUserId: string,
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    if (t.drawStatus !== 'RUNNING' && t.drawStatus !== 'COMPLETED') throw new Error('DRAW_NOT_RUNNING');
    const config = t.drawConfig as unknown as DrawConfig;

    const winner = input.winner;
    if (winner !== 1 && winner !== 2) throw new Error('VALIDATION_ERROR');
    const forfeitTeam = input.forfeitTeam ?? null;
    if (forfeitTeam !== null && forfeitTeam !== 1 && forfeitTeam !== 2) throw new Error('VALIDATION_ERROR');
    if (forfeitTeam !== null && winner !== 3 - forfeitTeam) throw new Error('VALIDATION_ERROR');
    const sets = input.sets != null ? validateSets(input.sets, t.scoreFormat as ScoreFormatKey) : null;
    if (sets === null && forfeitTeam === null) throw new Error('VALIDATION_ERROR');

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const rows = (await tx.tournamentMatch.findMany({
        where: { tournamentId },
      })) as unknown as MatchRow[];
      const row = rows.find((r) => r.id === matchId);
      if (!row) throw new Error('MATCH_NOT_FOUND');
      const engine = this.toEngine(rows, config.regIds);
      const key = `r${row.round}-p${row.position}`;
      const em = engine.find((m) => m.key === key)!;
      if (em.slots[0] === 'BYE' || em.slots[1] === 'BYE') throw new Error('MATCH_IS_BYE');
      if (em.slots[0] === null || em.slots[1] === null) throw new Error('MATCH_NOT_READY');

      const wasHuman = isHumanRow(row);
      if (wasHuman && row.winner !== winner && downstreamScored(engine, key)) {
        throw new Error('DOWNSTREAM_SCORED');
      }

      em.sets = sets;
      em.winner = winner;
      em.forfeitTeam = forfeitTeam;
      recomputeFlow(engine);
      await this.persistEngineDiff(tx, rows, engine, config.regIds);
      await tx.tournamentMatch.update({ where: { id: matchId }, data: { playedAt: new Date() } });

      const newStatus: DrawStatus = isComplete(engine) ? 'COMPLETED' : 'RUNNING';
      if (newStatus !== t.drawStatus) {
        await tx.tournament.update({ where: { id: tournamentId }, data: { drawStatus: newStatus } });
      }

      const names = await this.teamNamesFor(tx, em, config.regIds);
      await this.writeLog(tx, tournamentId, actorUserId, 'SCORE', {
        matchLabel: row.label,
        teamA: names[0],
        teamB: names[1],
        sets,
        winner,
        forfeitTeam,
        correction: wasHuman,
      });
    }, { timeout: 10_000 });
  }

  /** Efface un score. Cascade explicite (resetDownstream) si l'aval est déjà scoré. */
  async clearScore(
    clubId: string,
    tournamentId: string,
    matchId: string,
    opts: { resetDownstream?: boolean },
    actorUserId: string,
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    if (t.drawStatus !== 'RUNNING' && t.drawStatus !== 'COMPLETED') throw new Error('DRAW_NOT_RUNNING');
    const config = t.drawConfig as unknown as DrawConfig;

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const rows = (await tx.tournamentMatch.findMany({
        where: { tournamentId },
      })) as unknown as MatchRow[];
      const row = rows.find((r) => r.id === matchId);
      if (!row) throw new Error('MATCH_NOT_FOUND');
      if (!isHumanRow(row)) throw new Error('VALIDATION_ERROR');
      const engine = this.toEngine(rows, config.regIds);
      const key = `r${row.round}-p${row.position}`;
      const em = engine.find((m) => m.key === key)!;

      let clearedCount = 0;
      if (downstreamScored(engine, key)) {
        if (!opts.resetDownstream) throw new Error('DOWNSTREAM_SCORED');
        for (const dk of downstreamKeys(engine, key)) {
          const dm = engine.find((m) => m.key === dk)!;
          if (dm.winner !== null && (dm.sets !== null || dm.forfeitTeam !== null)) {
            dm.sets = null;
            dm.winner = null;
            dm.forfeitTeam = null;
            clearedCount++;
          }
        }
      }
      em.sets = null;
      em.winner = null;
      em.forfeitTeam = null;
      recomputeFlow(engine);
      await this.persistEngineDiff(tx, rows, engine, config.regIds);

      if (t.drawStatus === 'COMPLETED') {
        await tx.tournament.update({ where: { id: tournamentId }, data: { drawStatus: 'RUNNING' } });
      }
      const names = await this.teamNamesFor(tx, em, config.regIds);
      await this.writeLog(tx, tournamentId, actorUserId, 'SCORE_CLEAR', {
        matchLabel: row.label,
        teamA: names[0],
        teamB: names[1],
        resetDownstream: Boolean(opts.resetDownstream),
        clearedCount,
      });
    }, { timeout: 10_000 });
  }

  // ------------------------------------------------------------------ Match en cours

  /**
   * Marque un match comme lancé (LIVE) : terrain + horodatage. Un match déjà scoré
   * n'est plus lançable, un match dont les deux équipes ne sont pas connues non plus.
   */
  async startMatch(
    clubId: string,
    tournamentId: string,
    matchId: string,
    courtLabel: string | null,
    actorUserId: string,
  ): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'RUNNING' && t.drawStatus !== 'COMPLETED') throw new Error('DRAW_NOT_RUNNING');
    const label = courtLabel === null ? null : courtLabel.trim().slice(0, 40) || null;

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const row = await tx.tournamentMatch.findFirst({
        where: { id: matchId, tournamentId },
        select: {
          id: true, label: true, winner: true, startedAt: true,
          teamARegistrationId: true, teamBRegistrationId: true,
          teamABye: true, teamBBye: true,
        },
      });
      if (!row) throw new Error('MATCH_NOT_FOUND');
      if (row.teamABye || row.teamBBye) throw new Error('MATCH_IS_BYE');
      if (row.winner !== null) throw new Error('MATCH_ALREADY_SCORED');
      if (row.teamARegistrationId === null || row.teamBRegistrationId === null) throw new Error('MATCH_NOT_READY');
      if (row.startedAt !== null) throw new Error('MATCH_ALREADY_STARTED');

      await tx.tournamentMatch.update({
        where: { id: matchId },
        data: { startedAt: new Date(), courtLabel: label },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'MATCH_START', {
        matchLabel: row.label,
        courtLabel: label,
      });
    }, { timeout: 10_000 });
  }

  /**
   * ANNONCE le terrain d'un match à suivre, sans le lancer : pas d'horodatage, donc pas « en
   * cours ». `null` retire l'annonce. Mêmes gardes que `startMatch` : on n'appelle pas des
   * joueurs qui ne savent pas encore contre qui ils jouent.
   */
  async announceCourt(clubId: string, tournamentId: string, matchId: string, courtLabel: string | null): Promise<void> {
    const t = await this.assertDrawTournament(clubId, tournamentId);
    if (t.drawStatus !== 'RUNNING' && t.drawStatus !== 'COMPLETED') throw new Error('DRAW_NOT_RUNNING');
    const label = courtLabel === null ? null : courtLabel.trim().slice(0, 40) || null;
    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const row = await tx.tournamentMatch.findFirst({
        where: { id: matchId, tournamentId },
        select: {
          winner: true, startedAt: true, teamARegistrationId: true, teamBRegistrationId: true,
          teamABye: true, teamBBye: true,
        },
      });
      if (!row) throw new Error('MATCH_NOT_FOUND');
      if (row.teamABye || row.teamBBye) throw new Error('MATCH_IS_BYE');
      if (row.winner !== null) throw new Error('MATCH_ALREADY_SCORED');
      if (row.teamARegistrationId === null || row.teamBRegistrationId === null) throw new Error('MATCH_NOT_READY');
      if (row.startedAt !== null) throw new Error('MATCH_ALREADY_STARTED');
      await tx.tournamentMatch.update({ where: { id: matchId }, data: { courtLabel: label } });
    }, { timeout: 10_000 });
  }

  /** Annule le lancement d'un match (erreur de manipulation). Ne touche jamais au score. */
  async unstartMatch(
    clubId: string,
    tournamentId: string,
    matchId: string,
    actorUserId: string,
  ): Promise<void> {
    await this.assertDrawTournament(clubId, tournamentId);

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const row = await tx.tournamentMatch.findFirst({
        where: { id: matchId, tournamentId },
        select: { id: true, label: true, winner: true },
      });
      if (!row) throw new Error('MATCH_NOT_FOUND');
      if (row.winner !== null) throw new Error('MATCH_ALREADY_SCORED');

      await tx.tournamentMatch.update({
        where: { id: matchId },
        data: { startedAt: null, courtLabel: null },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'MATCH_UNSTART', { matchLabel: row.label });
    }, { timeout: 10_000 });
  }

  // ------------------------------------------------------------------ Lecture publique

  /**
   * Projection publique (fiche tournoi + écran TV) — ALLOWLIST stricte, esprit
   * PUBLIC_TOURNAMENT_SELECT : noms des joueurs SEULS, jamais tél/licence/email/
   * userId/regId. Visible ssi PUBLISHED × RUNNING|COMPLETED (la composition en
   * cours n'est jamais publique).
   */
  async getPublicDraw(tournamentId: string) {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        id: true,
        name: true,
        category: true,
        gender: true,
        startTime: true,
        status: true,
        drawStatus: true,
        drawConfig: true,
        scoreFormat: true,
        palette: true,
        drawVisibility: true,
        club: { select: { name: true, slug: true } },
      },
    });
    if (!t || t.status === 'DRAFT') throw new Error('TOURNAMENT_NOT_FOUND');
    // ⚠️ `drawVisible` est le seul juge (cf. `detailsVisibility.ts`) : en OPEN, un tableau
    // tiré mais pas lancé est public ; en DAY_OF, seul le lancement l'ouvre.
    if (t.status !== 'PUBLISHED' || !drawVisible(t)) {
      throw new Error('DRAW_NOT_AVAILABLE');
    }
    const config = t.drawConfig as unknown as DrawConfig;
    const rows = (await prisma.tournamentMatch.findMany({
      where: { tournamentId },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    })) as unknown as MatchRow[];

    const refIds = [
      ...new Set(
        rows
          .flatMap((r) => [r.teamARegistrationId, r.teamBRegistrationId])
          .filter((id): id is string => id !== null),
      ),
    ];
    const regs = refIds.length
      ? ((await prisma.tournamentRegistration.findMany({
          where: { id: { in: refIds } },
          select: {
            id: true,
            captain: { select: { firstName: true, lastName: true } },
            partner: { select: { firstName: true, lastName: true } },
          },
        })) as NamedRegistration[])
      : [];
    const namesByReg = new Map<string, [string, string]>(
      regs.map((r) => [r.id, [fullName(r.captain), fullName(r.partner)] as [string, string]]),
    );
    const seedOf = (regId: string): number | null => {
      const i = config.regIds.indexOf(regId);
      return i >= 0 ? i + 1 : null;
    };
    const publicTeam = (regId: string | null) =>
      regId === null ? null : { players: namesByReg.get(regId) ?? ['?', '?'], seed: seedOf(regId) };

    const engine = this.toEngine(rows, config.regIds);
    const ranks = ranking(engine).map((r) => {
      const regId = config.regIds[r.team - 1];
      return {
        rank: r.rank,
        players: namesByReg.get(regId) ?? (['?', '?'] as [string, string]),
        points: fftPoints(t.category, t.gender, config.teamCount, r.rank),
      };
    });

    return {
      tournament: {
        id: t.id,
        name: t.name,
        category: t.category,
        gender: t.gender,
        startTime: t.startTime,
        clubName: t.club.name,
        clubSlug: t.club.slug,
        scoreFormat: (t.scoreFormat ?? DEFAULT_SCORE_FORMAT) as ScoreFormatKey,
        palette: resolveTournamentPalette(t.palette),
      },
      drawStatus: t.drawStatus as DrawStatus,
      size: config.size,
      rounds: Math.log2(config.size),
      teamCount: config.teamCount,
      matches: rows.map((r) => ({
        id: r.id,
        round: r.round,
        position: r.position,
        label: r.label,
        bracketFrom: r.bracketFrom,
        bracketTo: r.bracketTo,
        teamA: publicTeam(r.teamARegistrationId),
        teamB: publicTeam(r.teamBRegistrationId),
        teamABye: r.teamABye,
        teamBBye: r.teamBBye,
        sets: r.sets as number[][] | null,
        winner: r.winner as 1 | 2 | null,
        forfeitTeam: r.forfeitTeam as 1 | 2 | null,
        walkover: r.winner !== null && r.sets === null && r.forfeitTeam === null,
        winnerRank: r.winnerRank,
        loserRank: r.loserRank,
        winnerToMatchId: r.winnerToMatchId,
        winnerToSlot: r.winnerToSlot,
        loserToMatchId: r.loserToMatchId,
        loserToSlot: r.loserToSlot,
        startedAt: r.startedAt,
        courtLabel: r.courtLabel,
      })),
      ranking: ranks,
    };
  }

  /**
   * « Mon match, mon terrain, mon heure » — ce qu'un JOUEUR inscrit veut savoir en arrivant au
   * club, et rien d'autre.
   *
   * ⚠️ **Route à part, et pas un enrichissement de `getPublicDraw`** : celui-ci est servi à des
   * anonymes et n'expose que des NOMS (jamais un `regId`, jamais un `userId`). Identifier le
   * lecteur dans le tableau côté client obligerait à rapprocher des chaînes de caractères — deux
   * homonymes du club et le joueur lit le match de quelqu'un d'autre. Ici le rapprochement se
   * fait par `userId`, donc il est exact par construction.
   *
   * ⚠️ Réservé au binôme **CONFIRMÉ** : une inscription en liste d'attente n'est dans aucun
   * match, et lui montrer un écran vide serait pire que de ne rien lui proposer.
   */
  async getMyDraw(tournamentId: string, userId: string) {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, category: true, gender: true, status: true, drawStatus: true, drawConfig: true, drawVisibility: true },
    });
    if (!t || t.status === 'DRAFT') throw new Error('TOURNAMENT_NOT_FOUND');
    // Même module que le tableau public (`myDrawVisible`) : pas d'adversaire nommé avant que la
    // page ne le montre — mais une fois lancé, toujours servi, même tableau « jamais » public.
    if (t.status !== 'PUBLISHED' || !myDrawVisible(t)) {
      throw new Error('DRAW_NOT_AVAILABLE');
    }

    const mine = await prisma.tournamentRegistration.findFirst({
      where: {
        tournamentId,
        status: 'CONFIRMED',
        OR: [{ captainUserId: userId }, { partnerUserId: userId }],
      },
      select: {
        id: true,
        captain: { select: { firstName: true, lastName: true } },
        partner: { select: { firstName: true, lastName: true } },
      },
    });
    if (!mine) throw new Error('NOT_REGISTERED');

    const config = t.drawConfig as unknown as DrawConfig;
    const rows = (await prisma.tournamentMatch.findMany({
      where: { tournamentId },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    })) as unknown as MatchRow[];

    // Numéro d'affichage « M12 » : rang du match dans l'ordre (tour, position) sur TOUT le
    // tableau — même règle que `matchNumber` côté client, pour que les deux écrans se citent.
    const numberOf = new Map(rows.map((r, i) => [r.id, i + 1]));

    const refIds = [...new Set(rows.flatMap((r) => [r.teamARegistrationId, r.teamBRegistrationId])
      .filter((id): id is string => id !== null))];
    const regs = refIds.length
      ? ((await prisma.tournamentRegistration.findMany({
          where: { id: { in: refIds } },
          select: {
            id: true,
            captain: { select: { firstName: true, lastName: true } },
            partner: { select: { firstName: true, lastName: true } },
          },
        })) as NamedRegistration[])
      : [];
    const namesByReg = new Map<string, [string, string]>(
      regs.map((r) => [r.id, [fullName(r.captain), fullName(r.partner)] as [string, string]]),
    );

    const myMatches = rows
      .filter((r) => r.teamARegistrationId === mine.id || r.teamBRegistrationId === mine.id)
      .sort((a, b) => a.round - b.round || a.position - b.position);

    /** Qui est en face, ou d'où il viendra si l'amont n'est pas tranché. */
    const facing = (r: MatchRow) => {
      const iAmA = r.teamARegistrationId === mine.id;
      const otherId = iAmA ? r.teamBRegistrationId : r.teamARegistrationId;
      const otherBye = iAmA ? r.teamBBye : r.teamABye;
      if (otherId) return { opponent: namesByReg.get(otherId) ?? null, source: null as string | null };
      if (otherBye) return { opponent: null, source: 'Exempt' };
      const slot = iAmA ? 2 : 1;
      const asWinner = rows.find((x) => x.winnerToMatchId === r.id && x.winnerToSlot === slot);
      if (asWinner) return { opponent: null, source: `Vainqueur M${numberOf.get(asWinner.id)}` };
      const asLoser = rows.find((x) => x.loserToMatchId === r.id && x.loserToSlot === slot);
      if (asLoser) return { opponent: null, source: `Perdant M${numberOf.get(asLoser.id)}` };
      return { opponent: null, source: null };
    };

    const played = myMatches
      .filter((r) => r.winner !== null && r.sets !== null)
      .map((r) => {
        const iAmA = r.teamARegistrationId === mine.id;
        const sets = r.sets as number[][] | null;
        return {
          label: r.label,
          matchNumber: numberOf.get(r.id)!,
          opponent: facing(r).opponent,
          // Les manches sont stockées du côté de l'équipe A : on les retourne pour que le
          // joueur lise TOUJOURS son propre score en premier.
          sets: sets ? sets.map(([a, b]) => (iAmA ? [a, b] : [b, a])) : null,
          won: r.winner === (iAmA ? 1 : 2),
        };
      });

    const pending = myMatches.find((r) => r.winner === null);
    const upcoming = pending
      ? {
          label: pending.label,
          matchNumber: numberOf.get(pending.id)!,
          courtLabel: pending.courtLabel,
          startedAt: pending.startedAt,
          ...facing(pending),
        }
      : null;

    const engine = this.toEngine(rows, config.regIds);
    const myTeamIndex = config.regIds.indexOf(mine.id) + 1;
    const mineRank = ranking(engine).find((r) => r.team === myTeamIndex)?.rank ?? null;

    return {
      drawStatus: t.drawStatus as DrawStatus,
      team: {
        players: [fullName(mine.captain), fullName(mine.partner)] as [string, string],
        seed: myTeamIndex > 0 ? myTeamIndex : null,
      },
      upcoming,
      played,
      rank: mineRank,
      points: mineRank != null ? fftPoints(t.category, t.gender, config.teamCount, mineRank) : null,
    };
  }

  /** Noms dénormalisés des deux équipes d'un match (pour le journal). */
  private async teamNamesFor(
    tx: Prisma.TransactionClient,
    em: EngineMatch,
    regIds: string[],
  ): Promise<[string, string]> {
    const regOf = (s: SlotState): string | null =>
      s !== null && s !== 'BYE' ? regIds[s.team - 1] : null;
    const ids = [regOf(em.slots[0]), regOf(em.slots[1])].filter((x): x is string => x !== null);
    const regs = (await tx.tournamentRegistration.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        captain: { select: { firstName: true, lastName: true } },
        partner: { select: { firstName: true, lastName: true } },
      },
    })) as NamedRegistration[];
    const byId = new Map(regs.map((r) => [r.id, `${fullName(r.captain)} & ${fullName(r.partner)}`]));
    const nameOf = (s: SlotState): string => {
      const id = regOf(s);
      return id ? byId.get(id) ?? '?' : 'Exempt';
    };
    return [nameOf(em.slots[0]), nameOf(em.slots[1])];
  }
}
