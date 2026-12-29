import { render, screen } from '@testing-library/react';
import NewClubPage from '../app/clubs/new/page';

// La page n'est plus le formulaire : c'est un aiguillage lu CÔTÉ SERVEUR à chaque requête.
// On remplace les deux surfaces par des marqueurs — ce qui est testé ici, c'est le choix.
jest.mock('../components/platform/NewClubForm', () => ({
  NewClubForm: () => <div>FORMULAIRE DE CRÉATION</div>,
}));
jest.mock('../components/platform/ClubSignupRequest', () => ({
  ClubSignupRequest: () => <div>DEMANDE OUVERTURE</div>,
}));

describe('/clubs/new — aiguillage selon CLUB_SELF_SIGNUP', () => {
  const previous = process.env.CLUB_SELF_SIGNUP;
  afterEach(() => {
    if (previous === undefined) delete process.env.CLUB_SELF_SIGNUP;
    else process.env.CLUB_SELF_SIGNUP = previous;
  });

  it('fermé : sert la demande d’ouverture, jamais le formulaire de création', () => {
    process.env.CLUB_SELF_SIGNUP = 'off';
    render(<NewClubPage />);
    expect(screen.getByText('DEMANDE OUVERTURE')).toBeInTheDocument();
    expect(screen.queryByText('FORMULAIRE DE CRÉATION')).not.toBeInTheDocument();
  });

  it('ouvert : sert le formulaire de création', () => {
    process.env.CLUB_SELF_SIGNUP = 'on';
    render(<NewClubPage />);
    expect(screen.getByText('FORMULAIRE DE CRÉATION')).toBeInTheDocument();
    expect(screen.queryByText('DEMANDE OUVERTURE')).not.toBeInTheDocument();
  });

  // ⚠️ Sans rendu dynamique, Next pré-rendrait cette page au build et figerait la réponse :
  // la variable d'environnement ne pourrait plus rien rouvrir sans reconstruire l'image.
  // C'est tout l'intérêt de l'interrupteur (même raison que SITE_USER/SITE_PASS).
  it('est rendue à chaque requête (pas de pré-rendu au build)', async () => {
    const mod = await import('../app/clubs/new/page');
    expect(mod.dynamic).toBe('force-dynamic');
  });
});
