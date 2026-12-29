import { render, screen } from '@testing-library/react';
import { CourtsShowcase } from '../../../components/club/CourtsShowcase';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import type { CourtGalleryItem } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ ...jest.requireActual('../../../lib/api'), assetUrl: (u: string | null) => u }));

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const courts: CourtGalleryItem[] = [
  { id: 'r1', name: 'Court 1', attributes: { coverage: 'indoor' }, price: '25', offPeakPrice: null,
    photoUrl: null, description: 'Central', sponsor: { name: 'Decathlon', logoUrl: '/uploads/sponsors/d.png', linkUrl: null },
    sport: { key: 'padel', name: 'Padel' } },
  { id: 'r2', name: 'Court 2', attributes: { coverage: 'outdoor' }, price: '20', offPeakPrice: null,
    photoUrl: '/uploads/courts/r2.jpg', description: null, sponsor: null, sport: { key: 'padel', name: 'Padel' } },
];

describe('CourtsShowcase', () => {
  it('rend une carte par terrain, avec lien vers /terrains/[id]', () => {
    wrap(<CourtsShowcase courts={courts} />);
    expect(screen.getByText('Court 1')).toBeInTheDocument();
    expect(screen.getByText('Court 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Court 1/ })).toHaveAttribute('href', '/terrains/r1');
  });

  it('affiche le partenaire quand présent', () => {
    wrap(<CourtsShowcase courts={courts} />);
    expect(screen.getByText('Decathlon')).toBeInTheDocument();
  });
});
