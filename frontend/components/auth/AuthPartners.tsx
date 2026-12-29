'use client';
import { Sponsor, assetUrl } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { HERO_INK } from '@/components/agenda/AgendaHero';

/** Plafonds d'affichage. Le bandeau mobile pousse déjà le formulaire vers le bas :
 *  4 tuiles tiennent sur une seule rangée à 360 px de large. */
export const AUTH_PARTNERS_MAX = 6;
export const AUTH_PARTNERS_MAX_COMPACT = 4;

/**
 * Bandeau de logos partenaires du panneau de marque des pages d'auth.
 * Présentation PURE : la liste arrive déjà chargée (cf. AuthShell), rien n'est
 * fetché ici. Rend `null` sur une liste vide — jamais de libellé orphelin.
 *
 * ⚠️ Volontairement STATIQUE : pas de lien sortant (une page de connexion est un
 * tunnel), pas de coupon d'offre, pas de nom affiché. La rivière animée avec
 * offres, c'est `SponsorFlipDeck`, et elle vit sur le Club-house.
 * ⚠️ Largeur de tuile libre et seulement plafonnée : les logos partenaires n'ont
 * pas de ratio commun, une largeur fixe en écraserait la moitié.
 */
export function AuthPartners({ sponsors, compact = false }: { sponsors: Sponsor[]; compact?: boolean }) {
  const { th } = useTheme();
  const shown = sponsors.slice(0, compact ? AUTH_PARTNERS_MAX_COMPACT : AUTH_PARTNERS_MAX);
  if (shown.length === 0) return null;
  // ⚠️ Ces tuiles ont été agrandies deux fois (34/26 → 44/30 le 2026-08-15, → 62/40 le
  // 2026-08-16) : au premier jet elles vivaient au pied du panneau, où elles passaient sous
  // le pli — et, au tout premier passage, carrément DERRIÈRE la bannière de consentement,
  // fixée en bas d'écran. Le remède est double : plus grandes, et remontées dans le bloc
  // central (cf. AuthShell).
  // ⚠️ C'est le PLAFOND DE LARGEUR qui décide de la taille perçue, pas la hauteur : un logo
  // en bandeau (4:1, le cas courant) est bridé par sa largeur et ne remplissait qu'un tiers
  // de la hauteur de sa tuile. Le monter de 112 à 148 px le rend enfin lisible.
  // ⚠️ 148 px est CALÉ (mesuré, pas estimé) pour que 3 partenaires — le cas courant — tiennent
  // sur UNE rangée dans le panneau d'un portable de 1280 px : 44 % de large, moins 72 px de
  // gouttières ⇒ ~478 px, et 3 × 148 + 2 × 8 = 460. À 156 px, la 3ᵉ tuile tombait toute seule
  // sur une deuxième rangée. 86 px joue le même rôle pour 4 tuiles dans le bandeau mobile.
  const height = compact ? 40 : 62;
  const maxWidth = compact ? 86 : 148;

  return (
    <div style={{ position: 'relative', marginTop: compact ? 12 : 22 }}>
      {!compact && (
        <div style={{
          fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 1.4,
          textTransform: 'uppercase', color: HERO_INK, marginBottom: 9,
        }}>
          Nos partenaires
        </div>
      )}
      <div role="group" aria-label="Partenaires du club"
        style={{ display: 'flex', flexWrap: 'wrap', gap: compact ? 6 : 8 }}>
        {shown.map((s) => (
          <span key={s.id} style={{
            height, maxWidth, background: '#ffffff', borderRadius: 10,
            padding: compact ? '4px 8px' : '6px 11px', boxSizing: 'border-box',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(24,21,14,0.10)', overflow: 'hidden', flexShrink: 0,
          }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={assetUrl(s.logoUrl) ?? ''} alt={s.name}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          </span>
        ))}
      </div>
    </div>
  );
}
