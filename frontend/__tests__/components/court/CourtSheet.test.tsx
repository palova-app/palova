import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { CourtSheet } from '../../../components/court/CourtSheet';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({
  ...jest.requireActual('../../../lib/api'),
  api: { getResource: jest.fn() },
  assetUrl: (u: string | null) => u,
}));

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('CourtSheet', () => {
  it('charge la fiche puis affiche CourtProfile', async () => {
    (api.getResource as jest.Mock).mockResolvedValue({
      id: 'r1', name: 'Court 1', attributes: {}, price: '25', offPeakPrice: null,
      photoUrl: null, description: 'Central', sponsor: null,
    });
    wrap(<CourtSheet resourceId="r1" onClose={jest.fn()} />);
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Court 1')).toBeInTheDocument());
    expect(screen.getByText('Central')).toBeInTheDocument();
  });

  it('affiche une erreur si le chargement échoue', async () => {
    (api.getResource as jest.Mock).mockRejectedValue(new Error('RESOURCE_NOT_FOUND'));
    wrap(<CourtSheet resourceId="r1" onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText(/Impossible de charger/)).toBeInTheDocument());
  });

  it('le clic sur le fond appelle onClose', async () => {
    (api.getResource as jest.Mock).mockResolvedValue({
      id: 'r1', name: 'Court 1', attributes: {}, price: '25', offPeakPrice: null,
      photoUrl: null, description: null, sponsor: null,
    });
    const onClose = jest.fn();
    wrap(<CourtSheet resourceId="r1" onClose={onClose} />);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalled();
  });
});
