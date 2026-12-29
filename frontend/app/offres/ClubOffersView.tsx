'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, PublicOffers } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ClubPageView } from '@/components/content/ClubPageView';
import { OffersShowcase } from '@/components/clubhouse/OffersShowcase';
import { AuthPromptDialog } from '@/components/match/AuthPromptDialog';

/**
 * Page « Nos offres » d'un club : le texte éditorial (édité dans /admin/pages) PUIS le
 * catalogue réel — TOUTES les formules en vente du club, abonnements et carnets, groupées par
 * sport, avec le même tunnel d'achat que le Club-house (`OffersShowcase`, en grille ici : la
 * page n'a qu'un sujet, rien ne doit y rester caché derrière un chevron).
 *
 * Avant, cette page ne rendait que le markdown : le lien « Nos offres » du footer menait le
 * plus souvent à « Cette page n'est pas encore disponible » alors que le club vendait déjà.
 * Le catalogue reste vide si le club n'a pas opté pour la vitrine (`showOffersPublicly`), et
 * le texte éditorial garde toute sa place au-dessus quand il est publié.
 */
export function ClubOffersView({ slug }: { slug: string }) {
  const { th } = useTheme();
  const { club } = useClub();
  const { token } = useAuth();
  const router = useRouter();
  const [offers, setOffers] = useState<PublicOffers | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [isMember, setIsMember] = useState(false);
  const [authPrompt, setAuthPrompt] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.getClubOffers(slug)
      .then((o) => { if (!cancelled) setOffers(o); })
      .catch(() => { if (!cancelled) setOffers(null); })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [slug]);

  // Adhésion du viewer : la page est publique, un connecté peut y arriver sans être membre de
  // CE club — la modale d'achat le prévient alors qu'il rejoint le club (même contrat que le
  // Club-house, cf. ClubHouse.tsx).
  useEffect(() => {
    if (!token) { setIsMember(false); return; }
    let cancelled = false;
    api.getMyMemberships(token)
      .then((ms) => { if (!cancelled) setIsMember(ms.some((m) => m.slug === slug && m.status === 'ACTIVE')); })
      .catch(() => { if (!cancelled) setIsMember(false); });
    return () => { cancelled = true; };
  }, [token, slug]);

  const hasOffers = !!offers && (offers.plans.length > 0 || offers.packages.length > 0);

  // Le texte n'est rendu qu'une fois les offres fixées : sinon un club sans page publiée mais
  // avec des formules verrait clignoter « pas encore disponible » avant l'arrivée du catalogue.
  if (!loaded) return <p style={{ color: th.textFaint }}>Chargement…</p>;

  return (
    <>
      <ClubPageView
        pageKind="OFFRES"
        platformBody=""
        emptyFallback={hasOffers ? (
          // Le club n'a pas publié de texte : le titre de page vient de nous, dans la même
          // graisse que le « # Nos offres » du gabarit markdown.
          <h1 style={{ fontFamily: th.fontUI, fontSize: 26, fontWeight: 800, color: th.text, margin: '0 0 14px', letterSpacing: -0.4 }}>
            Nos offres
          </h1>
        ) : undefined}
      />
      {hasOffers && offers && (
        <div style={{ marginTop: 30 }}>
          <OffersShowcase
            offers={offers}
            token={token}
            isMember={isMember}
            layout="grid"
            title="Nos formules"
            onAuthPrompt={() => setAuthPrompt(true)}
            onPurchased={() => { /* offres toujours affichées : rien à rafraîchir ici */ }}
          />
        </div>
      )}
      {authPrompt && (
        <AuthPromptDialog
          title="Souscrire une offre"
          message="Créez un compte (ou connectez-vous) pour souscrire cette offre."
          detail={club?.name}
          onRegister={() => router.push('/register?next=/offres')}
          onLogin={() => router.push('/login?next=/offres')}
          onClose={() => setAuthPrompt(false)}
        />
      )}
    </>
  );
}
