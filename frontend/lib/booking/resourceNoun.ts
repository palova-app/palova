/**
 * Registre UNIQUE des mots qui désignent une ressource réservable : « terrain », « court »,
 * « simulateur »… Tout texte qui nomme une ressource passe par ici, jamais par un « terrain »
 * écrit en dur — un simulateur de golf se lisait « Terrain 1 » partout.
 *
 * ⚠️ Le GENRE est porté même si les mots en service sont masculins : `table`, `piste` et `baie`
 * sont autorisés au catalogue, et un accord codé au masculin mentirait le jour où l'un d'eux sert.
 *
 * ⚠️ Miroir du backend `backend/src/utils/resourceNoun.ts`, gardé aligné par un test qui LIT
 * ce fichier-là (`__tests__/lib/booking/resourceNoun.test.ts`, modèle `scoreFormat.test.ts`).
 */
export const RESOURCE_NOUNS = ['terrain', 'court', 'table', 'piste', 'baie', 'simulateur'] as const;
export type ResourceNoun = (typeof RESOURCE_NOUNS)[number];

const FORMS: Record<ResourceNoun, { one: string; many: string; feminine: boolean }> = {
  terrain:    { one: 'terrain',    many: 'terrains',    feminine: false },
  court:      { one: 'court',      many: 'courts',      feminine: false },
  table:      { one: 'table',      many: 'tables',      feminine: true },
  piste:      { one: 'piste',      many: 'pistes',      feminine: true },
  baie:       { one: 'baie',       many: 'baies',       feminine: true },
  simulateur: { one: 'simulateur', many: 'simulateurs', feminine: false },
};

/** Formes d'un mot ; « terrain » quand il est absent ou hors registre (données anciennes). */
export function nounForms(noun: string | null | undefined) {
  return FORMS[(noun ?? '') as ResourceNoun] ?? FORMS.terrain;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Le mot accordé : pluriel dès 2, majuscule sur demande. */
export function resourceWord(noun: string | null | undefined, opts: { count?: number; capital?: boolean } = {}): string {
  const f = nounForms(noun);
  const w = (opts.count ?? 1) >= 2 ? f.many : f.one;
  return opts.capital ? cap(w) : w;
}

/** Titre d'une liste qui peut mélanger plusieurs sports : « Terrains », « Terrains & simulateurs ». */
export function resourcesHeading(nouns: Array<string | null | undefined>): string {
  const distinct = Array.from(new Set(nouns.map((n) => nounForms(n).one)));
  if (distinct.length === 0) return 'Terrains';
  return cap(distinct.map((n) => nounForms(n).many).join(' & '));
}

/** « ce terrain », « cette piste » — le démonstratif accordé au genre du mot. */
export function thisResource(noun: string | null | undefined): string {
  const f = nounForms(noun);
  return `${f.feminine ? 'cette' : 'ce'} ${f.one}`;
}

/** « le terrain », « la piste ». */
export function theResource(noun: string | null | undefined): string {
  const f = nounForms(noun);
  return `${f.feminine ? 'la' : 'le'} ${f.one}`;
}

/** « du terrain », « de la piste ». */
export function ofResource(noun: string | null | undefined): string {
  const f = nounForms(noun);
  return `${f.feminine ? 'de la' : 'du'} ${f.one}`;
}
