import { render, screen, waitFor } from '@testing-library/react';
import { CourtDetailClient } from '../app/terrains/[id]/CourtDetailClient';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { api } from '../lib/api';

jest.mock('../lib/api', () => ({
  ...jest.requireActual('../lib/api'),
  api: { getResource: jest.fn() },
  assetUrl: (u: string | null) => u,
}));
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => ({ club: null, slug: null }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('CourtDetailClient', () => {
  it('affiche la fiche une fois chargée', async () => {
    (api.getResource as jest.Mock).mockResolvedValue({
      id: 'r1', name: 'Court 1', attributes: {}, price: '25', offPeakPrice: null,
      photoUrl: null, description: null, sponsor: null,
    });
    wrap(<CourtDetailClient resourceId="r1" />);
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Court 1')).toBeInTheDocument());
  });

  it('affiche un état introuvable si le fetch échoue', async () => {
    (api.getResource as jest.Mock).mockRejectedValue(new Error('RESOURCE_NOT_FOUND'));
    wrap(<CourtDetailClient resourceId="r1" />);
    await waitFor(() => expect(screen.getByText(/introuvable/)).toBeInTheDocument());
  });
});
