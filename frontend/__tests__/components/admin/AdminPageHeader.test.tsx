import { render, screen, fireEvent } from '@testing-library/react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'session' }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1' } }) }));
jest.mock('@/lib/api', () => ({ api: { adminCounterSearch: jest.fn() } }));
function renderHeader() {
  return render(<ThemeProvider><AdminPageHeader><h1>Caisse</h1><button>Action existante</button></AdminPageHeader></ThemeProvider>);
}
it('conserve le titre et les actions avec une seule recherche', () => {
  renderHeader();
  expect(screen.getByRole('heading', { name: 'Caisse' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Action existante' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /Rechercher au comptoir/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /Rechercher au comptoir/ }));
  expect(screen.getByRole('dialog', { name: 'Recherche au comptoir' })).toBeInTheDocument();
});
it('ouvre la recherche au clavier depuis cet en-tete', () => {
  renderHeader();
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(screen.getByRole('dialog', { name: 'Recherche au comptoir' })).toBeInTheDocument();
});
