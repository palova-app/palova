import { render, screen, waitFor, fireEvent } from '@testing-library/react';
// Le formulaire a quitté `app/clubs/new/page.tsx`, devenue un aiguillage rendu côté serveur
// (création ouverte → ce formulaire, fermée → la demande d'ouverture, cf. ClubSignupGate.test).
// Cette suite teste le formulaire lui-même : elle le monte en direct.
import { NewClubForm as NewClubPage } from '../components/platform/NewClubForm';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { PANEL_COPY } from '../lib/session/authShell';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null, loading: false }) }));
jest.mock('../lib/api', () => ({
  api: { getSports: jest.fn(), register: jest.fn(), createClub: jest.fn(), adminAddSport: jest.fn(), getMyProfile: jest.fn() },
  assetUrl: (p: string | null) => p,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../lib/api') as { api: Record<string, jest.Mock> };

// Stub minimal de VerifyCodeForm : un bouton qui appelle onVerified (comme le ferait la
// vraie saisie de code) et affiche l'éventuelle erreur levée par finishClub — permet de
// tester le mapping d'erreurs de finishClub sans reproduire toute la saisie du code.
jest.mock('../components/auth/VerifyCodeForm', () => {
  // Le require doit rester DANS la factory : jest.mock est hoisté au-dessus des imports.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    VerifyCodeForm: ({ onVerified }: { onVerified: (auth: unknown) => void | Promise<void> }) => {
      const [err, setErr] = React.useState<string | null>(null);
      return (
        <div>
          <button
            type="button"
            onClick={async () => {
              try {
                // Le vrai VerifyCodeForm n'appelle onVerified qu'après la réponse du serveur, qui a
                // posé la session (cookie HttpOnly + témoin pv_auth) : on reproduit le témoin.
                document.cookie = 'pv_auth=1; path=/';
                await onVerified({ token: 'tok', user: { id: 'u1', email: 'gerant@test.fr', firstName: 'A', lastName: 'M', isSuperAdmin: false } });
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Déclencher la vérification
          </button>
          {err && <div>{err}</div>}
        </div>
      );
    },
  };
});

const SPORTS = [
  { id: 'sport-padel', key: 'padel', name: 'Padel', resourceNoun: 'terrain', defaultSlotStepMin: 90, defaultDurationsMin: [90], icon: '🎾', surfaces: [], published: true, hasLighting: false },
];

describe('Page création de club (NewClubPage)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // ⚠️ jsdom partage `document.cookie` entre les tests d'un même fichier. Depuis que la
    // session est posée AVANT createClub, un test qui va jusqu'à la création laisse un jeton
    // derrière lui — et le test suivant se rendrait en mode connecté (sans champs « Gérant »)
    // sans l'avoir demandé.
    document.cookie.split(';').forEach((c) => {
      document.cookie = `${c.split('=')[0].trim()}=; max-age=0; path=/`;
    });
    api.getSports.mockResolvedValue(SPORTS);
    api.getMyProfile.mockResolvedValue({
      id: 'u1', email: 'gerant@test.fr', firstName: 'Alice', lastName: 'Martin', phone: '0612345678',
    });
  });

  it('rend le titre, le panneau B2B et le formulaire complet', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    expect(screen.getByRole('heading', { name: "Créez l'espace de votre club." })).toBeInTheDocument();
    expect(screen.getByText(PANEL_COPY.club.headline)).toBeInTheDocument(); // panneau Palova B2B
    expect(screen.getByLabelText('Prénom')).toBeInTheDocument();
    expect(screen.getByLabelText('Nom du club')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Créer mon club' })).toBeInTheDocument();
  });

  it('explique que le compte créé est le compte gérant (admin) du club', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    // Le pavé de 5 lignes est devenu une ligne : le détail (ce que voit le staff) vit désormais
    // sur l'écran final du wizard, où il sert au lieu de couper le formulaire en deux.
    expect(screen.getByText(/compte gérant/)).toBeInTheDocument();
    expect(screen.getByText(/nommer des admins et du staff/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
  });

  it('le panneau B2B répond à la peur de l’enfermement', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    // ⚠️ Deux occurrences attendues : AuthShell rend ses pastilles DEUX fois — panneau desktop
    // (`auth-panel`) et bandeau mobile (`auth-banner`) —, le CSS choisissant laquelle s'affiche.
    // C'est exactement ce dédoublement qui interdit d'y loger le prix : en mobile le bandeau est
    // réduit, d'où PlanProof dans la colonne du formulaire.
    expect(screen.getAllByText(/VOTRE compte Stripe/)).toHaveLength(2);
    expect(screen.getAllByText(/Vos données sont exportables/)).toHaveLength(2);
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
  });

  it('affiche les preuves tarifaires au-dessus du formulaire', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    expect(screen.getByText(/Gratuit pour les clubs/)).toBeInTheDocument();
    expect(screen.getByText(/Aucune carte bancaire/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
  });

  it('dit à quoi sert le SIRET, pas seulement où le trouver', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    expect(screen.getByText(/répertoire des entreprises/i)).toBeInTheDocument();
    expect(screen.getByText(/pré-remplit vos mentions légales/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
  });

  it('annonce les trois pas suivants et propose un contact', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    expect(screen.getByText(/On vérifie votre e-mail/i)).toBeInTheDocument();
    expect(screen.getByText(/Vous configurez votre club/i)).toBeInTheDocument();
    expect(screen.getByText(/Votre club est en ligne/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /écrivez-nous/i })).toHaveAttribute('href', '/contact');
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
  });

  it('bloque la soumission si le SIRET est invalide (Luhn) sans appeler api.register', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
    fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Téléphone du gérant'), { target: { value: '0612345678' } });

    fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

    await waitFor(() => expect(screen.getByText(/SIRET.*invalide/i)).toBeInTheDocument());
    expect(api.register).not.toHaveBeenCalled();
  });

  it('mappe SIRET_NOT_FOUND en message clair à la création du club (après vérification du code)', async () => {
    api.register.mockResolvedValue({ email: 'gerant@test.fr', devCode: '123456' });
    api.createClub.mockRejectedValue(new Error('SIRET_NOT_FOUND'));

    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
    // SIRET Luhn-valide (14 chiffres, clé correcte) pour passer la garde client.
    fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '12345678901237' } });
    fireEvent.change(screen.getByLabelText('Téléphone du gérant'), { target: { value: '0612345678' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation, les CGV Palova/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

    const verifyBtn = await screen.findByRole('button', { name: 'Déclencher la vérification' });
    fireEvent.click(verifyBtn);

    await waitFor(() =>
      expect(api.createClub).toHaveBeenCalledWith(
        expect.objectContaining({ siret: '12345678901237', ownerPhone: '0612345678' }),
        'tok',
      ),
    );
    await waitFor(() => expect(screen.getByText(/n'existe pas/i)).toBeInTheDocument());

    // Fin de l'impasse : le compte vient d'être créé et vérifié, donc la session DOIT exister
    // même si le club a été refusé — sinon l'utilisateur se retrouvait dehors, avec un email que
    // /clubs/new rejette ensuite (« déjà utilisé ») et aucune autre surface pour créer un club.
    expect(document.cookie).toContain('pv_auth=1');
    // Et on est revenu au formulaire — pas coincé sur l'écran du code — en mode connecté.
    expect(screen.getByLabelText('Nom du club')).toBeInTheDocument();
    expect(screen.queryByLabelText('Mot de passe (8+ caractères)')).not.toBeInTheDocument();
  });

  it('bloque la soumission sans acceptation des conditions', async () => {
    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
    fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '12345678901237' } });
    fireEvent.change(screen.getByLabelText('Téléphone du gérant'), { target: { value: '0612345678' } });

    fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

    await waitFor(() => expect(screen.getByText(/accepter les CGV/i)).toBeInTheDocument());
    expect(api.register).not.toHaveBeenCalled();
  });

  it('createClub reçoit acceptSaasTerms: true', async () => {
    api.register.mockResolvedValue({ email: 'gerant@test.fr', devCode: '123456' });
    api.createClub.mockResolvedValue({ id: 'c1', slug: 'club-test' });

    render(<ThemeProvider><NewClubPage /></ThemeProvider>);
    await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'alice@test.fr' } });
    fireEvent.change(screen.getByLabelText('Mot de passe (8+ caractères)'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
    fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '12345678901237' } });
    fireEvent.change(screen.getByLabelText('Téléphone du gérant'), { target: { value: '0612345678' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation, les CGV Palova/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

    const verifyBtn = await screen.findByRole('button', { name: 'Déclencher la vérification' });
    fireEvent.click(verifyBtn);

    await waitFor(() => expect(api.createClub).toHaveBeenCalledWith(
      expect.objectContaining({ acceptSaasTerms: true }), 'tok',
    ));
  });

  // Le backend l'autorisait depuis toujours (POST /api/clubs est derrière authMiddleware et
  // prend req.user.id comme OWNER) ; c'est cette page qui imposait un register, obligeant un
  // joueur Palova à se refaire un compte avec une autre adresse.
  describe('avec un compte déjà connecté', () => {
    beforeEach(() => { document.cookie = 'pv_auth=1; path=/'; });

    it('ne redemande ni identité ni mot de passe, et crée le club sans passer par register', async () => {
      api.createClub.mockResolvedValue({ id: 'c1', slug: 'club-test' });

      render(<ThemeProvider><NewClubPage /></ThemeProvider>);
      await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());
      await waitFor(() => expect(screen.getByText('Alice Martin')).toBeInTheDocument());

      expect(screen.queryByLabelText('Prénom')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Adresse e-mail')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Mot de passe (8+ caractères)')).not.toBeInTheDocument();
      // téléphone repris du profil : le gérant ne le ressaisit pas
      expect(screen.getByLabelText('Téléphone du gérant')).toHaveValue('0612345678');

      fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
      fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '12345678901237' } });
      fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation, les CGV Palova/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

      await waitFor(() => expect(api.createClub).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Padel Club', siret: '12345678901237', acceptSaasTerms: true }),
        'session-cookie',
      ));
      expect(api.register).not.toHaveBeenCalled();
    });

    it('mappe les erreurs de création comme l’autre chemin', async () => {
      api.createClub.mockRejectedValue(new Error('SLUG_TAKEN'));

      render(<ThemeProvider><NewClubPage /></ThemeProvider>);
      await waitFor(() => expect(screen.getByLabelText('Sport principal')).toBeInTheDocument());

      fireEvent.change(screen.getByLabelText('Nom du club'), { target: { value: 'Padel Club' } });
      fireEvent.change(screen.getByLabelText('SIRET du club'), { target: { value: '12345678901237' } });
      fireEvent.change(screen.getByLabelText('Téléphone du gérant'), { target: { value: '0612345678' } });
      fireEvent.click(screen.getByRole('checkbox', { name: /J'accepte les conditions générales d'utilisation, les CGV Palova/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Créer mon club' }));

      await waitFor(() => expect(screen.getByText(/porte déjà ce nom/i)).toBeInTheDocument());
    });
  });
});
