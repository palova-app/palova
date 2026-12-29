/**
 * Miroir client de `backend/src/services/caisse/saleNature.ts` — les LIBELLÉS de la nature d'une
 * vente, et rien d'autre.
 *
 * ⚠️ Le client ne CLASSE jamais : le serveur envoie la nature déjà décidée. Refaire le
 * classement ici fabriquerait deux réponses à « d'où vient cet euro » — exactement la famille
 * de piège des « DEUX grilles jumelles ». Ce fichier ne porte que ce que le backend ne peut
 * pas porter : les mots français et les teintes.
 *
 * ⚠️ La liste est gardée alignée par `frontend/__tests__/lib/caisse/saleNature.test.ts`, qui LIT le
 * fichier backend (modèle `scoreFormat.test.ts`). Une nature ajoutée d'un seul côté fait
 * rougir la suite.
 */
import { ACCENTS } from '@/lib/theme/theme';

export const SALE_NATURES = [
  'COURT',
  'COACHING',
  'TOURNAMENT',
  'EVENT',
  'PACKAGE_SALE',
  'SUBSCRIPTION_SALE',
  'NO_SHOW',
  'OTHER',
] as const;

export type SaleNature = (typeof SALE_NATURES)[number];

const LABELS: Record<SaleNature, string> = {
  COURT: 'Terrains',
  COACHING: 'Cours',
  TOURNAMENT: 'Tournois',
  EVENT: 'Animations',
  PACKAGE_SALE: 'Carnets vendus',
  SUBSCRIPTION_SALE: 'Abonnements vendus',
  NO_SHOW: 'Absences facturées',
  OTHER: 'Autre',
};

/** Libellé français d'une nature. Une clé inconnue se rend telle quelle plutôt que de
 *  disparaître : un euro non nommé doit rester visible. */
export function saleNatureLabel(nature: string): string {
  return LABELS[nature as SaleNature] ?? nature;
}

/**
 * Teinte d'une nature. Reprend les couleurs déjà associées aux mêmes notions ailleurs dans
 * l'admin (`TYPE_TINTS` de la fiche membre) pour que « Terrains » ait la même couleur des
 * deux côtés du back-office.
 */
const TINTS: Record<SaleNature, string> = {
  COURT: ACCENTS.blue,
  COACHING: ACCENTS.apricot,
  TOURNAMENT: ACCENTS.violet,
  EVENT: ACCENTS.cyan,
  PACKAGE_SALE: ACCENTS.emerald,
  SUBSCRIPTION_SALE: ACCENTS.lime,
  NO_SHOW: ACCENTS.coral,
  OTHER: ACCENTS.blue,
};

export function saleNatureTint(nature: string, fallback: string): string {
  return TINTS[nature as SaleNature] ?? fallback;
}
