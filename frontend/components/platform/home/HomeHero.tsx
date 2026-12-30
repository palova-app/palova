'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { clubBand } from '@/lib/theme/clubBand';
import { Icon } from '@/components/ui/Icon';

// Hero « accueil » du joueur connecté — même couleur que la barre du club (`clubBand`,
// depuis le 2026-12-30 : pâle le jour, bleu profond la nuit) : salutation +
// en-tête du tableau de bord. Il ne rejoue PLUS la prochaine réservation (elle vit dans
// « À venir ») et ne porte pas la promesse de recherche : la pilule de recherche
// (LocationSearchPill, cf. DiscoverSections) est rendue JUSTE après ce hero et flotte sur son
// bord bas via sa marge négative propre — d'où le padding bas généreux.
// Géométrie alignée sur le hero du visiteur (`VisitorHero`) : même rayon 26, même respiration
// haut/bas, pour que le connecté ne se retrouve pas avec un bandeau écrasé.
// Le sous-titre annonce la portée RÉELLE de la page depuis la fusion accueil du 2026-07-24 :
// « tous les clubs Palova », pas seulement les siens (la recherche qui suit est nationale).
// Vouvoiement, comme partout ailleurs dans l'app — c'était le dernier tutoiement du site.
// (Toujours utilisé aussi par l'archive `components/legacy/MonPalova`, avec DiscoverPill.)
export function HomeHero({ firstName }: { firstName: string | null }) {
  const { th } = useTheme();
  const { band, bandTop, ink, inkMuted } = clubBand(th);
  const glow = th.mode === 'floodlit' ? 0.10 : 0.5;
  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 26, background: `linear-gradient(180deg, ${bandTop}, ${band})`, padding: '34px 26px 58px', color: ink }}>
      {/* Profondeur douce + filigrane balle : remplissent le côté droit sans surcharger. */}
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: `radial-gradient(120% 90% at 88% 8%, rgba(255,255,255,${glow}), transparent 55%)`, pointerEvents: 'none' }} />
      <div aria-hidden style={{ position: 'absolute', right: -18, bottom: -34, opacity: 0.07, pointerEvents: 'none' }}>
        <Icon name="ball" size={178} color={ink} />
      </div>

      <div style={{ position: 'relative' }}>
        <div style={{ fontFamily: th.fontBrand, fontSize: 14, letterSpacing: 2.8, textTransform: 'uppercase', color: inkMuted }}>
          {firstName ? `Bonjour ${firstName}` : 'Bonjour'}
        </div>
        <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 'clamp(25px, 6.4vw, 34px)', letterSpacing: -0.8, marginTop: 10, lineHeight: 1.08 }}>
          Prêt à jouer&nbsp;?
        </div>
        <div style={{ fontFamily: th.fontUI, fontSize: 14.5, color: inkMuted, marginTop: 7 }}>
          Votre agenda, vos parties — et tous les clubs Palova, d'un coup d'œil.
        </div>
      </div>
    </div>
  );
}
