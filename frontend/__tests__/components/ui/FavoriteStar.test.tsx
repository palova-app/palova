import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FavoriteStar } from '../../../components/ui/FavoriteStar';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const setClubFavorite = jest.fn();
jest.mock('../../../lib/api', () => ({ api: { setClubFavorite: (...a: unknown[]) => setClubFavorite(...a) } }));

const wrap = (initial = false, onChange?: (v: boolean) => void) =>
  render(<ThemeProvider><FavoriteStar clubId="c1" clubName="Padel Arena Paris" token="tok" initial={initial} onChange={onChange} /></ThemeProvider>);

beforeEach(() => { jest.clearAllMocks(); });

describe('FavoriteStar', () => {
  it('non favori : aria-pressed false, libellé « Ajouter … »', () => {
    wrap(false);
    expect(screen.getByRole('button', { name: 'Ajouter Padel Arena Paris à mes favoris' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('favori : aria-pressed true, libellé « Retirer … »', () => {
    wrap(true);
    expect(screen.getByRole('button', { name: 'Retirer Padel Arena Paris de mes favoris' })).toHaveAttribute('aria-pressed', 'true');
  });

  it("clic : bascule optimiste puis appelle l'API avec le nouvel état", async () => {
    setClubFavorite.mockResolvedValue({ clubId: 'c1', isFavorite: true });
    wrap(false);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter/ }));
    expect(screen.getByRole('button', { name: /Retirer/ })).toHaveAttribute('aria-pressed', 'true'); // optimiste
    await waitFor(() => expect(setClubFavorite).toHaveBeenCalledWith('c1', true, 'tok'));
  });

  it("échec API : revient à l'état antérieur", async () => {
    setClubFavorite.mockRejectedValue(new Error('boom'));
    wrap(false);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Ajouter/ })).toHaveAttribute('aria-pressed', 'false'));
  });

  it('empêche la navigation du parent (preventDefault + stopPropagation)', async () => {
    setClubFavorite.mockResolvedValue({ clubId: 'c1', isFavorite: true });
    const parentClick = jest.fn();
    render(
      <ThemeProvider>
        <div onClick={parentClick}>
          <FavoriteStar clubId="c1" clubName="Padel Arena Paris" token="tok" initial={false} />
        </div>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Ajouter/ }));
    expect(parentClick).not.toHaveBeenCalled();
    await waitFor(() => expect(setClubFavorite).toHaveBeenCalled());
  });

  it('reporte le nouvel état au parent via onChange', async () => {
    setClubFavorite.mockResolvedValue({ clubId: 'c1', isFavorite: true });
    const onChange = jest.fn();
    wrap(false, onChange);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter/ }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(true));
  });
});
