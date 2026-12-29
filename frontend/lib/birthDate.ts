// Helpers purs du champ « date de naissance » : elle se TAPE (jj/mm/aaaa), elle ne se
// feuillette pas. Un calendrier mois par mois est un mauvais outil pour une date vieille
// de 40 ans (≈ 480 clics de navigation), et le picker natif du navigateur l'est autant.
// Aucune dépendance à un composant : masque, analyse et libellés travaillent sur des
// chaînes, en arithmétique de clés "YYYY-MM-DD" (insensible au fuseau du navigateur).

import { todayKey } from './agenda/calendar';

/** Première année acceptée — au-delà, c'est une faute de frappe, pas un centenaire. */
export const MIN_BIRTH_YEAR = 1900;

/** Aide affichée sous le champ tant qu'aucune date valide n'est saisie. */
export const BIRTH_DATE_HINT = 'Ex. 14/03/1985';

/** Chiffres d'une saisie, plafonnés à 8 (jjmmaaaa). */
function digitsOf(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

/**
 * Masque de saisie : n'accepte que des chiffres et pose les « / » toute seule.
 *
 * `previous` (la saisie d'avant) sert à distinguer frappe et effacement : le séparateur
 * « à venir » n'est ajouté qu'en frappe, sinon la barre reviendrait à chaque retour
 * arrière ("12/" → "12" → "12/") et le champ serait ineffaçable.
 */
export function maskBirthDate(raw: string, previous = ''): string {
  // Un collage ISO ("1985-03-14", format des payloads) serait sinon lu "19/85/0314".
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;

  const digits = digitsOf(raw);
  const grew = raw.length > previous.length;

  let out = digits.slice(0, 2);
  if (digits.length > 2) out += `/${digits.slice(2, 4)}`;
  if (digits.length > 4) out += `/${digits.slice(4, 8)}`;
  if (grew && (digits.length === 2 || digits.length === 4)) out += '/';
  return out;
}

export interface BirthDateParse {
  /** "YYYY-MM-DD" si la saisie est une date complète et valide, sinon null. */
  key: string | null;
  /** Message d'erreur, court (une ligne même dans une colonne de grille admin). */
  error: string | null;
  /** Vrai tant que la saisie n'a pas ses 8 chiffres : on n'alerte pas pendant la frappe. */
  incomplete: boolean;
}

/** Nombre de jours du mois (m = 1..12), années bissextiles comprises. */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Analyse une saisie "jj/mm/aaaa" (les séparateurs sont ignorés : seuls les chiffres comptent).
 * `todayK` est injectable pour les tests — par défaut le jour courant du navigateur.
 */
export function parseBirthDate(text: string, todayK = todayKey()): BirthDateParse {
  const digits = digitsOf(text);
  if (digits.length === 0) return { key: null, error: null, incomplete: true };
  if (digits.length < 8) return { key: null, error: 'Date incomplète (jj/mm/aaaa)', incomplete: true };

  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));

  if (month < 1 || month > 12) return { key: null, error: 'Mois invalide (01 à 12)', incomplete: false };
  if (year < MIN_BIRTH_YEAR) return { key: null, error: `Année invalide (après ${MIN_BIRTH_YEAR})`, incomplete: false };
  if (day < 1 || day > daysInMonth(year, month)) return { key: null, error: 'Cette date n’existe pas', incomplete: false };

  const key = `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
  // Comparaison lexicographique de deux clés "YYYY-MM-DD" = comparaison chronologique.
  if (key > todayK) return { key: null, error: 'Date dans le futur', incomplete: false };

  return { key, error: null, incomplete: false };
}

/** "YYYY-MM-DD" → "DD/MM/YYYY" (sans passer par Date : aucun décalage de fuseau). */
export function birthDateText(key: string): string {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

/** Âge en années révolues au jour `todayK`. */
export function ageFromKey(key: string, todayK = todayKey()): number {
  const [y, m, d] = key.split('-').map(Number);
  const [ty, tm, td] = todayK.split('-').map(Number);
  const beforeBirthday = tm < m || (tm === m && td < d);
  return ty - y - (beforeBirthday ? 1 : 0);
}

/** Confirmation lisible de ce qui vient d'être tapé : "14 mars 1985 · 41 ans". */
export function birthDateSummary(key: string, todayK = todayKey()): string {
  const [y, m, d] = key.split('-').map(Number);
  const label = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
  const age = ageFromKey(key, todayK);
  const ageLabel = age < 1 ? 'moins d’un an' : age === 1 ? '1 an' : `${age} ans`;
  return `${label} · ${ageLabel}`;
}
