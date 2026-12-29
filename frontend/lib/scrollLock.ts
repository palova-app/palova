/**
 * Verrou de défilement du fond, à compteur. Un dialogue qui ouvre une confirmation par-dessus
 * pose deux verrous : sans compteur, fermer la confirmation rendrait le défilement au fond
 * alors que le dialogue est encore ouvert.
 */
let depth = 0;
let saved = '';

export function lockScroll(): void {
  if (typeof document === 'undefined') return;
  if (depth === 0) {
    saved = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  depth += 1;
}

export function unlockScroll(): void {
  if (typeof document === 'undefined') return;
  if (depth === 0) return; // déverrouillage orphelin (double démontage) : sans effet
  depth -= 1;
  if (depth === 0) document.body.style.overflow = saved;
}
