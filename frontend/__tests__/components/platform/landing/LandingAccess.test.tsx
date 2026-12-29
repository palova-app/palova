import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LandingAccess } from '@/components/platform/landing/LandingAccess';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }), mode: 'daylight' }) }));
jest.mock('@/lib/api', () => ({ api: { sendContactMessage: jest.fn() } }));
jest.mock('@/lib/access/inviteNavigate', () => ({ goToUrl: jest.fn() }));
const { api } = jest.requireMock('@/lib/api') as { api: { sendContactMessage: jest.Mock } };
const { goToUrl } = jest.requireMock('@/lib/access/inviteNavigate') as { goToUrl: jest.Mock };

const fetchMock = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  api.sendContactMessage.mockResolvedValue({ ok: true });
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: 'https://demo.palova.fr/' }) });
  global.fetch = fetchMock as never;
  window.history.replaceState(null, '', '/pour-les-clubs?via=linkedin');
});

describe('Ouvrir mon club', () => {
  it('envoie la demande avec ville et téléphone dans le message', async () => {
    render(<LandingAccess />);
    fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'Claire Martin' } });
    fireEvent.change(screen.getAllByLabelText('Email')[0], { target: { value: 'claire@tc-exemple.fr' } });
    fireEvent.change(screen.getByLabelText('Club'), { target: { value: 'TC Exemple' } });
    fireEvent.change(screen.getByLabelText('Ville'), { target: { value: 'Albi' } });
    fireEvent.change(screen.getByLabelText(/votre matériel/), { target: { value: 'Serrure à code' } });
    fireEvent.submit(screen.getByRole('form', { name: /ouvrir mon club/i }));

    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalled());
    const sent = api.sendContactMessage.mock.calls[0][0];
    expect(sent).toMatchObject({ name: 'Claire Martin', email: 'claire@tc-exemple.fr', club: 'TC Exemple', website: '' });
    expect(sent.message).toMatch(/ouverture de club/i);
    expect(sent.message).toMatch(/Ville : Albi/);
    expect(sent.message).toMatch(/Matériel d’accès et d’éclairage : Serrure à code/);
    expect(await screen.findByText(/Nous vous répondons/)).toBeInTheDocument();
  });

  it('échec : le message d’erreur donne l’adresse de secours', async () => {
    api.sendContactMessage.mockRejectedValueOnce(new Error('x'));
    render(<LandingAccess />);
    fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'C' } });
    fireEvent.change(screen.getAllByLabelText('Email')[0], { target: { value: 'c@c.fr' } });
    fireEvent.submit(screen.getByRole('form', { name: /ouvrir mon club/i }));
    expect(await screen.findByText(/contact@palova\.fr/)).toBeInTheDocument();
  });

  it('annonce la gratuité sans limite de durée, plus aucune offre pilote', () => {
    render(<LandingAccess />);
    expect(screen.getByText(/0 € par mois/)).toBeInTheDocument();
    expect(screen.queryByText(/places? disponibles?/)).toBeNull();
  });
});

describe('Voir la démo', () => {
  it('envoie email, club et réseau d’origine, puis part vers la démo', async () => {
    render(<LandingAccess />);
    fireEvent.change(screen.getAllByLabelText('Email')[1], { target: { value: 'g@club.fr' } });
    fireEvent.submit(screen.getByRole('form', { name: /démo/i }));

    await waitFor(() => expect(goToUrl).toHaveBeenCalledWith('https://demo.palova.fr/'));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/vitrine/demo');
    expect(JSON.parse(init.body)).toMatchObject({ email: 'g@club.fr', via: 'linkedin', website: '' });
  });

  it('adresse refusée : le dit, ne part pas', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'INVALID_EMAIL' }) });
    render(<LandingAccess />);
    fireEvent.change(screen.getAllByLabelText('Email')[1], { target: { value: 'g@club' } });
    fireEvent.submit(screen.getByRole('form', { name: /démo/i }));
    expect(await screen.findByText(/adresse ne semble pas valide/i)).toBeInTheDocument();
    expect(goToUrl).not.toHaveBeenCalled();
  });

  it('dit à quoi sert l’adresse', () => {
    render(<LandingAccess />);
    expect(screen.getByText(/uniquement à vous recontacter/)).toBeInTheDocument();
  });
});
