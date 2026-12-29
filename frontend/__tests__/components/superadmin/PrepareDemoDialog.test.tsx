import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import PrepareDemoDialog from '@/components/superadmin/PrepareDemoDialog';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'jeton' }) }));
jest.mock('@/lib/api', () => ({
  api: { platformPrepareDemo: jest.fn(), platformUploadClubLogo: jest.fn() },
}));

import { api } from '@/lib/api';

const PROSPECT = { id: 'p1', name: 'Padel du Lac', city: 'Annecy' };

function monter(prospect: Partial<typeof PROSPECT> = {}, onPrepared = jest.fn()) {
  render(
    <ThemeProvider>
      <PrepareDemoDialog
        prospect={{ ...PROSPECT, ...prospect } as never}
        onClose={jest.fn()}
        onPrepared={onPrepared}
      />
    </ThemeProvider>,
  );
  return onPrepared;
}

describe('PrepareDemoDialog', () => {
  beforeEach(() => jest.clearAllMocks());

  it('pré-remplit le nom et la ville depuis le prospect', () => {
    monter();
    expect(screen.getByLabelText(/nom du club/i)).toHaveValue('Padel du Lac');
    expect(screen.getByLabelText(/^ville/i)).toHaveValue('Annecy');
  });

  it('annonce l’adresse que prendra la démonstration', () => {
    // ⚠️ Le préfixe `demo-` n'est pas un détail : c'est lui qui ferme le site à clé et qui
    // épargne le vrai slug du club, réservé à vie. L'opérateur doit le voir avant d'envoyer.
    monter();
    expect(screen.getByText(/demo-padel-du-lac/)).toBeInTheDocument();
  });

  it('suit le nom quand on le corrige', async () => {
    monter();
    const nom = screen.getByLabelText(/nom du club/i);
    await userEvent.clear(nom);
    await userEvent.type(nom, 'Tennis Club');
    expect(screen.getByText(/demo-tennis-club/)).toBeInTheDocument();
  });

  it('part avec quatre terrains, trois couverts et un extérieur', () => {
    monter();
    const couvertures = screen.getAllByLabelText(/couverture du terrain/i);
    expect(couvertures).toHaveLength(4);
    expect(couvertures[0]).toHaveValue('indoor');
    expect(couvertures[3]).toHaveValue('outdoor');
  });

  it('permet d’ajouter puis de retirer un terrain', async () => {
    monter();
    await userEvent.click(screen.getByRole('button', { name: /ajouter un terrain/i }));
    expect(screen.getAllByLabelText(/couverture du terrain/i)).toHaveLength(5);
    await userEvent.click(screen.getAllByRole('button', { name: /retirer le terrain/i })[4]);
    expect(screen.getAllByLabelText(/couverture du terrain/i)).toHaveLength(4);
  });

  it('refuse d’envoyer tant que l’adresse manque, sans appeler le serveur', async () => {
    const onPrepared = monter();
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));
    expect(api.platformPrepareDemo).not.toHaveBeenCalled();
    expect(onPrepared).not.toHaveBeenCalled();
    // Le message est posé dans le PIED du dialogue : dans un bandeau de page, il serait
    // derrière le voile, invisible au moment précis où il compte.
    expect(screen.getByText(/adresse est obligatoire/i)).toBeInTheDocument();
  });

  it('envoie la fiche complète et prévient l’appelant', async () => {
    (api.platformPrepareDemo as jest.Mock).mockResolvedValue({
      clubId: 'club-1', slug: 'demo-padel-du-lac', ownerEmail: 'g@demo.palova.fr',
    });
    const onPrepared = monter();
    await userEvent.type(screen.getByLabelText(/adresse/i), '4 route des Étangs');
    await userEvent.type(screen.getByLabelText(/code postal/i), '74000');
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));

    await waitFor(() => expect(api.platformPrepareDemo).toHaveBeenCalled());
    const [prospectId, fiche] = (api.platformPrepareDemo as jest.Mock).mock.calls[0];
    expect(prospectId).toBe('p1');
    expect(fiche.name).toBe('Padel du Lac');
    expect(fiche.courts).toHaveLength(4);
    expect(Object.keys(fiche.weeklyHours)).toHaveLength(7);
    await waitFor(() => expect(onPrepared).toHaveBeenCalled());
  });

  it('ferme un jour et le retire de la semaine envoyée', async () => {
    // ⚠️ Jour absent = fermé : c'est la seule représentation du fermé côté horaires.
    (api.platformPrepareDemo as jest.Mock).mockResolvedValue({ clubId: 'c', slug: 's', ownerEmail: 'e' });
    monter();
    await userEvent.type(screen.getByLabelText(/adresse/i), '4 route');
    await userEvent.type(screen.getByLabelText(/code postal/i), '74000');
    await userEvent.click(screen.getByLabelText(/fermé le dimanche/i));
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));

    await waitFor(() => expect(api.platformPrepareDemo).toHaveBeenCalled());
    const fiche = (api.platformPrepareDemo as jest.Mock).mock.calls[0][1];
    expect(Object.keys(fiche.weeklyHours)).toHaveLength(6);
    expect(fiche.weeklyHours[7]).toBeUndefined();
  });

  it('affiche l’échec du serveur dans le dialogue', async () => {
    (api.platformPrepareDemo as jest.Mock).mockRejectedValue(new Error('409'));
    const onPrepared = monter();
    await userEvent.type(screen.getByLabelText(/adresse/i), '4 route');
    await userEvent.type(screen.getByLabelText(/code postal/i), '74000');
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));
    expect(await screen.findByText(/échec|impossible/i)).toBeInTheDocument();
    expect(onPrepared).not.toHaveBeenCalled();
  });

  // Le cas le plus probable en vrai : le reglage manque sur la machine, pas dans la fiche.
  // Envoyer l'operateur corriger sa saisie l'eloigne de la seule chose a faire.
  it('n’accuse pas la fiche quand c’est DEMO_PASSWORD qui manque sur le serveur', async () => {
    (api.platformPrepareDemo as jest.Mock).mockRejectedValue(new Error('DEMO_PASSWORD_MISSING'));
    monter();
    await userEvent.type(screen.getByLabelText(/adresse/i), '4 route');
    await userEvent.type(screen.getByLabelText(/code postal/i), '74000');
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));
    expect(await screen.findByText(/DEMO_PASSWORD/)).toBeInTheDocument();
    expect(screen.queryByText(/Vérifiez la fiche/i)).not.toBeInTheDocument();
  });

  it('nomme le conflit quand une démo existe déjà', async () => {
    (api.platformPrepareDemo as jest.Mock).mockRejectedValue(new Error('DEMO_ALREADY_PREPARED'));
    monter();
    await userEvent.type(screen.getByLabelText(/adresse/i), '4 route');
    await userEvent.type(screen.getByLabelText(/code postal/i), '74000');
    await userEvent.click(screen.getByRole('button', { name: /préparer/i }));
    expect(await screen.findByText(/déjà une démo/i)).toBeInTheDocument();
  });
});
