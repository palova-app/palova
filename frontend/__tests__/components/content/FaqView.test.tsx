import { render, screen, fireEvent } from '@testing-library/react';
import { FaqView } from '@/components/content/FaqView';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const renderView = () => render(<ThemeProvider><FaqView /></ThemeProvider>);

it('affiche les questions plateforme groupées par rubrique', () => {
  renderView();
  expect(screen.getByRole('heading', { name: 'Questions fréquentes', level: 1 })).toBeInTheDocument();
  expect(screen.getByText('Démarrer')).toBeInTheDocument();
  expect(screen.getByText("Qu'est-ce que Palova ?")).toBeInTheDocument();
});

it('cherche parmi les questions plateforme (recherche héritée de HelpBrowser)', () => {
  renderView();
  fireEvent.change(screen.getByLabelText('Rechercher dans l’aide'), { target: { value: 'stripe' } });
  expect(screen.queryByText("Qu'est-ce que Palova ?")).not.toBeInTheDocument();
  expect(screen.getByText(/Comment fonctionne le paiement en ligne/)).toBeInTheDocument();
});
