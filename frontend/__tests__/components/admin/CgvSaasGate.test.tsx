import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CgvSaasGate } from '../../../components/admin/CgvSaasGate';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/api', () => ({ api: { getMyProfile: jest.fn(), acceptLegal: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const wrap = (role: 'OWNER' | 'ADMIN' | 'STAFF' | null) =>
  render(<ThemeProvider><CgvSaasGate role={role} clubId="c1" token="t"><div>Contenu admin</div></CgvSaasGate></ThemeProvider>);

describe('CgvSaasGate', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rend les enfants directement si role !== OWNER (aucun appel réseau)', async () => {
    wrap('STAFF');
    expect(await screen.findByText('Contenu admin')).toBeInTheDocument();
    expect(api.getMyProfile).not.toHaveBeenCalled();
  });

  it('rend les enfants directement si accepted !== null (jamais bloquant, même périmé — bandeau existant s en charge)', async () => {
    api.getMyProfile.mockResolvedValue({ legal: { cgvSaas: { accepted: '2020-01-01', current: '2026-07-26' } } });
    wrap('OWNER');
    expect(await screen.findByText('Contenu admin')).toBeInTheDocument();
  });

  it('bloque et affiche la modale si accepted === null pour un OWNER', async () => {
    api.getMyProfile.mockResolvedValue({ legal: { cgvSaas: { accepted: null, current: '2026-07-26' } } });
    wrap('OWNER');
    await screen.findByRole('heading', { name: /Conditions générales de vente Palova/i });
    expect(screen.queryByText('Contenu admin')).not.toBeInTheDocument();
  });

  it('le bouton reste désactivé tant que la case n’est pas cochée, puis accepte et démasque le contenu', async () => {
    api.getMyProfile.mockResolvedValue({ legal: { cgvSaas: { accepted: null, current: '2026-07-26' } } });
    api.acceptLegal.mockResolvedValue({ ok: true });
    wrap('OWNER');
    await screen.findByRole('heading', { name: /Conditions générales de vente Palova/i });
    const btn = screen.getByRole('button', { name: /j.accepte/i });
    expect(btn).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(btn).toBeEnabled();
    await userEvent.click(btn);
    await waitFor(() => expect(api.acceptLegal).toHaveBeenCalledWith('CGV_SAAS', 't', 'c1'));
    expect(await screen.findByText('Contenu admin')).toBeInTheDocument();
  });

  it('échec réseau au chargement → jamais de blocage (best-effort)', async () => {
    api.getMyProfile.mockRejectedValue(new Error('boom'));
    wrap('OWNER');
    expect(await screen.findByText('Contenu admin')).toBeInTheDocument();
  });
});
