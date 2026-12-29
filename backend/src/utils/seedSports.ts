/**
 * Catalogue des sports gérés par la plateforme — source UNIQUE.
 *
 * ⚠️ Il vit ici, dans `src/`, et pas dans `prisma/seed.ts`, parce que ses deux appelants n'ont
 * pas le même chemin d'exécution : le seed de dev (`prisma/seed.ts`) ET le moteur de décor
 * (`services/prospectDemo/populate.ts`), qui tourne EN PRODUCTION. Un module de `src/` ne peut
 * pas importer depuis `prisma/` (contrainte `rootDir`) — même déménagement que
 * `prisma/seed-offers.ts` → `src/utils/seedOffers.ts`.
 *
 * ⚠️ Jusqu'au 2026-08-22, seul `padel` était inséré en production : `prisma/seed.ts` ne part
 * jamais en prod, `populate.ts` n'upsertait que le padel, et AUCUNE migration ne posait le
 * catalogue. Conséquence invisible mais totale : **on ne pouvait pas créer un club de tennis**
 * (`addClubSport` n'a aucun `Sport` à rattacher). La migration `add_sports_catalog` pose les
 * cinq sports de raquette, `add_golf_simulator` le simulateur ; ce module les garde alignés
 * ensuite.
 */

import type { PrismaClient } from '@prisma/client';

/** Matériaux de surface disponibles pour le tennis (liste FFT des revêtements homologués). */
export const TENNIS_SURFACES = [
  'Béton poreux', 'Dalles plastiques', 'Enrobé poreux', 'Gazon naturel', 'Gazon synthétique',
  'Moquette', 'Parquet', 'Résine', 'Sable',
  'Tapis caoutchouc / Revêtement caoutchouc', 'Tapis synthétique / Revêtement synthétique',
  'Terre artificielle', 'Terre battue traditionnelle',
] as const;

export interface SportSeed {
  key: string;
  name: string;
  resourceNoun: string;
  defaultSlotStepMin: number;
  defaultDurationsMin: number[];
  surfaces: string[];
  icon: string;
  hasLighting: boolean;
  /** Loué en entier : celui qui réserve paie tout (simulateur de golf). */
  soldWhole: boolean;
}

/**
 * ⚠️ `defaultSlotStepMin` n'est LU PAR PERSONNE au calcul de la grille (cf. « Pas de la grille »
 * dans CLAUDE.md) : le pas effectif vient de `Resource.slotStepMin` → `ClubSport.slotStepMin` →
 * la durée. Ne pas s'en servir comme défaut, ça échelonnerait les départs de tous les clubs.
 */
export const SPORTS: SportSeed[] = [
  { key: 'padel',      name: 'Padel',      resourceNoun: 'terrain', defaultSlotStepMin: 30, defaultDurationsMin: [90],           surfaces: [],                    icon: '🎾', hasLighting: true, soldWhole: false },
  { key: 'tennis',     name: 'Tennis',     resourceNoun: 'court',   defaultSlotStepMin: 30, defaultDurationsMin: [60, 90, 120],  surfaces: [...TENNIS_SURFACES],  icon: '🎾', hasLighting: true, soldWhole: false },
  { key: 'pickleball', name: 'Pickleball', resourceNoun: 'court',   defaultSlotStepMin: 30, defaultDurationsMin: [60, 90],       surfaces: [],                    icon: '🥒', hasLighting: true, soldWhole: false },
  { key: 'squash',     name: 'Squash',     resourceNoun: 'court',   defaultSlotStepMin: 30, defaultDurationsMin: [45, 60],       surfaces: [],                    icon: '🟦', hasLighting: true, soldWhole: false },
  { key: 'badminton',  name: 'Badminton',  resourceNoun: 'terrain', defaultSlotStepMin: 30, defaultDurationsMin: [45, 60, 90],   surfaces: [],                    icon: '🏸', hasLighting: true, soldWhole: false },
  { key: 'golf-sim',   name: 'Simulateur de golf', resourceNoun: 'simulateur', defaultSlotStepMin: 30, defaultDurationsMin: [60, 120], surfaces: [], icon: '⛳', hasLighting: false, soldWhole: true },
];

/** Le sport de ce `key`, ou lève — pour que l'appelant ne recopie pas une définition. */
export function sportSeed(key: string): SportSeed {
  const s = SPORTS.find((x) => x.key === key);
  if (!s) throw new Error(`SPORT_SEED_UNKNOWN:${key}`);
  return s;
}

/** Client Prisma réduit à ce dont on a besoin (le vrai client, ou une transaction). */
type SportUpserter = { sport: Pick<PrismaClient['sport'], 'upsert'> };

/**
 * Pose ou remet à jour le catalogue. Idempotent, appelable en dev comme en prod.
 * Passer `keys` pour n'en poser qu'une partie (le décor de démo n'a besoin que du padel).
 */
export async function seedSports(prisma: SportUpserter, keys?: string[]): Promise<void> {
  const wanted = keys ? SPORTS.filter((s) => keys.includes(s.key)) : SPORTS;
  for (const s of wanted) {
    await prisma.sport.upsert({
      where: { key: s.key },
      update: {
        name: s.name, resourceNoun: s.resourceNoun, defaultSlotStepMin: s.defaultSlotStepMin,
        defaultDurationsMin: s.defaultDurationsMin, surfaces: s.surfaces, icon: s.icon,
        hasLighting: s.hasLighting, soldWhole: s.soldWhole, published: true,
      },
      create: { ...s, published: true },
    });
  }
}
