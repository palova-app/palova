/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "http://padel-arena-paris.localhost:3000/login"}
 */
import { render, screen } from '@testing-library/react';
import { PlatformLink } from '../../../components/ui/PlatformLink';

// Le test qui manquait : la page est servie par un HÔTE CLUB (cf. l'URL jsdom ci-dessus, qui
// reproduit /login sur un sous-domaine club). Un `href` relatif y resterait sur le club — c'est
// ainsi qu'on atterrissait sur padel-arena-paris.localhost:3000/clubs/new, une adresse qui
// n'existe pas (constaté le 2026-08-03).
describe('PlatformLink, depuis un hôte club', () => {
  it('pointe sur la racine plateforme, pas sur le sous-domaine club', () => {
    render(<PlatformLink path="/clubs/new">Créer mon club</PlatformLink>);
    const href = screen.getByRole('link', { name: 'Créer mon club' }).getAttribute('href');
    expect(href).toBe('http://localhost:3000/clubs/new');
    expect(href).not.toContain('padel-arena-paris');
  });

  it('conserve le port et le protocole de la page (dev sur :3000, pas de https codé en dur)', () => {
    render(<PlatformLink path="/clubs">Annuaire</PlatformLink>);
    expect(screen.getByRole('link', { name: 'Annuaire' })).toHaveAttribute('href', 'http://localhost:3000/clubs');
  });
});
