import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RegisterPage from '../app/register/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

const mockPush = jest.fn();
jest.mock('../components/fftRanking/MyFftRanking', () => ({ MyFftRanking: () => <div>mon-classement</div> }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));

// Contexte club mutable : le côté de jeu n'est demandé qu'en contexte padel, il faut donc
// pouvoir monter la page tantôt sur un club de padel, tantôt ailleurs.
let mockClubCtx: { slug: string | null; club: unknown; loading: boolean } =
  { slug: null, club: null, loading: false };
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => mockClubCtx }));

jest.mock('../components/auth/VerifyCodeForm', () => ({
  VerifyCodeForm: ({ onVerified }: { onVerified: (a: unknown) => void }) => (
    <div>code-form<button onClick={() => onVerified({ token: 'tok' })}>valider-code</button></div>
  ),
}));

jest.mock('../lib/api', () => ({
  // AuthShell rend la vignette du club dès qu'un club est en contexte.
  assetUrl: (p: string | null) => p,
  api: {
    register: jest.fn(),
    getSports: jest.fn(),
    joinClub: jest.fn(),
    getMyFftRanking: jest.fn(),
    // AuthShell charge la rivière partenaires dès qu'un slug de club est en contexte.
    getClubSponsors: jest.fn().mockResolvedValue([]),
  },
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../lib/api') as { api: Record<string, jest.Mock> };

const SPORTS = [
  { id: 'sport-padel', key: 'padel', name: 'Padel', resourceNoun: 'terrain', defaultSlotStepMin: 90, defaultDurationsMin: [90], icon: '🎾', surfaces: [], published: true, hasLighting: false },
  { id: 'sport-tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'terrain', defaultSlotStepMin: 60, defaultDurationsMin: [60], icon: null, surfaces: [], published: true, hasLighting: false },
];

const wrap = () => render(<ThemeProvider><RegisterPage /></ThemeProvider>);

describe('Page inscription (RegisterPage)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockClubCtx = { slug: null, club: null, loading: false };
    api.getSports.mockResolvedValue(SPORTS);
    api.register.mockResolvedValue({ email: 'a@b.fr', devCode: '123456' });
  });

  const fillIdentity = () => {
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation/ }));
  };

  describe('classement FFT en fin d’inscription', () => {
    const signUp = async () => {
      wrap();
      fireEvent.change(await screen.findByLabelText('Sport préféré (facultatif)'), { target: { value: 'sport-padel' } });
      fillIdentity();
      fireEvent.click(screen.getByRole('button', { name: /Droite/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));
      fireEvent.click(await screen.findByText('valider-code'));
    };
    it('montre le classement, puis continue', async () => {
      api.getMyFftRanking.mockResolvedValue({ ranking: null, state: { kind: 'SEX_REQUIRED' } });
      await signUp();
      expect(await screen.findByText('mon-classement')).toBeInTheDocument();
      expect(mockPush).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));
      expect(mockPush).toHaveBeenCalledWith('/clubs');
    });
    it('ne bloque jamais l’inscription si le classement est en panne', async () => {
      api.getMyFftRanking.mockRejectedValue(new Error('x'));
      await signUp();
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/clubs'));
    });
  });

  it('bloque la soumission tant que la case CGU n\'est pas cochée', async () => {
    api.getSports.mockResolvedValue([]);
    wrap();

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    await waitFor(() => expect(screen.getByText(/accepter les conditions/i)).toBeInTheDocument());
    expect(api.register).not.toHaveBeenCalled();
  });

  it('envoie acceptTerms: true quand la case est cochée', async () => {
    api.getSports.mockResolvedValue([]);
    wrap();

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    await waitFor(() => expect(api.register).toHaveBeenCalledWith(expect.objectContaining({ acceptTerms: true })));
  });

  it('appelle api.register sans preferredSportId quand aucun sport n\'est sélectionné', async () => {
    api.getSports.mockResolvedValue([]);
    wrap();

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    await waitFor(() =>
      expect(api.register).toHaveBeenCalledWith(
        expect.not.objectContaining({ preferredSportId: expect.anything() }),
      ),
    );
  });

  it('affiche le sélecteur « Sport préféré » et l\'inclut dans api.register quand choisi', async () => {
    wrap();

    // Attendre que les sports soient chargés
    await waitFor(() => expect(screen.getByLabelText('Sport préféré (facultatif)')).toBeInTheDocument());

    // Remplir les champs obligatoires
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });

    // Sélectionner un sport
    fireEvent.change(screen.getByLabelText('Sport préféré (facultatif)'), { target: { value: 'sport-padel' } });

    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation/ }));
    // Choisir le padel fait du formulaire un contexte padel : le côté devient obligatoire.
    fireEvent.click(screen.getByRole('button', { name: 'Peu importe' }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    await waitFor(() =>
      expect(api.register).toHaveBeenCalledWith(
        expect.objectContaining({ preferredSportId: 'sport-padel' }),
      ),
    );
  });

  it('omet preferredSportId quand l\'option vide est sélectionnée', async () => {
    wrap();

    await waitFor(() => expect(screen.getByLabelText('Sport préféré (facultatif)')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });

    // Laisser la sélection vide (option par défaut)
    fireEvent.change(screen.getByLabelText('Sport préféré (facultatif)'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    await waitFor(() =>
      expect(api.register).toHaveBeenCalledWith(
        expect.not.objectContaining({ preferredSportId: expect.anything() }),
      ),
    );
  });

  // Côté de jeu — obligatoire, mais SEULEMENT là où la question veut dire quelque chose.
  describe('côté de jeu (padel)', () => {
    const padelClub = { name: 'Padel Arena', logoUrl: null, accentColor: '#096aca', clubSports: [{ sport: { key: 'padel', name: 'Padel' } }] };

    it('demande le côté sur un club de padel et bloque tant que rien n’est choisi', async () => {
      mockClubCtx = { slug: 'padel-arena-paris', club: padelClub, loading: false };
      api.getSports.mockResolvedValue([]);
      wrap();

      fillIdentity();
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

      await waitFor(() => expect(screen.getByText(/de quel côté vous jouez/i)).toBeInTheDocument());
      expect(api.register).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Gauche' }));
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

      await waitFor(() =>
        expect(api.register).toHaveBeenCalledWith(expect.objectContaining({ playingSide: 'LEFT' })),
      );
    });

    it('ne demande rien sur un club sans padel', async () => {
      mockClubCtx = { slug: 'tennis-club', club: { name: 'Tennis Club', logoUrl: null, accentColor: '#096aca', clubSports: [{ sport: { key: 'tennis', name: 'Tennis' } }] }, loading: false };
      api.getSports.mockResolvedValue([]);
      wrap();

      fillIdentity();
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

      await waitFor(() => expect(api.register).toHaveBeenCalled());
      expect(screen.queryByRole('button', { name: 'Peu importe' })).not.toBeInTheDocument();
      expect(api.register).toHaveBeenCalledWith(
        expect.not.objectContaining({ playingSide: expect.anything() }),
      );
    });
  });
});
