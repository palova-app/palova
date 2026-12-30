'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Logotype, ThemeToggle } from '@/components/ui/atoms';
import { TWO_WAYS_NAV, TWO_WAYS_PATH } from '@/lib/club/twoWays';

// Fond de PAGE fixe (comme le hero, comme les cartes ardoise du thème) : brume bleue claire le
// jour, marine la nuit — pas la couleur d'un club de passage, celle de Palova sur ces pages.
export const PAGE_BG = { daylight: '#e4eff9', floodlit: '#0c141a' };

/**
 * En-tête collant de la vitrine et de ses pages par besoin.
 * `base` : page qui porte les sections (« » sur /pour-les-clubs même, son chemin ailleurs). Les
 * deux gestes, démo et ouverture, sont en bas de CHAQUE page : leurs ancres restent locales.
 */
export function LandingHeader({ base = '' }: { base?: string }) {
  const { th, mode } = useTheme();
  const nav: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.textMute, textDecoration: 'none', whiteSpace: 'nowrap',
  };
  return (
    <header style={{ position: 'sticky', top: 0, zIndex: 10, background: PAGE_BG[mode], borderBottom: `1px solid ${th.line}`, padding: '12px 16px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        {/* ⚠️ `href` explicite : par défaut le logotype mène à `/`, qui est FERMÉ en prod. */}
        <Logotype size={24} href={base || '#haut'} />
        <nav className="pl-landing-nav" aria-label="Sections" style={{ alignItems: 'center', gap: 18 }}>
          <a href={`${base}#logiciel`} style={nav}>Fonctionnalités</a>
          <a href={`${base}#tarifs`} style={nav}>Tarifs</a>
          <a href={TWO_WAYS_PATH} className="pl-landing-nav-wide" style={nav}>{TWO_WAYS_NAV}</a>
          <a href={`${base}#faq`} style={nav}>Questions</a>
        </nav>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ThemeToggle />
          <a href="#demo" className="pl-landing-login" style={nav}>Voir la démo</a>
          <a href="#pilote" style={{
            borderRadius: 30, padding: '9px 16px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 13,
            textDecoration: 'none', background: th.text, color: th.bg, whiteSpace: 'nowrap',
          }}>
            Ouvrir mon club
          </a>
        </div>
      </div>
    </header>
  );
}
