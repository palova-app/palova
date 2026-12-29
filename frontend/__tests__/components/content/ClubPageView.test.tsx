import { render, screen } from '@testing-library/react';
import { ClubPageView } from '../../../components/content/ClubPageView';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: 'padel-arena', club: null, loading: false }) }));
jest.mock('../../../lib/api', () => ({ api: { getClubPage: jest.fn() } }));
// react-markdown est un module ESM-only que ce projet ne transpile pas pour les tests
// (aucune autre suite ne rend Markdown) — on stubbe un rendu texte brut, suffisant ici.
jest.mock('../../../components/ui/Markdown', () => ({ Markdown: ({ children }: { children: string }) => <div>{children}</div> }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

describe('ClubPageView', () => {
  beforeEach(() => jest.clearAllMocks());

  it('page en repli → bandeau « Document type fourni par Palova »', async () => {
    api.getClubPage.mockResolvedValue({ kind: 'CGV', bodyMarkdown: 'CGV type', updatedAt: null, isFallback: true });
    render(<ThemeProvider><ClubPageView pageKind="CGV" platformBody="" /></ThemeProvider>);
    await screen.findByText('CGV type');
    expect(screen.getByText(/Document type fourni par Palova/)).toBeInTheDocument();
  });

  it('page publiée → contenu du club, pas de bandeau de repli', async () => {
    api.getClubPage.mockResolvedValue({ kind: 'CGV', bodyMarkdown: 'Mes CGV', updatedAt: '2026-07-18T00:00:00.000Z', isFallback: false });
    render(<ThemeProvider><ClubPageView pageKind="CGV" platformBody="" /></ThemeProvider>);
    await screen.findByText('Mes CGV');
    expect(screen.queryByText(/Document type fourni par Palova/)).not.toBeInTheDocument();
  });

  it('repli hébergeur (socle légal incomplet) → bandeau distinct, pas le bandeau "document type"', async () => {
    api.getClubPage.mockResolvedValue({
      kind: 'CGV', updatedAt: null, isFallback: true,
      bodyMarkdown: 'Ce club n\'a pas encore publié cette page.\n\nPalova détient les données d\'identification de l\'exploitant de ce club et les communique sur réquisition.',
    });
    render(<ThemeProvider><ClubPageView pageKind="CGV" platformBody="" /></ThemeProvider>);
    await screen.findByText(/Palova détient les données/);
    // Le bandeau et le corps du modèle contiennent tous deux « n'a pas encore publié cette
    // page » (le corps le répète en préambule) : cibler la formule propre au bandeau, unique.
    expect(screen.getByText(/informations de l'hébergeur ci-dessous/)).toBeInTheDocument();
    expect(screen.queryByText(/Document type fourni par Palova/)).not.toBeInTheDocument();
  });
});
