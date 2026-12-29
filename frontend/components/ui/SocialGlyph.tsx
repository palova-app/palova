import type { SocialKind } from '@/lib/club/socialLinks';

/**
 * Glyphe d'un réseau, au trait (même famille que `Icon` : viewBox 24, trait 1,8, bouts ronds).
 * Volontairement pas les logos officiels en couleur : une rangée de six marques criardes
 * volerait la page au club — c'est SA couleur qui les porte.
 */
export function SocialGlyph({ kind, size = 18, color = 'currentColor' }: { kind: SocialKind; size?: number; color?: string }) {
  const common = { fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {kind === 'facebook' && (
        <path {...common} d="M14.5 8H16V4.5h-2.2C11.2 4.5 10 6 10 8.4V10.5H8V14h2v6h3.5v-6h2.3l.5-3.5h-2.8V8.9c0-.6.3-.9 1-.9z" />
      )}
      {kind === 'instagram' && (
        <g {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.2" cy="6.8" r=".6" fill={color} />
        </g>
      )}
      {kind === 'tiktok' && (
        <path {...common} d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5M14 4c.4 2.4 2 4 4.5 4.3" />
      )}
      {kind === 'youtube' && (
        <g {...common}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
          <path d="M10 9.2v5.6l4.8-2.8z" fill={color} />
        </g>
      )}
      {kind === 'linkedin' && (
        <g {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <path d="M8 10.5V16M8 7.8v.1M11.5 16v-5.5M11.5 13c0-1.6 1-2.6 2.3-2.6s2.2.9 2.2 2.6V16" />
        </g>
      )}
      {kind === 'x' && (
        <path {...common} d="M5 4.5l14 15M19 4.5l-5.8 6.4M10.6 13.3L5 19.5" />
      )}
      {kind === 'tenup' && (
        <g {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M5.5 6.5c3 2.5 3 8.5 0 11M18.5 6.5c-3 2.5-3 8.5 0 11" />
        </g>
      )}
      {kind === 'website' && (
        <g {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.4 2.3 3.5 5.2 3.5 8.5s-1.1 6.2-3.5 8.5c-2.4-2.3-3.5-5.2-3.5-8.5s1.1-6.2 3.5-8.5z" />
        </g>
      )}
    </svg>
  );
}
