/** Les réseaux dont on suit la provenance (`?via=` des liens publiés). Liste fermée : une
 *  valeur libre finirait dans l'écran de prospection telle que l'a tapée n'importe qui. */
const KNOWN = ['linkedin', 'instagram'] as const;

/** La `source` d'un prospect venu de lui-même par la page vitrine. */
export function inboundSource(via: string | null | undefined): string {
  const v = (via || '').trim().toLowerCase();
  return (KNOWN as readonly string[]).includes(v) ? `reseaux-${v}` : 'reseaux';
}
