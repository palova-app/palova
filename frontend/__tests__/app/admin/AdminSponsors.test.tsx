import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SponsorsPanel as AdminSponsorsPage } from '@/components/admin/club/SponsorsPanel';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1', name: 'Padel Arena' } }) }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    adminGetSponsors: jest.fn(),
    adminDeleteSponsor: jest.fn(),
    adminCreateSponsor: jest.fn(),
    adminUpdateSponsor: jest.fn(),
    uploadSponsorLogo: jest.fn(),
  },
}));
import { api } from '@/lib/api';
const mocked = api as jest.Mocked<typeof api>;

const sponsor = (over: Partial<Record<string, unknown>>) => ({
  id: 'sp-1', name: 'Babolat', logoUrl: '/uploads/x.png', linkUrl: null,
  sortOrder: 0, isActive: true, offerText: null, offerCode: null, offerUntil: null, pinned: false,
  ...over,
});

const wrap = () => render(<ThemeProvider><AdminSponsorsPage /></ThemeProvider>);

describe('/admin/sponsors', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocked.adminDeleteSponsor.mockResolvedValue({ ok: true } as never);
    mocked.adminGetSponsors.mockResolvedValue([
      sponsor({ id: 'sp-1', name: 'Babolat' }),
      sponsor({ id: 'sp-2', name: 'Decathlon', sortOrder: 1 }),
    ] as never);
  });

  it('affiche la liste des partenaires', async () => {
    wrap();
    expect(await screen.findByText('Babolat')).toBeInTheDocument();
    expect(screen.getByText('Decathlon')).toBeInTheDocument();
  });

  it('demande confirmation avant de supprimer un partenaire', async () => {
    wrap();
    await screen.findByText('Babolat');
    // clic sur « Supprimer » de la 1re ligne : rien ne part encore
    fireEvent.click(screen.getAllByRole('button', { name: 'Supprimer' })[0]);
    expect(mocked.adminDeleteSponsor).not.toHaveBeenCalled();
    // le dialog de confirmation apparaît avec son propre bouton « Supprimer » (le dernier)
    const buttons = screen.getAllByRole('button', { name: 'Supprimer' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(mocked.adminDeleteSponsor).toHaveBeenCalledWith('c1', 'sp-1', 't'));
    await waitFor(() => expect(mocked.adminGetSponsors).toHaveBeenCalledTimes(2));
  });

  it('annuler la confirmation ne supprime rien', async () => {
    wrap();
    await screen.findByText('Babolat');
    fireEvent.click(screen.getAllByRole('button', { name: 'Supprimer' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Retour' }));
    expect(mocked.adminDeleteSponsor).not.toHaveBeenCalled();
  });

  it('aucun formulaire tant qu’on n’a rien demandé', async () => {
    wrap();
    await screen.findByText('Babolat');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('« Nouveau partenaire » ouvre le formulaire en dialogue', async () => {
    wrap();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau partenaire/ }));
    expect(await screen.findByRole('dialog', { name: 'Nouveau partenaire' })).toBeInTheDocument();
  });

  it('« Modifier » ouvre le dialogue pré-rempli', async () => {
    wrap();
    const editButtons = await screen.findAllByRole('button', { name: 'Modifier' });
    fireEvent.click(editButtons[0]);
    const dlg = await screen.findByRole('dialog', { name: 'Modifier le partenaire' });
    expect(within(dlg).getByDisplayValue('Babolat')).toBeInTheDocument();
  });
});
