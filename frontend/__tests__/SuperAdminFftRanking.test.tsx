import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Page from '../app/superadmin/classement-fft/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

const platformFftStatus = jest.fn(), platformFftFetchNow = jest.fn();
const platformFftBeginImport = jest.fn(), platformFftAppendRows = jest.fn(), platformFftCompleteImport = jest.fn();
jest.mock('../lib/api', () => ({
  api: {
    platformFftStatus: (...a: unknown[]) => platformFftStatus(...a),
    platformFftFetchNow: (...a: unknown[]) => platformFftFetchNow(...a),
    platformFftBeginImport: (...a: unknown[]) => platformFftBeginImport(...a),
    platformFftAppendRows: (...a: unknown[]) => platformFftAppendRows(...a),
    platformFftCompleteImport: (...a: unknown[]) => platformFftCompleteImport(...a),
  },
}));
jest.mock('../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));

const imp = { month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07', rowCount: 120628, importedAt: '2026-08-05T08:00:00Z' };
const status = (over = {}) => ({ imports: { MALE: imp, FEMALE: { ...imp, rowCount: 15466 } }, next: { month: '2026-09', date: '2026-09-01', official: true }, late: false, fetches: [], ...over });
const renderPage = () => render(<ThemeProvider><Page /></ThemeProvider>);

beforeEach(() => { jest.clearAllMocks(); platformFftStatus.mockResolvedValue(status()); });

describe('/superadmin/classement-fft', () => {
  it('montre les derniers imports et la prochaine publication', async () => {
    renderPage();
    expect(await screen.findByText(/120.628 joueurs · publié le 4 août · fichier du 7 août/)).toBeInTheDocument();
    expect(screen.getByText('Prochaine publication : 1er sept. (septembre 2026)')).toBeInTheDocument();
  });
  it("dit quand une estimation n'est qu'une estimation", async () => {
    platformFftStatus.mockResolvedValue(status({ next: { month: '2027-09', date: '2027-09-07', official: false } }));
    renderPage();
    expect(await screen.findByText('Prochaine publication : 7 sept. (estimation) (septembre 2027)')).toBeInTheDocument();
  });
  it('signale un retard en tête', async () => {
    platformFftStatus.mockResolvedValue(status({ late: true }));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Le classement de septembre 2026 devait sortir le 1er sept.');
  });
  it('« Aller chercher maintenant » lance et rend compte', async () => {
    platformFftFetchNow.mockResolvedValue({ month: '2026-09', results: [{ sex: 'MALE', ok: false, reason: 'HTTP_404' }] });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Aller chercher maintenant' }));
    expect(await screen.findByText('Hommes : HTTP_404')).toBeInTheDocument();
  });
  it('importe un CSV par paquets et clôt chaque sexe', async () => {
    platformFftBeginImport.mockResolvedValue({ id: 'imp' });
    platformFftAppendRows.mockResolvedValue({ added: 1 });
    platformFftCompleteImport.mockResolvedValue({ rowCount: 1 });
    renderPage();
    await screen.findByText(/120.628 joueurs/);
    // La liste ne propose que les mois récents : un mois écrit en dur finit par en sortir.
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const csv = ['sexe;rang;nom;prenom;nationalite;ligue;points;evolution;tournois;exporte_le',
      "H;1;DUPONT;Paul;FRA;OCCITANIE;10;'=;2;2026-09-04"].join('\n');
    fireEvent.change(screen.getByLabelText('Mois du classement'), { target: { value: month } });
    const file = new File([csv], 'fft.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(csv) });
    fireEvent.change(screen.getByLabelText('Fichier CSV du classement'), { target: { files: [file] } });
    await waitFor(() => expect(platformFftCompleteImport).toHaveBeenCalledWith('imp', 'tok'));
    expect(platformFftBeginImport).toHaveBeenCalledWith(
      { month, sex: 'MALE', total: 1, exportedAt: '2026-09-04', sourceLabel: 'fft.csv' }, 'tok');
    expect(platformFftAppendRows.mock.calls[0][1][0]).toMatchObject({ lastName: 'DUPONT', evolution: '=' });
  });
  it('refuse un import sans mois choisi', async () => {
    renderPage();
    await screen.findByText(/120.628 joueurs/);
    const file = new File(['x'], 'fft.csv');
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('x') });
    fireEvent.change(screen.getByLabelText('Fichier CSV du classement'), { target: { files: [file] } });
    expect(await screen.findByText('Choisissez d’abord le mois du classement.')).toBeInTheDocument();
    expect(platformFftBeginImport).not.toHaveBeenCalled();
  });
});
