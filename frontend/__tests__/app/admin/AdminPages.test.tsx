import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import AdminPagesPage from '../../../app/admin/pages/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext } from '../../../lib/admin/adminRole';

jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1' } }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetClub: jest.fn(), adminGetPages: jest.fn(), adminGetFaq: jest.fn(),
    adminGetSocleFaq: jest.fn(), adminSetSocleOverride: jest.fn(), adminClearSocleOverride: jest.fn(),
  },
  assetUrl: (u: string | null) => u,
}));
import { api } from '../../../lib/api';

const mount = (role: 'ADMIN' | 'STAFF' = 'ADMIN') =>
  render(<AdminRoleContext.Provider value={role}><ThemeProvider><AdminPagesPage /></ThemeProvider></AdminRoleContext.Provider>);

const SOCLE_FIXTURE = [
  { id: 'fenetre', category: 'Réserver un terrain', question: 'Combien de temps à l’avance puis-je réserver ?', answer: '7 jours.', state: 'PALOVA' },
  { id: 'acces-parking', category: 'Venir au club', question: 'Comment venir et où se garer ?', answer: '', state: 'A_REMPLIR' },
  { id: 'annuler', category: 'Annuler ou modifier', question: 'Comment annuler ?', answer: 'Chez nous, 48 h.', state: 'CLUB' },
];

beforeEach(() => {
  jest.clearAllMocks();
  (api.adminGetClub as jest.Mock).mockResolvedValue({ id: 'c1', name: 'Club' });
  (api.adminGetPages as jest.Mock).mockResolvedValue([]);
  (api.adminGetFaq as jest.Mock).mockResolvedValue([]);
  (api.adminGetSocleFaq as jest.Mock).mockResolvedValue(SOCLE_FIXTURE);
  (api.adminSetSocleOverride as jest.Mock).mockResolvedValue({ id: 'o1' });
  (api.adminClearSocleOverride as jest.Mock).mockResolvedValue({ ok: true });
});

const openFaqTab = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'FAQ' }));
  await waitFor(() => expect(api.adminGetSocleFaq).toHaveBeenCalled());
};

it('viewer STAFF : page réservée aux administrateurs, aucun fetch', async () => {
  mount('STAFF');
  expect(screen.getByText(/réservée aux administrateurs/i)).toBeInTheDocument();
  expect(api.adminGetClub).not.toHaveBeenCalled();
});

it('viewer ADMIN : charge le contenu', async () => {
  mount('ADMIN');
  await waitFor(() => expect(api.adminGetPages).toHaveBeenCalled());
});

it('affiche le champ médiateur de la consommation (onglet Coordonnées légales, par défaut)', async () => {
  (api.adminGetClub as jest.Mock).mockResolvedValue({ id: 'c1', name: 'Club', mediatorName: 'CM2C', mediatorUrl: 'https://cm2c.net' });
  mount('ADMIN');
  await waitFor(() => expect(api.adminGetClub).toHaveBeenCalled());
  expect(await screen.findByText('Médiateur de la consommation')).toBeInTheDocument();
  expect(screen.getByDisplayValue('CM2C')).toBeInTheDocument();
  expect(screen.getByDisplayValue('https://cm2c.net')).toBeInTheDocument();
});

describe('réponses fournies par Palova (surcharge du socle)', () => {
  it('liste les réponses de Palova avec leur état', async () => {
    mount('ADMIN');
    await openFaqTab();
    expect(await screen.findByText(/réponses fournies par Palova/i)).toBeInTheDocument();
    expect(screen.getByText('Réponse de Palova')).toBeInTheDocument();
  });

  it('masquer appelle la route de surcharge', async () => {
    mount('ADMIN');
    await openFaqTab();
    fireEvent.click(await screen.findByRole('button', { name: /Masquer — Combien de temps à l’avance/ }));
    await waitFor(() => expect(api.adminSetSocleOverride).toHaveBeenCalledWith('c1', 'fenetre', { published: false }, 'tok'));
  });

  it('les questions à remplir sont annoncées comme telles', async () => {
    mount('ADMIN');
    await openFaqTab();
    expect(await screen.findByText(/à compléter/i)).toBeInTheDocument();
  });

  it('la réponse s’affiche sur la carte : on lit sa page Aide depuis l’écran qui l’édite', async () => {
    mount('ADMIN');
    await openFaqTab();
    expect(await screen.findByText('7 jours.')).toBeInTheDocument();
    expect(screen.getByText('Chez nous, 48 h.')).toBeInTheDocument();
  });

  it('« Réécrire » part du texte affiché — jamais d’une page blanche', async () => {
    mount('ADMIN');
    await openFaqTab();
    fireEvent.click(await screen.findByRole('button', { name: /Réécrire — Combien de temps à l’avance/ }));
    expect(screen.getByLabelText(/Votre réponse — Combien de temps à l’avance/)).toHaveValue('7 jours.');
    // …et une seule fois (le champ) : le rendu au-dessus le donnerait à lire deux fois.
    expect(screen.getAllByText('7 jours.')).toHaveLength(1);
  });

  it('l’éditeur prévient que la réponse enregistrée ne suivra plus les réglages', async () => {
    mount('ADMIN');
    await openFaqTab();
    fireEvent.click(await screen.findByRole('button', { name: /Réécrire — Combien de temps à l’avance/ }));
    expect(screen.getByText(/ne suivra plus vos réglages/i)).toBeInTheDocument();
  });

  it('une question à compléter dit « Répondre », ouvre un champ vide, sans parler de réglages', async () => {
    mount('ADMIN');
    await openFaqTab();
    expect(screen.queryByRole('button', { name: /Réécrire — Comment venir/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Répondre — Comment venir/ }));
    expect(screen.getByLabelText(/Votre réponse — Comment venir/)).toHaveValue('');
    expect(screen.queryByText(/ne suivra plus vos réglages/i)).not.toBeInTheDocument();
  });

  it('« Rendre la main à Palova » reste offert pendant l’édition d’une réponse du club', async () => {
    mount('ADMIN');
    await openFaqTab();
    fireEvent.click(await screen.findByRole('button', { name: /Réécrire — Comment annuler/ }));
    fireEvent.click(screen.getByRole('button', { name: /Rendre la main à Palova — Comment annuler/ }));
    await waitFor(() => expect(api.adminClearSocleOverride).toHaveBeenCalledWith('c1', 'annuler', 'tok'));
  });

  it('réécrire enregistre la réponse du club et rend la main possible', async () => {
    mount('ADMIN');
    await openFaqTab();
    fireEvent.click(await screen.findByRole('button', { name: /Réécrire — Combien de temps à l’avance/ }));
    fireEvent.change(screen.getByLabelText(/Votre réponse — Combien de temps à l’avance/), { target: { value: 'Chez nous, 10 jours.' } });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer — Combien de temps à l’avance/ }));
    await waitFor(() => expect(api.adminSetSocleOverride).toHaveBeenCalledWith('c1', 'fenetre', { answerMarkdown: 'Chez nous, 10 jours.', published: true }, 'tok'));
  });
});
