import type { Metadata, Viewport } from 'next';
import { headers, cookies } from 'next/headers';
import { permanentRedirect } from 'next/navigation';
import { Geist, Geist_Mono, Righteous, Fraunces, Bebas_Neue, Outfit } from 'next/font/google';
import './globals.css';
import { ClubProvider } from '@/lib/club/ClubProvider';
import { siteGateApplies } from '@/lib/access/siteGate';
import { ComingSoon } from '@/components/club/ComingSoon';
import { UnpublishedBanner } from '@/components/club/UnpublishedBanner';
import { closedTexts } from '@/lib/access/closedSite';
import { DemoBanner } from '@/components/club/DemoBanner';
import { Footer } from '@/components/layout/Footer';
import { DmWidgetHost } from '@/components/chat/DmWidgetHost';
import { LegalUpdateBanner } from '@/components/legal/LegalUpdateBanner';
import { ImpersonationBanner } from '@/components/layout/ImpersonationBanner';
import { AnalyticsConsent } from '@/components/legal/AnalyticsConsent';
import InvitePulse from '@/components/layout/InvitePulse';
import { INVITE_COOKIE, verifyInviteCookie } from '@/lib/access/inviteCookie';
import { api, API_BASE_URL } from '@/lib/api';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { TOKEN_COOKIE, SESSION_COOKIE } from '@/lib/access/roots';

// Geist sur tout le site : Geist Sans (titres + UI) et Geist Mono (données).
const geistSans = Geist({
  subsets: ['latin'],
  variable: '--font-ui',
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

// Righteous (graisse unique 400) : police « brand » réservée au libellé Club-house.
const righteous = Righteous({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-brand',
  display: 'swap',
});

// Polices de TITRAGE proposées aux clubs (catalogue fermé, cf. TITLE_FONTS dans lib/theme/theme.ts).
// Déclarées ici parce que next/font est résolu à la compilation ; le navigateur ne télécharge
// que les familles réellement rendues, donc les clubs qui gardent « Sport » ne paient rien.
const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces', display: 'swap' });
const bebas = Bebas_Neue({ subsets: ['latin'], weight: '400', variable: '--font-bebas', display: 'swap' });
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap' });

const API_URL = API_BASE_URL;

// viewport-fit=cover : active env(safe-area-inset-*) sous l'encoche/la barre gestuelle en PWA
// installée (utilisé par la nav club figée en haut pour ne pas passer sous l'encoche iOS).
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

// L'apple-touch-icon est par club sur un hôte club (iOS ne lit pas le manifest pour
// l'icône d'accueil et ne supporte pas le SVG) ; le backend gère le repli Palova.
// Le <link rel="manifest"> est injecté automatiquement par Next (app/manifest.ts).
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const slug = h.get('x-club-slug');
  // Multi-domaines : canonical SEO des pages club vers la racine canonique (palova.fr),
  // même chemin. Auto-référencé sur .fr, pointe vers .fr depuis .app (évite le contenu
  // dupliqué). Renseigné pour les hôtes club (slug + chemin connus via en-têtes du proxy).
  const path = (h.get('x-club-path') || '/').split('?')[0];
  return {
    title: 'Palova',
    description: 'Réservez votre terrain de padel en quelques secondes',
    ...(slug ? { alternates: { canonical: `https://${slug}.${CANONICAL_ROOT}${path}` } } : {}),
    icons: {
      // Favicon d'onglet par club (icône transparente générée, repli Palova côté backend) ;
      // identité Palova sur l'hôte plateforme.
      icon: slug ? `${API_URL}/api/clubs/${slug}/icon/192.png` : '/favicon.svg',
      apple: slug ? `${API_URL}/api/clubs/${slug}/icon/apple-180.png` : '/apple-touch-icon.png',
    },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const slug = h.get('x-club-slug');

  // Hôte club : UNE seule requête sert DEUX décisions — l'ancien alias (redirection permanente
  // 308 vers le sous-domaine actuel, chemin + query conservés) et le verrou de publication.
  // C'est pour ça que le verrou vit ici : il ne coûte aucun aller-retour de plus, et la
  // décision reste côté serveur (donc pas de clignotement, et le HTML servi à un robot
  // d'indexation est bien la page d'attente). En cas d'échec de l'API (club inconnu, backend
  // indisponible), on laisse la page se rendre comme aujourd'hui.
  let movedTo: string | null = null;
  let gate: Awaited<ReturnType<typeof api.resolveClubSlug>> | null = null;
  if (slug) {
    const jar = await cookies();
    // Le rendu serveur voit le cookie HttpOnly ; repli sur l'ancien `token` pendant la
    // transition (la bascule de proxy.ts n'agit que sur la RÉPONSE, pas sur cette requête).
    const token = jar.get(SESSION_COOKIE)?.value ?? jar.get(TOKEN_COOKIE)?.value;
    try {
      gate = await api.resolveClubSlug(slug, token);
      if (gate.moved && gate.slug !== slug) movedTo = gate.slug;
    } catch { /* comportement actuel inchangé */ }
  }
  if (movedTo) {
    const host = h.get('host') || '';
    const proto = h.get('x-forwarded-proto') || 'http';
    const path = h.get('x-club-path') || '/';
    permanentRedirect(`${proto}://${host.replace(/^[^.]+/, movedTo)}${path}`);
  }

  const fontVars = `${geistSans.variable} ${geistMono.variable} ${righteous.variable} ${fraunces.variable} ${bebas.variable} ${outfit.variable}`;

  // Prospect de la campagne d'ouverture : le cookie d'invitation est `httpOnly`, donc c'est
  // ici — côté serveur — qu'on peut savoir qui regarde. Un visiteur ordinaire n'a pas ce
  // cookie et ne monte donc aucun battement : zéro requête de plus pour tout le monde.
  // ⚠️ Secret absent ⇒ rien, exactement comme le reste du dispositif d'invitation.
  const inviteSecret = process.env.INVITE_COOKIE_SECRET;
  let prospectId: string | null = null;
  if (inviteSecret) {
    const raw = (await cookies()).get(INVITE_COOKIE)?.value;
    if (raw) prospectId = (await verifyInviteCookie(raw, inviteSecret))?.prospectId ?? null;
  }

  // Site non publié + lecteur étranger au club + chemin de vitrine → la porte.
  // ⚠️ Cette porte ne ferme que les PAGES. Les données sont fermées par l'API : verrou
  // `openSiteOnly` (backend `middleware/closedSite.ts`) sur les lectures du club, et sortie de
  // l'annuaire, du calendrier national et des cartes de partage.
  const gatePath = (h.get('x-club-path') || '/').split('?')[0];
  // Non nul ⇺ le site est fermé ET le lecteur est de l'équipe : `insider` n'est calculé que
  // sur un club non publié, et il vaut désormais « fait partie de `ClubMember` ». Aucun appel
  // de plus — la valeur est déjà dans la réponse qu'attend la résolution d'alias.
  const staffBadge = gate?.insider === true && gate.brand ? closedTexts(gate.brand).badge : null;
  if (gate && !gate.published && !gate.insider && gate.brand && siteGateApplies(gatePath)) {
    return (
      <html lang="fr" className={fontVars} suppressHydrationWarning>
        <body suppressHydrationWarning>
          <ComingSoon brand={gate.brand} />
        </body>
      </html>
    );
  }

  return (
    <html lang="fr" className={fontVars} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ClubProvider slug={slug}>
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            <div style={{ flex: '1 0 auto' }}>
              {prospectId && <InvitePulse prospectId={prospectId} />}
              <DemoBanner demo={gate?.demo ?? null} />
              <UnpublishedBanner badge={staffBadge} />
              <LegalUpdateBanner />
              <ImpersonationBanner />
              {children}
            </div>
            <DmWidgetHost />
            <AnalyticsConsent />
            <Footer />
          </div>
        </ClubProvider>
      </body>
    </html>
  );
}
