import { render, screen, fireEvent } from '@testing-library/react';
import { CourtProfile, CourtProfileData } from '../../../components/court/CourtProfile';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const base: CourtProfileData = {
  id: 'r1', name: 'Court 1',
  attributes: { coverage: 'indoor', lighting: true, surface: 'Résine' },
  price: '25', offPeakPrice: '18',
  photoUrl: null, description: null, sponsor: null,
};

describe('CourtProfile', () => {
  it('affiche le nom, le prix et les chips ; appelle onCta au clic', () => {
    const onCta = jest.fn();
    wrap(<CourtProfile resource={base} ctaLabel="Réserver ce terrain" onCta={onCta} />);
    expect(screen.getByText('Court 1')).toBeInTheDocument();
    expect(screen.getByText('25€')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Réserver ce terrain'));
    expect(onCta).toHaveBeenCalled();
  });

  it('affiche la description quand présente', () => {
    wrap(<CourtProfile resource={{ ...base, description: 'Notre terrain central.' }} ctaLabel="X" onCta={() => {}} />);
    expect(screen.getByText('Notre terrain central.')).toBeInTheDocument();
  });

  it('sans description : aucun paragraphe de description rendu', () => {
    wrap(<CourtProfile resource={base} ctaLabel="X" onCta={() => {}} />);
    expect(screen.queryByText(/./, { selector: 'p' })).toBeNull();
  });

  it('affiche le bloc partenaire (logo + nom, lien si présent)', () => {
    wrap(<CourtProfile resource={{ ...base, sponsor: { name: 'Decathlon', logoUrl: '/uploads/sponsors/d.png', linkUrl: 'https://decathlon.fr' } }} ctaLabel="X" onCta={() => {}} />);
    expect(screen.getByText('Decathlon')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Decathlon' })).toHaveAttribute('href', 'https://decathlon.fr');
  });

  it('sans partenaire : aucun bloc partenaire', () => {
    wrap(<CourtProfile resource={base} ctaLabel="X" onCta={() => {}} />);
    expect(screen.queryByText('Terrain partenaire')).toBeNull();
  });

  it('un simulateur de golf est nommé par son mot, jamais « terrain »', () => {
    const sponsor = { name: 'Decathlon', logoUrl: '/l.png', linkUrl: null };
    wrap(<CourtProfile resource={{ ...base, sponsor, clubSport: { sport: { resourceNoun: 'simulateur' } } }} ctaLabel="X" onCta={() => {}} />);
    expect(screen.getByText('Simulateur partenaire')).toBeInTheDocument();
    expect(screen.queryByText('Terrain partenaire')).toBeNull();
  });

  it('un simulateur de golf ne porte ni couverture ni « Single »', () => {
    wrap(<CourtProfile resource={{ ...base, attributes: { coverage: 'indoor', format: 'single' }, clubSport: { sport: { key: 'golf-sim', resourceNoun: 'simulateur' } } }} ctaLabel="X" onCta={() => {}} />);
    expect(screen.queryByText('Intérieur')).toBeNull();
    expect(screen.queryByText('Single')).toBeNull();
  });

  it('un terrain de padel garde sa couverture', () => {
    wrap(<CourtProfile resource={{ ...base, clubSport: { sport: { key: 'padel', resourceNoun: 'terrain' } } }} ctaLabel="X" onCta={() => {}} />);
    expect(screen.getByText('Intérieur')).toBeInTheDocument();
  });
});
