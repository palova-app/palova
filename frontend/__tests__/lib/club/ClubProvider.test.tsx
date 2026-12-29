import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ClubProvider, useClub } from '../../../lib/club/ClubProvider';

jest.mock('../../../lib/api', () => ({
  api: { getClub: jest.fn() },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

// Consommateur de test : affiche le flag « paiement en ligne » du club du contexte,
// + un bouton qui déclenche le refresh exposé par le provider.
function Consumer() {
  const ctx = useClub() as ReturnType<typeof useClub> & { refresh?: () => void };
  return (
    <>
      <span data-testid="flag">{String(ctx.club?.requireOnlinePayment)}</span>
      <span data-testid="failed">{String(ctx.failed)}</span>
      <span data-testid="loading">{String(ctx.loading)}</span>
      <button onClick={() => ctx.refresh?.()}>refresh</button>
    </>
  );
}

/** Erreur telle que `request()` la lève : le statut HTTP est porté par la propriété `status`. */
const httpError = (status: number, code: string) =>
  Object.assign(new Error(code), { status });

describe('ClubProvider', () => {
  beforeEach(() => { mocked.getClub.mockReset(); });

  // Régression : l'admin active « Exiger le paiement CB » dans /admin/settings, mais le club
  // partagé (ClubProvider, fetché une seule fois au montage) restait périmé → la modale de
  // réservation proposait « Régler au club » au lieu du paiement en ligne. refresh() doit
  // recharger le club pour refléter le changement sans recharger la page.
  it('refresh() refetches the club so settings changes appear without a reload', async () => {
    mocked.getClub
      .mockResolvedValueOnce({ slug: 'demo', requireOnlinePayment: false } as never)
      .mockResolvedValueOnce({ slug: 'demo', requireOnlinePayment: true } as never);

    render(<ClubProvider slug="demo"><Consumer /></ClubProvider>);

    // Chargement initial : paiement en ligne désactivé.
    await waitFor(() => expect(screen.getByTestId('flag')).toHaveTextContent('false'));

    // L'admin vient d'activer le paiement en ligne → on rafraîchit le contexte.
    fireEvent.click(screen.getByText('refresh'));

    await waitFor(() => expect(screen.getByTestId('flag')).toHaveTextContent('true'));
    expect(mocked.getClub).toHaveBeenCalledTimes(2);
  });

  // ⚠️ Une panne de l'API n'est PAS un club inexistant. Avant, tout échec retombait sur
  // `club: null`, et les trois écrans du club (accueil, Réserver, Parties) annonçaient
  // « Club introuvable. » — un hoquet de 3 s de l'API disait donc au visiteur que le club
  // n'existe pas, sans rien à réessayer. Seul un 404/410 dit vraiment « ce club n'existe pas ».
  it('distingue une panne de l’API (failed) d’un club inexistant (404)', async () => {
    mocked.getClub.mockRejectedValueOnce(new TypeError('fetch failed'));
    render(<ClubProvider slug="demo"><Consumer /></ClubProvider>);
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('failed')).toHaveTextContent('true');
  });

  it('un 404 laisse `failed` à faux — le club n’existe vraiment pas', async () => {
    mocked.getClub.mockRejectedValueOnce(httpError(404, 'CLUB_NOT_FOUND'));
    render(<ClubProvider slug="fantome"><Consumer /></ClubProvider>);
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('failed')).toHaveTextContent('false');
  });

  // Le bouton « Réessayer » de l'écran de panne passe par `refresh` : il doit pouvoir
  // ramener le club, sans quoi l'écran serait un cul-de-sac.
  it('refresh() sort de l’état de panne quand l’API répond de nouveau', async () => {
    mocked.getClub
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ slug: 'demo', requireOnlinePayment: false } as never);

    render(<ClubProvider slug="demo"><Consumer /></ClubProvider>);
    await waitFor(() => expect(screen.getByTestId('failed')).toHaveTextContent('true'));

    fireEvent.click(screen.getByText('refresh'));
    await waitFor(() => expect(screen.getByTestId('failed')).toHaveTextContent('false'));
    expect(screen.getByTestId('flag')).toHaveTextContent('false');
  });
});
