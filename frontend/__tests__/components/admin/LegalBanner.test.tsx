import { render, screen, waitFor } from '@testing-library/react';
import { LegalBanner } from '../../../components/admin/LegalBanner';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../../lib/api', () => ({ api: { adminGetClub: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const wrap = () => render(<ThemeProvider><LegalBanner clubId="c1" token="t" /></ThemeProvider>);

describe('LegalBanner', () => {
  beforeEach(() => jest.clearAllMocks());

  it('affichée quand Stripe est ACTIVE et le socle légal incomplet — liste les champs manquants (jamais le médiateur, facultatif)', async () => {
    api.adminGetClub.mockResolvedValue({
      stripeAccountStatus: 'ACTIVE', legalEntityName: null, legalForm: 'SAS', siret: '123',
      legalRepresentative: 'Cam', legalEmail: null, legalPhone: '01', mediatorName: null,
    });
    wrap();
    await screen.findByText(/annuaire et le calendrier national/i);
    expect(screen.getByText(/Raison sociale/)).toBeInTheDocument();
    expect(screen.queryByText(/Médiateur/)).not.toBeInTheDocument();
  });

  it('rien quand les 6 champs bloquants du socle légal sont remplis, même sans médiateur', async () => {
    api.adminGetClub.mockResolvedValue({
      stripeAccountStatus: 'ACTIVE', legalEntityName: 'X', legalForm: 'SAS', siret: '1',
      legalRepresentative: 'Cam', legalEmail: 'a@b.fr', legalPhone: '01', mediatorName: null,
    });
    const { container } = wrap();
    await waitFor(() => expect(api.adminGetClub).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('affichée MÊME sans Stripe — le référencement est fermé dès la création (régression 2026-08-03)', async () => {
    api.adminGetClub.mockResolvedValue({
      stripeAccountStatus: 'NONE', legalEntityName: null, legalForm: null, siret: '123',
      legalRepresentative: null, legalEmail: null, legalPhone: null, mediatorName: null,
    });
    wrap();
    await screen.findByText(/annuaire Palova et le calendrier national/i);
    expect(screen.getByText(/Raison sociale/)).toBeInTheDocument();
    // sans Stripe, on ne parle pas d'encaissement : le club n'encaisse pas en ligne de toute
    // façon, et l'évoquer noierait le seul message qui le concerne.
    expect(screen.queryByText(/encaissement en ligne/i)).not.toBeInTheDocument();
  });

  it('rien quand le socle est complet, Stripe actif ou non', async () => {
    api.adminGetClub.mockResolvedValue({
      stripeAccountStatus: 'NONE', legalEntityName: 'X', legalForm: 'SAS', siret: '1',
      legalRepresentative: 'Cam', legalEmail: 'a@b.fr', legalPhone: '01', mediatorName: null,
    });
    const { container } = wrap();
    await waitFor(() => expect(api.adminGetClub).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
