import { render, screen } from '@testing-library/react';
import AdminMembersPage from '../../../app/admin/members/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// Garde de MONTAGE : la file des pré-inscriptions doit être atteignable depuis la page Membres
// (c'est là que pointe la ligne « À traiter » du tableau de bord). Une file testée mais montée
// nulle part est invisible — le cockpit J/A est resté sept semaines sans bouton.
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1' } }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetMembers: jest.fn().mockResolvedValue([]),
    getMyClubs: jest.fn().mockResolvedValue([]),
    getMyProfile: jest.fn().mockResolvedValue({ id: 'viewer' }),
    adminListPreRegistrations: jest.fn().mockResolvedValue([{
      id: 'r1', status: 'PENDING', comment: null, decisionNote: null, createdAt: '2026-09-27T10:00:00Z', decidedAt: null,
      plan: { id: 'p1', name: 'Offre famille', periodPrice: '190', periodMonths: 12 }, packageTemplate: null,
      user: { id: 'u1', firstName: 'Marie', lastName: 'Dupont', email: 'm@x.fr', avatarUrl: null },
    }]),
  },
  assetUrl: (u: string | null) => u,
}));

it('la file des pré-inscriptions est montée en tête de la page Membres', async () => {
  render(<ThemeProvider><AdminMembersPage /></ThemeProvider>);
  expect(await screen.findByRole('region', { name: 'Pré-inscriptions' })).toBeInTheDocument();
  expect(screen.getByText('Marie Dupont')).toBeInTheDocument();
});
