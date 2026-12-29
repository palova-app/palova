import { render, screen } from '@testing-library/react';
import { AuthPartners } from '../../../components/auth/AuthPartners';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/api', () => ({ assetUrl: (p: string | null) => p }));

// Seuls `id`, `name` et `logoUrl` sont lus ; le reste de Sponsor est ignoré.
const sponsors = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, name: `Partenaire ${i}`, logoUrl: `/uploads/sponsors/${i}.png`,
  })) as never;

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('AuthPartners', () => {
  it('liste vide : ne rend rien du tout', () => {
    const { container } = wrap(<AuthPartners sponsors={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('rend un logo par partenaire, nommé par son alt', () => {
    wrap(<AuthPartners sponsors={sponsors(3)} />);
    expect(screen.getAllByRole('img')).toHaveLength(3);
    expect(screen.getByAltText('Partenaire 0')).toHaveAttribute('src', '/uploads/sponsors/0.png');
    expect(screen.getByText('Nos partenaires')).toBeInTheDocument();
  });

  it('plafonne à 6 logos', () => {
    wrap(<AuthPartners sponsors={sponsors(9)} />);
    expect(screen.getAllByRole('img')).toHaveLength(6);
  });

  it('compact : plafond 4 et pas de libellé visible (le groupe reste nommé)', () => {
    wrap(<AuthPartners sponsors={sponsors(9)} compact />);
    expect(screen.getAllByRole('img')).toHaveLength(4);
    expect(screen.queryByText('Nos partenaires')).toBeNull();
    expect(screen.getByRole('group', { name: 'Partenaires du club' })).toBeInTheDocument();
  });
});
