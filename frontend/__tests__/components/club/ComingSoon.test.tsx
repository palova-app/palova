import { render, screen } from '@testing-library/react';
import { ComingSoon } from '@/components/club/ComingSoon';
import type { ClubBrand } from '@/lib/api';

const BRAND: ClubBrand = {
  name: 'Padel Neuf', tagline: 'On ouvre bientôt', logoUrl: null,
  accentColor: '#d6ff3f', backgroundTint: 'sable', titleFont: 'sport',
};

describe('ComingSoon', () => {
  it('annonce l’ouverture prochaine et nomme le club', () => {
    render(<ComingSoon brand={BRAND} />);
    expect(screen.getByRole('heading', { name: 'Padel Neuf' })).toBeInTheDocument();
    expect(screen.getByText(/Ouverture prochaine/i)).toBeInTheDocument();
    expect(screen.getByText('On ouvre bientôt')).toBeInTheDocument();
  });

  // ⚠️ « Vous êtes membre du club ? Se connecter » devient un MENSONGE dès qu'on ferme aux
  // membres : ça invite quelqu'un à se connecter pour revenir sur la même page.
  it('offre une porte à l’équipe du club, pas aux membres', () => {
    render(<ComingSoon brand={BRAND} />);
    const lien = screen.getByRole('link', { name: /Accès équipe du club/i });
    expect(lien).toHaveAttribute('href', '/login');
    expect(screen.queryByText(/membre du club/i)).not.toBeInTheDocument();
  });

  it('annonce le motif choisi par le club', () => {
    render(<ComingSoon brand={{
      ...BRAND, closedReason: 'MAINTENANCE',
      closedBadge: 'Site en travaux', closedMessage: 'Réouverture le 3 septembre.',
    }} />);
    expect(screen.getByText('Site en travaux')).toBeInTheDocument();
    expect(screen.getByText('Réouverture le 3 septembre.')).toBeInTheDocument();
    expect(screen.queryByText(/Ouverture prochaine/i)).not.toBeInTheDocument();
  });

  it('motif sans texte retouché : les textes du modèle', () => {
    render(<ComingSoon brand={{ ...BRAND, closedReason: 'SEASONAL' }} />);
    expect(screen.getByText('Fermeture saisonnière')).toBeInTheDocument();
    expect(screen.getByText(/fermé pour la saison/i)).toBeInTheDocument();
  });

  it('sans baseline, rien ne dépasse', () => {
    render(<ComingSoon brand={{ ...BRAND, tagline: null }} />);
    expect(screen.getByRole('heading', { name: 'Padel Neuf' })).toBeInTheDocument();
    expect(screen.queryByText('On ouvre bientôt')).not.toBeInTheDocument();
  });

  it('affiche le logo du club quand il y en a un', () => {
    render(<ComingSoon brand={{ ...BRAND, logoUrl: '/uploads/logo.png' }} />);
    // Décoratif : le nom du club est juste en dessous, en toutes lettres.
    expect(document.querySelector('img[alt=""]')).toHaveAttribute('src', '/uploads/logo.png');
  });

  // ⚠️ Une PORTE, pas une vitrine réduite : tout ce qu'on ajouterait ici serait précisément
  // le contenu que le club a décidé de ne pas montrer.
  it('ne divulgue rien du club : ni terrains, ni tarifs, ni events', () => {
    const { container } = render(<ComingSoon brand={BRAND} />);
    expect(container.textContent).not.toMatch(/terrain|tarif|€|event|tournoi|réserv/i);
  });

  // Un catalogue inconnu (payload d'une version ultérieure, valeur bidon) ne doit pas rendre
  // une page blanche sur fond blanc : les deux registres retombent sur leur défaut.
  it('teinte ou police inconnue → repli, jamais de rendu cassé', () => {
    render(<ComingSoon brand={{ ...BRAND, backgroundTint: 'zzz', titleFont: 'zzz' }} />);
    expect(screen.getByRole('heading', { name: 'Padel Neuf' })).toBeInTheDocument();
  });
});
