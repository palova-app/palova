/** Les réseaux dont les liens portent `?via=` — même liste fermée que le backend
 *  (`services/prospect/inboundSource.ts`), qui revalide de toute façon. */
const VIAS = ['linkedin', 'instagram'] as const;
export type Via = (typeof VIAS)[number];

export function readVia(search: string): Via | null {
  const v = (new URLSearchParams(search).get('via') || '').toLowerCase();
  return (VIAS as readonly string[]).includes(v) ? (v as Via) : null;
}

/** L'adresse du club de démonstration, sur la racine visitée (jamais de saut .fr → .app). */
export function demoUrlFor(host: string, protocol: string): string {
  const bare = host.replace(/^www\./, '');
  return `${protocol}//demo.${bare}/`;
}
