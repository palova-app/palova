'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useClub } from '@/lib/club/ClubProvider';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { gaId } from '@/lib/gtag';
import { CONSENT_EVENT } from '@/lib/consent';
import { isChromelessRoute } from '@/lib/tournament/markTable';
import { isDemoClub } from '@/lib/access/demoClub';
import { showsPlatformDoors } from '@/lib/access/platformDoors';
import { TWO_WAYS_PATH } from '@/lib/club/twoWays';
import { OPERATOR_NAME, SELF_HOSTED, SOURCE_CODE_URL } from '@/lib/platform/operator';

// Pages où le footer n'a pas sa place (espaces de travail plein écran, écrans d'auth).
const HIDDEN_PREFIXES = ['/admin', '/superadmin', '/login', '/register'];

export function Footer() {
  const { th } = useTheme();
  const { slug, club } = useClub();
  const pathname = usePathname() || '/';

  if (HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/')) || isChromelessRoute(pathname)) return null;

  // Sur une démonstration, le pied ne renvoie jamais vers la plateforme : ni « CGU Palova »,
  // ni « Propulsé par Palova ». Le prospect doit lire le site DE SON CLUB, et ces deux liens
  // le déposeraient sur le mur d'invitation de `palova.fr`. Cf. `lib/access/demoClub.ts`.
  // ⚠️ Les pages légales DU CLUB (CGV, mentions, confidentialité) restent, elles : ce sont
  // les siennes, et elles sont servies même quand le site n'est pas publié.
  const demo = isDemoClub(slug);

  // ⚠️ Le mur du club retire la SIGNATURE, pas le lien « CGU Palova » juste au-dessus — ce sont
  // les conditions acceptées par le joueur à son inscription, et sur un hôte mono-club c'est le
  // seul endroit où il peut les relire. `demo`, lui, retire bien les deux : une démonstration
  // n'a pas de vrais joueurs ayant accepté quoi que ce soit.
  const doors = showsPlatformDoors(club);

  // ⚠️ « Code source » reste même mur fermé ou en démonstration : c'est une obligation de la
  // licence (AGPL-3.0), pas une porte vers la plateforme. Cf. `lib/platform/operator.ts`.
  const source = SOURCE_CODE_URL ? [{ href: SOURCE_CODE_URL, label: 'Code source' }] : [];

  // Liens selon le contexte : un club met en avant ses offres, la plateforme ses tarifs.
  const links = slug
    ? [
        { href: '/aide', label: 'Aide' },
        // ⚠️ `=== false` : absent (vieux payload, club pas encore chargé) = on garde le lien.
        ...(club?.hasOffersPage === false ? [] : [{ href: '/offres', label: 'Nos offres' }]),
        { href: '/cgv', label: 'CGV' },
        ...(demo ? [] : [{ href: `https://${CANONICAL_ROOT}/cgu`, label: SELF_HOSTED ? 'CGU de la plateforme' : 'CGU Palova' }]),
        { href: '/mentions-legales', label: 'Mentions légales' },
        { href: '/confidentialite', label: 'Confidentialité' },
        ...source,
      ]
    : [
        ...(SELF_HOSTED ? [] : [
          { href: '/pour-les-clubs', label: 'Pour les clubs' },
          { href: '/tarifs', label: 'Tarifs' },
          { href: TWO_WAYS_PATH, label: 'Code ouvert' },
          { href: '/faq', label: 'FAQ' },
        ]),
        { href: '/cgu', label: 'CGU' },
        { href: '/cgv', label: 'CGV' },
        { href: '/mentions-legales', label: 'Mentions légales' },
        { href: '/confidentialite', label: 'Confidentialité' },
        ...source,
      ];

  return (
    <footer style={{ borderTop: `1px solid ${th.line}`, background: th.bg, color: th.textMute, fontFamily: th.fontUI }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '22px 18px 28px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
        <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px' }}>
          {links.map((l) => l.href.startsWith('http') ? (
            <a key={l.href} href={l.href} style={{ color: th.textMute, textDecoration: 'none', fontSize: 13.5, fontWeight: 500 }}>
              {l.label}
            </a>
          ) : (
            <Link key={l.href} href={l.href} style={{ color: th.textMute, textDecoration: 'none', fontSize: 13.5, fontWeight: 500 }}>
              {l.label}
            </Link>
          ))}
          {gaId() && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(CONSENT_EVENT))}
              style={{ color: th.textMute, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: 500, fontFamily: 'inherit' }}
            >
              Gérer les cookies
            </button>
          )}
        </nav>
        <div style={{ fontSize: 12.5, color: th.textFaint }}>
          {slug ? (
            demo || !doors ? (
              <>{club?.name || ''}</>
            ) : (
              <>
                {club?.name ? `${club.name} · ` : ''}
                <a href={`https://${CANONICAL_ROOT}`} target="_blank" rel="noreferrer" style={{ color: th.textFaint, textDecoration: 'none' }}>
                  Propulsé par Palova
                </a>
              </>
            )
          ) : (
            <>© {new Date().getFullYear()} {OPERATOR_NAME}</>
          )}
        </div>
      </div>
    </footer>
  );
}
