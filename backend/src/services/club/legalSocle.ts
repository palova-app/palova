import type { Prisma } from '@prisma/client';

/**
 * Champs d'identité légale minimum pour vendre en ligne et apparaître dans les surfaces
 * d'agrégation (annuaire, calendrier national, parties nationales). `address`/`city` sont
 * déjà non-nulles à la création ; `vatNumber`/`mediatorUrl` restent facultatifs (une
 * association non assujettie n'a pas de TVA). `mediatorName` (médiateur de la consommation)
 * est également facultatif ici : la loi en fait une obligation du club vendant à des
 * particuliers, mais Palova ne veut pas être celui qui bloque l'encaissement en ligne pour
 * ce champ précis — le champ reste disponible dans `/admin/pages`, juste non bloquant.
 *
 * Source unique : ce littéral, vérifié par `satisfies Prisma.ClubSelect` (un nom de champ
 * qui n'existe pas sur `Club` casse la compilation, contrairement à un `as` aveugle).
 * `LEGAL_SOCLE_FIELDS`/`LEGAL_SOCLE_WHERE`/complétude/champs manquants en dérivent tous —
 * ajouter un champ ici les met tous à jour d'un coup.
 */
export const LEGAL_SOCLE_SELECT = {
  legalEntityName: true, legalForm: true, siret: true,
  legalRepresentative: true, legalEmail: true, legalPhone: true,
} satisfies Prisma.ClubSelect;

export type LegalSocleField = keyof typeof LEGAL_SOCLE_SELECT;
export type LegalSocleClub = Record<LegalSocleField, string | null>;

/** Ordre du socle, dérivé du select (insertion order des clés) — jamais listé une 2ᵉ fois. */
export const LEGAL_SOCLE_FIELDS = Object.keys(LEGAL_SOCLE_SELECT) as LegalSocleField[];

/**
 * Condition Prisma « socle complet » — à répandre dans le `where` d'une requête d'agrégation.
 * ⚠️ Invariant non vérifié ici : suppose que les écritures normalisent les chaînes vides en
 * `null` (cf. `club.service.ts` `updateClub`, helper `legal()` : `v.trim() || null`) — sinon
 * un `siret: ''` passerait ce filtre DB (`{ not: null }` seul) tout en étant traité comme
 * absent par `clubLegalComplete`/`missingLegalFields` (qui trim côté app), un split-brain.
 */
export const LEGAL_SOCLE_WHERE: Prisma.ClubWhereInput = Object.fromEntries(
  LEGAL_SOCLE_FIELDS.map((f) => [f, { not: null }]),
) as Prisma.ClubWhereInput;

export function clubLegalComplete(club: LegalSocleClub): boolean {
  return LEGAL_SOCLE_FIELDS.every((f) => (club[f] ?? '').trim().length > 0);
}

export function missingLegalFields(club: LegalSocleClub): LegalSocleField[] {
  return LEGAL_SOCLE_FIELDS.filter((f) => (club[f] ?? '').trim().length === 0);
}
