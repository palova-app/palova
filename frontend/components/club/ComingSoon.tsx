import type { ClubBrand } from '@/lib/api';
import { BACKGROUND_TINTS, DEFAULT_BACKGROUND_TINT, TITLE_FONTS, inkOn, type BackgroundTint, type TitleFontKey } from '@/lib/theme/theme';
import { closedTexts } from '@/lib/access/closedSite';

/**
 * Ce que voit l'extérieur tant que le club n'a pas publié son site.
 *
 * ⚠️ Une PORTE, pas une vitrine réduite : ni terrains, ni tarifs, ni events, ni compte à
 * rebours. Tout ce qu'on y ajouterait serait précisément le contenu que le club a décidé de
 * ne pas montrer — un test le garde.
 *
 * ⚠️ Rendu HORS `ClubProvider`, avec des styles dérivés de ses seules props : le provider
 * charge le club côté client, ce qui ferait clignoter le thème sur la seule page où le club
 * n'a droit qu'à une impression. C'est aussi pourquoi il ne consomme pas `useTheme` — il lit
 * les catalogues directement, en `daylight` : une porte close se rend en clair, sans avoir à
 * connaître la préférence d'un visiteur qu'on ne laisse pas entrer.
 */
export function ComingSoon({ brand }: { brand: ClubBrand }) {
  const accent = brand.accentColor;
  // Catalogues FERMÉS : une valeur inconnue (payload d'une version ultérieure) retombe sur le
  // défaut plutôt que de rendre du blanc sur du blanc.
  const n = (BACKGROUND_TINTS[brand.backgroundTint as BackgroundTint] ?? BACKGROUND_TINTS[DEFAULT_BACKGROUND_TINT]).daylight;
  const fonts = TITLE_FONTS[brand.titleFont as TitleFontKey] ?? TITLE_FONTS.sport;
  // Ce que le club a choisi d'annoncer — motif, ou textes qu'il a réécrits.
  const { badge, message } = closedTexts(brand);

  return (
    <main style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 18,
      padding: '40px 24px', textAlign: 'center',
      background: n.bg, color: n.text,
      fontFamily: 'var(--font-ui), system-ui, sans-serif',
    }}>
      {brand.logoUrl && (
        // Décoratif : le nom du club est juste en dessous, en toutes lettres.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={brand.logoUrl} alt="" width={76} height={76}
          style={{ borderRadius: 20, objectFit: 'cover' }} />
      )}

      <span style={{
        background: accent, color: inkOn(accent), borderRadius: 20,
        padding: '5px 15px', fontSize: 11.5, fontWeight: 800,
        letterSpacing: 2, textTransform: 'uppercase',
      }}>
        {badge}
      </span>

      <h1 style={{
        margin: 0, fontFamily: fonts.title, fontSize: 42, fontWeight: 700, lineHeight: 1.1,
      }}>
        {brand.name}
      </h1>

      {brand.tagline && (
        <p style={{ margin: 0, maxWidth: 460, fontSize: 15.5, lineHeight: 1.6, color: n.textMute }}>
          {brand.tagline}
        </p>
      )}

      <p style={{ margin: '8px 0 0', fontSize: 13.5, color: n.textFaint }}>
        {message}
      </p>

      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/login" style={{
        marginTop: 6, fontSize: 13, fontWeight: 700, color: n.text,
        textDecoration: 'underline', textUnderlineOffset: 3,
      }}>
        Accès équipe du club
      </a>
    </main>
  );
}
