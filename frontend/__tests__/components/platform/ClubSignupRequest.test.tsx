import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ClubSignupRequest } from '../../../components/platform/ClubSignupRequest';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null, loading: false }) }));
jest.mock('../../../lib/api', () => ({
  api: { sendContactMessage: jest.fn() },
  assetUrl: (p: string | null) => p,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const wrap = () => render(<ThemeProvider><ClubSignupRequest /></ThemeProvider>);

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('ClubSignupRequest — /clubs/new quand la création est fermée', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.sendContactMessage.mockResolvedValue({ ok: true });
  });

  // Ce n'est PAS une création de compte déguisée : ni mot de passe, ni SIRET, ni CGV. Demander
  // le SIRET ici serait absurde — personne ne le sort de son Kbis pour envoyer un message.
  it('ne demande ni mot de passe, ni SIRET, ni acceptation des CGV', () => {
    wrap();
    expect(screen.queryByLabelText(/mot de passe/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/SIRET/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/CGV/i)).not.toBeInTheDocument();
  });

  it('envoie la demande avec le nom du club en propre', async () => {
    wrap();
    fill(/votre nom/i, 'Camille Roux');
    fill(/e-mail/i, 'camille@padel-roux.fr');
    fill(/nom du club/i, 'Padel Roux');
    fireEvent.click(screen.getByRole('button', { name: /envoyer ma demande/i }));

    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalled());
    expect(api.sendContactMessage.mock.calls[0][0]).toMatchObject({
      name: 'Camille Roux', email: 'camille@padel-roux.fr', club: 'Padel Roux',
    });
  });

  // Ville et téléphone n'existent pas dans le payload de /api/contact (name/email/club/message
  // uniquement) : sans cette reprise dans le message, on les perdrait en silence.
  it('reprend la ville et le téléphone dans le message', async () => {
    wrap();
    fill(/votre nom/i, 'Camille Roux');
    fill(/e-mail/i, 'camille@padel-roux.fr');
    fill(/nom du club/i, 'Padel Roux');
    fill(/ville/i, 'Toulouse');
    fill(/téléphone/i, '0612345678');
    fireEvent.click(screen.getByRole('button', { name: /envoyer ma demande/i }));

    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalled());
    const { message } = api.sendContactMessage.mock.calls[0][0];
    expect(message).toContain('Toulouse');
    expect(message).toContain('0612345678');
  });

  // ⚠️ `assertValidInquiry` (backend) refuse un message de moins de 10 caractères. Le texte
  // libre étant facultatif ici, une demande minimale doit quand même passer cette garde —
  // sinon le prospect se prend un « Champs invalides » sans comprendre ce qui manque.
  it('reste valide côté serveur sans texte libre (message ≥ 10 caractères)', async () => {
    wrap();
    fill(/votre nom/i, 'Camille Roux');
    fill(/e-mail/i, 'camille@padel-roux.fr');
    fill(/nom du club/i, 'Padel Roux');
    fireEvent.click(screen.getByRole('button', { name: /envoyer ma demande/i }));

    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalled());
    expect(api.sendContactMessage.mock.calls[0][0].message.trim().length).toBeGreaterThanOrEqual(10);
  });

  it('confirme l’envoi et nomme l’adresse de réponse', async () => {
    wrap();
    fill(/votre nom/i, 'Camille Roux');
    fill(/e-mail/i, 'camille@padel-roux.fr');
    fill(/nom du club/i, 'Padel Roux');
    fireEvent.click(screen.getByRole('button', { name: /envoyer ma demande/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/camille@padel-roux\.fr/);
    expect(screen.queryByRole('button', { name: /envoyer ma demande/i })).not.toBeInTheDocument();
  });

  // Même repli que /contact : un envoi qui échoue ne doit pas laisser le prospect sans aucun
  // moyen de nous joindre — c'est exactement le trou que cette page vient boucher.
  it('nomme l’adresse de repli quand l’envoi échoue', async () => {
    api.sendContactMessage.mockRejectedValue(new Error('boom'));
    wrap();
    fill(/votre nom/i, 'Camille Roux');
    fill(/e-mail/i, 'camille@padel-roux.fr');
    fill(/nom du club/i, 'Padel Roux');
    fireEvent.click(screen.getByRole('button', { name: /envoyer ma demande/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/contact@palova\.fr/);
  });

  // Pot de miel : présent dans le HTML pour les robots, hors du parcours clavier et de l'arbre
  // d'accessibilité. Cette route est publique et non authentifiée, comme /contact.
  it('porte le pot de miel hors de l’arbre d’accessibilité', () => {
    const { container } = wrap();
    const honey = container.querySelector('input[name="website"]');
    expect(honey).not.toBeNull();
    expect(honey).toHaveAttribute('aria-hidden', 'true');
    expect(honey).toHaveAttribute('tabindex', '-1');
  });
});
