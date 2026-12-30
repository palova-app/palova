import { render, screen } from '@testing-library/react';
import NewClubPage from '../app/clubs/new/page';
import LoginPage from '../app/login/page';
import { LegalBanner } from '../components/admin/LegalBanner';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

// Palova installé par un club sur son propre serveur (trouvé à l'essai du 2026-12-30) : l'exploitant
// y tombait sur NOTRE demande d'ouverture, « réponse sous 48 heures », au lieu de créer son club.
jest.mock('../lib/platform/operator', () => ({
  ...jest.requireActual('../lib/platform/operator'),
  SELF_HOSTED: true, SITE_DOMAIN: 'padel.monclub.fr',
  DIRECTORY_NAME: 'l’annuaire de ce site', TOURNAMENT_CALENDAR: 'le calendrier des tournois',
}));
const mockRedirect = jest.fn((to: string) => { throw new Error(`REDIRECT ${to}`); });
jest.mock('next/navigation', () => ({
  redirect: (to: string) => mockRedirect(to),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null, loading: false }) }));
jest.mock('../lib/api', () => ({
  api: { adminGetClub: jest.fn().mockResolvedValue({ stripeAccountStatus: 'NONE' }) },
  assetUrl: (p: string | null) => p,
}));
jest.mock('../components/platform/NewClubForm', () => ({ NewClubForm: () => <div>FORMULAIRE</div> }));

const previous = process.env.CLUB_SELF_SIGNUP;
afterEach(() => {
  if (previous === undefined) delete process.env.CLUB_SELF_SIGNUP;
  else process.env.CLUB_SELF_SIGNUP = previous;
});

it('/clubs/new mène à la création par l’administrateur, jamais à une demande', () => {
  process.env.CLUB_SELF_SIGNUP = 'off';
  expect(() => NewClubPage()).toThrow('REDIRECT /superadmin/clubs/new');
});

it('/clubs/new reste le formulaire si l’exploitant a ouvert la création', () => {
  process.env.CLUB_SELF_SIGNUP = 'on';
  render(<>{NewClubPage()}</>);
  expect(screen.getByText('FORMULAIRE')).toBeInTheDocument();
});

it('la connexion ne propose pas de créer un club', () => {
  render(<ThemeProvider><LoginPage /></ThemeProvider>);
  expect(screen.getByRole('button', { name: 'Se connecter' })).toBeInTheDocument();
  expect(screen.queryByText(/Vous gérez un club/)).not.toBeInTheDocument();
});

it('l’espace gérant ne parle ni d’annuaire Palova ni de calendrier national', async () => {
  render(<ThemeProvider><LegalBanner clubId="c1" token="t" /></ThemeProvider>);
  expect(await screen.findByText(/l’annuaire de ce site et le calendrier des tournois/)).toBeInTheDocument();
});
