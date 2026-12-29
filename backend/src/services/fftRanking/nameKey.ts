/**
 * Le nom « simplifié » qui relie une ligne du classement FFT à un joueur Palova.
 * ⚠️ SEULE implémentation : elle sert à l'import ET à la recherche des candidats.
 * Deux copies dériveraient et plus personne ne se retrouverait.
 */
export function fftNormalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fftNameKey(lastName: string, firstName: string): string {
  const l = fftNormalize(lastName);
  const f = fftNormalize(firstName);
  return l && f ? `${l}|${f}` : '';
}

const HAS_LETTER = /[A-ZÀ-ÖØ-Þ]/;

/** « DUPUIS MARTINEZ Inigo » → NOM = suite de mots en capitales, prénom = le reste. */
export function splitFftPlayerName(raw: string): { lastName: string; firstName: string } {
  const words = raw.trim().split(/\s+/);
  let k = 0;
  while (k < words.length - 1 && words[k] === words[k].toUpperCase() && HAS_LETTER.test(words[k])) k++;
  const cut = k || 1;
  return { lastName: words.slice(0, cut).join(' '), firstName: words.slice(cut).join(' ') };
}

export function isAnonymousFftName(raw: string): boolean {
  return fftNormalize(raw) === 'joueur anonyme';
}
