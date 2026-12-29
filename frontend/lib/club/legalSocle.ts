/** Miroir front de `backend/src/services/club/legalSocle.ts` — garder les deux synchro.
 *  `mediatorName` (médiateur de la consommation) n'est PAS dans le socle bloquant : la loi en
 *  fait une obligation du club, mais Palova ne veut pas être celui qui bloque l'encaissement
 *  en ligne pour ce champ précis — il reste éditable dans `/admin/pages`, juste non bloquant. */
export const LEGAL_SOCLE_FIELDS = [
  'legalEntityName', 'legalForm', 'siret',
  'legalRepresentative', 'legalEmail', 'legalPhone',
] as const;

export type LegalSocleField = typeof LEGAL_SOCLE_FIELDS[number];
export type LegalSocleClub = Record<LegalSocleField, string | null>;

/** Libellés de TOUS les champs affichables dans /admin/pages, socle bloquant ou non
 *  (mediatorName y figure pour le formulaire, sans faire partie de `LEGAL_SOCLE_FIELDS`). */
export const LEGAL_SOCLE_LABELS: Record<LegalSocleField | 'mediatorName', string> = {
  legalEntityName: 'Raison sociale',
  legalForm: 'Forme juridique',
  siret: 'SIRET',
  legalRepresentative: 'Directeur de la publication',
  legalEmail: 'E-mail de contact',
  legalPhone: 'Téléphone',
  mediatorName: 'Médiateur de la consommation',
};

export function clubLegalComplete(club: LegalSocleClub): boolean {
  return LEGAL_SOCLE_FIELDS.every((f) => (club[f] ?? '').trim().length > 0);
}

export function missingLegalFields(club: LegalSocleClub): LegalSocleField[] {
  return LEGAL_SOCLE_FIELDS.filter((f) => (club[f] ?? '').trim().length === 0);
}
