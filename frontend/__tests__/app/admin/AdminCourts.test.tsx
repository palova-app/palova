import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminResourcesPage from '../../../app/admin/courts/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api } from '../../../lib/api';

jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1' } }) }));
jest.mock('../../../lib/admin/adminRole', () => ({ ...jest.requireActual('../../../lib/admin/adminRole'), useAdminRole: () => 'ADMIN' }));
jest.mock('../../../lib/api', () => ({
  ...jest.requireActual('../../../lib/api'),
  assetUrl: (u: string | null) => u,
  api: {
    adminGetResources: jest.fn(),
    adminGetSports: jest.fn(),
    adminGetSponsors: jest.fn(),
    adminGetClub: jest.fn(),
    adminUpdateResource: jest.fn(),
    adminUploadResourcePhoto: jest.fn(),
  },
}));

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const resources = [{
  id: 'r1', name: 'Court 1', attributes: {}, isActive: true, price: '25', offPeakPrice: null,
  openHour: 8, closeHour: 22, slotStepMin: null, photoUrl: null, description: null, sponsorId: null,
  clubSport: { id: 'cs1', slotStepMin: null, durationsMin: [90], sport: { key: 'padel', name: 'Padel', resourceNoun: 'Court', defaultSlotStepMin: 30, defaultDurationsMin: [90], surfaces: [], hasLighting: false } },
}];

beforeEach(() => {
  (api.adminGetResources as jest.Mock).mockResolvedValue(resources);
  (api.adminGetSports as jest.Mock).mockResolvedValue([{ id: 'cs1', sport: { surfaces: [], hasLighting: false } }]);
  (api.adminGetSponsors as jest.Mock).mockResolvedValue([{ id: 's1', name: 'Decathlon', logoUrl: '/x.png', linkUrl: null }]);
  // La page relit le club pour ses horaires de semaine (le DTO public de `useClub` ne les porte pas).
  (api.adminGetClub as jest.Mock).mockResolvedValue({ weeklyHours: null });
});

describe('AdminResourcesPage — bouton Fiche', () => {
  it('ouvre le studio et enregistre la description', async () => {
    (api.adminUpdateResource as jest.Mock).mockResolvedValue({ ...resources[0], description: 'Central' });
    wrap(<AdminResourcesPage />);
    const ficheBtn = await screen.findByLabelText('Fiche de Court 1');

    fireEvent.click(ficheBtn);
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Central' } });
    fireEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(api.adminUpdateResource).toHaveBeenCalledWith(
      'club-1', 'r1', expect.objectContaining({ description: 'Central' }), 'tok',
    ));
  });
});

describe('AdminResourcesPage — format Double/Simple', () => {
  it("n'offre le choix Double/Simple qu'aux sports qui se jouent camp contre camp", async () => {
    const golf = {
      ...resources[0], id: 'r2', name: 'Simulateur 1',
      clubSport: { id: 'cs2', slotStepMin: null, durationsMin: [60], sport: { key: 'golf-sim', name: 'Simulateur de golf', resourceNoun: 'simulateur', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
    };
    (api.adminGetResources as jest.Mock).mockResolvedValue([resources[0], golf]);
    wrap(<AdminResourcesPage />);
    await screen.findByLabelText('Fiche de Simulateur 1');
    const rowOf = (name: string) => screen.getByDisplayValue(name).closest('tr') as HTMLElement;
    expect(within(rowOf('Court 1')).getByRole('combobox', { name: 'Format' })).toBeInTheDocument();
    expect(within(rowOf('Simulateur 1')).queryByRole('combobox', { name: 'Format' })).toBeNull();
    expect(within(rowOf('Court 1')).getByRole('combobox', { name: 'Couverture' })).toBeInTheDocument();
    expect(within(rowOf('Simulateur 1')).queryByRole('combobox', { name: 'Couverture' })).toBeNull();
  });

  it("retire Couverture, Éclairage et Format quand le club n'a que des simulateurs", async () => {
    const golf = {
      ...resources[0], id: 'r2', name: 'Simulateur 1',
      clubSport: { id: 'cs2', slotStepMin: null, durationsMin: [60], sport: { key: 'golf-sim', name: 'Simulateur de golf', resourceNoun: 'simulateur', defaultSlotStepMin: 30, defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
    };
    (api.adminGetResources as jest.Mock).mockResolvedValue([golf]);
    wrap(<AdminResourcesPage />);
    await screen.findByLabelText('Fiche de Simulateur 1');
    for (const h of ['Couverture', 'Éclairage', 'Format']) {
      expect(screen.queryByRole('columnheader', { name: h })).toBeNull();
    }
    expect(screen.getByRole('columnheader', { name: '€ plein' })).toBeInTheDocument();
  });
});
