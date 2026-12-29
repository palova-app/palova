import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ContactPage from '../app/contact/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

// ContentShell monte un BackButton, qui appelle useRouter.
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/contact',
}));
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null, loading: false }) }));
jest.mock('../lib/api', () => ({ api: { sendContactMessage: jest.fn() }, assetUrl: (p: string | null) => p }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../lib/api') as { api: Record<string, jest.Mock> };

const wrap = () => render(<ThemeProvider><ContactPage /></ThemeProvider>);

const fill = () => {
  fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'Camille Rey' } });
  fireEvent.change(screen.getByLabelText('Votre e-mail'), { target: { value: 'cam@club.fr' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Bonjour, je gère un club.' } });
};

describe('ContactPage', () => {
  beforeEach(() => jest.clearAllMocks());

  it('envoie la demande puis remercie', async () => {
    api.sendContactMessage.mockResolvedValue({ ok: true });
    wrap();
    fill();
    fireEvent.click(screen.getByRole('button', { name: /Envoyer/ }));
    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalledWith(
      // elapsedMs : chrono du formulaire, signe anti-robot lu par le backend (contactSpam.ts).
      expect.objectContaining({ name: 'Camille Rey', email: 'cam@club.fr', elapsedMs: expect.any(Number) }),
    ));
    expect(await screen.findByText(/Message envoyé/i)).toBeInTheDocument();
  });

  it('transmet les pièces jointes sélectionnées', async () => {
    api.sendContactMessage.mockResolvedValue({ ok: true });
    wrap();
    fill();
    const input = screen.getByLabelText('Ajouter une pièce jointe') as HTMLInputElement;
    const file = new File([new Uint8Array(10)], 'capture.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /Envoyer/ }));
    await waitFor(() => expect(api.sendContactMessage).toHaveBeenCalledWith(
      expect.objectContaining({ files: [file] }),
    ));
  });

  // ⚠️ Le pot de miel doit exister dans le DOM (les robots lisent le HTML) mais rester hors du
  // parcours clavier et de l'arbre d'accessibilité — sinon il piégerait aussi les humains.
  it('le pot de miel est présent et invisible pour un humain', () => {
    wrap();
    const honey = document.querySelector('input[name="website"]') as HTMLInputElement;
    expect(honey).not.toBeNull();
    expect(honey.tabIndex).toBe(-1);
    expect(honey).toHaveAttribute('aria-hidden', 'true');
  });

  it('échec réseau → message d’erreur, le formulaire reste rempli', async () => {
    api.sendContactMessage.mockRejectedValue(new Error('boom'));
    wrap();
    fill();
    fireEvent.click(screen.getByRole('button', { name: /Envoyer/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Votre e-mail')).toHaveValue('cam@club.fr');
  });

  it('message trop court : refusé côté client, aucun appel réseau', () => {
    wrap();
    fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'Camille Rey' } });
    fireEvent.change(screen.getByLabelText('Votre e-mail'), { target: { value: 'cam@club.fr' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'court' } });
    fireEvent.click(screen.getByRole('button', { name: /Envoyer/ }));
    expect(api.sendContactMessage).not.toHaveBeenCalled();
  });
});
