'use client';

import { ReactNode, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useClub } from '@/lib/club/ClubProvider';
import { assetUrl } from '@/lib/api';
import { wideLogo } from '@/lib/club/clubLogos';
import { Logotype, ThemeToggle, BackButton } from '@/components/ui/atoms';

/** Chrome commun des pages de contenu public (légales, FAQ, offres). Le footer est global.
 *
 *  `maxWidth` : 800 par défaut, la colonne de LECTURE — c'est la bonne largeur pour de la
 *  prose (CGV, mentions, FAQ), et elle ne doit pas bouger pour elles. Une page qui pose une
 *  GRILLE et non un texte (`/niveaux`) passe à 1080, la largeur des écrans applicatifs
 *  (`Screen`) : au-delà de deux colonnes, 800 px serrait les cartes pour rien.
 *  ⚠️ L'en-tête et le corps partagent la valeur — les désaccorder décale le logo du contenu. */
export function ContentShell({ children, maxWidth = 800 }: { children: ReactNode; maxWidth?: number }) {
  const { th } = useTheme();
  const { club } = useClub();
  const [logoFailed, setLogoFailed] = useState(false);
  // ⚠️ Ces pages sont celles DU CLUB (ses offres, ses mentions, sa FAQ) et le pied les signe
  // déjà à son nom : l'en-tête portait pourtant la marque Palova, si bien que « Nos offres »
  // d'un club s'ouvrait sous le logo de son prestataire. Même cascade que ClubNav : logo large
  // du club, repli sur le logotype Palova quand il n'en a pas (ou que l'image casse).
  const clubLogo = club ? wideLogo(club, th.mode) : null;
  const showClubLogo = !!clubLogo && !logoFailed;
  return (
    <div style={{ background: th.bg, color: th.text, fontFamily: th.fontUI }}>
      {/* En-tête sur UNE ligne : le retour « Accueil » vit à côté du logo (même en-tête que
          /decouvrir — avant, il occupait sa propre rangée et décalait tout le contenu). */}
      <header style={{ maxWidth, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '18px 18px 4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          {showClubLogo ? (
            <img src={assetUrl(clubLogo) ?? undefined} alt={`Logo ${club!.name}`}
              onError={() => setLogoFailed(true)}
              style={{ height: 22, width: 'auto', objectFit: 'contain', display: 'block', flexShrink: 0 }} />
          ) : club ? (
            <span style={{ fontFamily: th.fontTitle, fontWeight: 600, fontSize: 17, color: th.text, letterSpacing: -0.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {club.name}
            </span>
          ) : (
            <Logotype size={22} />
          )}
          <BackButton href="/" label="Accueil" />
        </div>
        <ThemeToggle />
      </header>
      <main style={{ maxWidth, margin: '0 auto', padding: '16px 18px 56px' }}>
        {children}
      </main>
    </div>
  );
}

/** Date « Dernière mise à jour » discrète sous le titre d'une page. */
export function UpdatedAt({ iso }: { iso: string | null }) {
  const { th } = useTheme();
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return (
    <p style={{ color: th.textFaint, fontSize: 13, margin: '0 0 18px' }}>
      Dernière mise à jour le {d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
    </p>
  );
}
