import { render, screen } from '@testing-library/react';
import { PricingContent } from '@/components/platform/PricingContent';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: {
    fontUI: '', fontDisplay: '', fontMono: '', text: '#000', textMute: '#555', textFaint: '#999',
    bg: '#fff', bgElev: '#fff', line: '#eee', accent: '#06c',
  } }),
}));

// /tarifs s'affiche AUSSI sur un hôte club (choix assumé) : le CTA « Créer mon club » y est une
// porte vers la plateforme, donc soumis au mur du club.
let clubCtx: { slug: string | null; club: { showPlatformLinks?: boolean } | null } = { slug: null, club: null };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));
afterEach(() => { clubCtx = { slug: null, club: null }; });

describe('sur un hôte club', () => {
  it('mur fermé : plus de CTA « Créer mon club », le contact reste', () => {
    clubCtx = { slug: 'paris', club: { showPlatformLinks: false } };
    render(<PricingContent />);
    expect(screen.queryByText('Créer mon club')).not.toBeInTheDocument();
    expect(screen.getByText('contact@palova.fr')).toBeInTheDocument();
  });

  it('mur ouvert : le CTA est là', () => {
    clubCtx = { slug: 'paris', club: { showPlatformLinks: true } };
    render(<PricingContent />);
    expect(screen.getByText('Créer mon club')).toBeInTheDocument();
  });

  it('hôte plateforme : le CTA est là', () => {
    render(<PricingContent />);
    expect(screen.getByText('Créer mon club')).toBeInTheDocument();
  });
});

describe('PricingContent (/tarifs)', () => {
  it('gratuit pour les clubs : plus aucun palier ni prix', () => {
    render(<PricingContent />);
    expect(screen.getByRole('heading', { name: '0 € par mois.' })).toBeInTheDocument();
    expect(screen.queryByText('29 €')).not.toBeInTheDocument();
    expect(screen.queryByText('149 €')).not.toBeInTheDocument();
    expect(screen.getByText(/Aucune fonctionnalité n'est verrouillée/)).toBeInTheDocument();
    expect(screen.getByText('Zéro frais caché')).toBeInTheDocument();
    expect(screen.getByText(/Abonnement Palova pour le club/)).toBeInTheDocument();
  });

  it('ne promet jamais « aucune commission » et annonce le frais de réservation en ligne', () => {
    render(<PricingContent />);
    expect(screen.queryByText(/aucune commission/i)).not.toBeInTheDocument();
    expect(screen.getByText(/il ajoute .* de frais de réservation en ligne par place/)).toBeInTheDocument();
    // Le frais est une commission due par le club, avec une facture mensuelle : ne pas dire l'inverse.
    expect(screen.queryByText(/ne facture rien/)).not.toBeInTheDocument();
    expect(screen.getByText(/Palova ne coûte rien à votre club/)).toBeInTheDocument();
  });

  it('la liste « Zéro frais caché » dit aussi ce que paient le joueur et le club en ligne', () => {
    render(<PricingContent />);
    expect(screen.getByText('0,10 € par place')).toBeInTheDocument();
    expect(screen.getByText(/Frais de carte bancaire en ligne, à la charge du club/)).toBeInTheDocument();
  });

  it('explique le fonctionnement de Stripe (fonds directs au club, frais Stripe seuls)', () => {
    render(<PricingContent />);
    expect(screen.getByText(/Stripe, en direct/)).toBeInTheDocument();
    expect(screen.getByText(/Votre club connecte SON compte Stripe/)).toBeInTheDocument();
    expect(screen.getByText(/ne transitent jamais par Palova/)).toBeInTheDocument();
    expect(screen.getByText(/Palova ne touche jamais votre argent/)).toBeInTheDocument();
  });

  it('CTA de création de club', () => {
    render(<PricingContent />);
    // ABSOLU, jamais relatif : /tarifs s'affiche aussi sur un hôte club (choix assumé), où un
    // chemin relatif viserait <slug>.palova.fr/clubs/new. Cf. PlatformLink.test.tsx.
    expect(screen.getByRole('link', { name: /créer mon club/i })).toHaveAttribute('href', 'http://localhost/clubs/new');
  });
});
