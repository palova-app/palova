import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StepLegal } from '@/components/onboarding/StepLegal';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ClubAdminDetail } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { adminUpdateClub: jest.fn() },
}));
import { api } from '@/lib/api';

const base = {
  id: 'c1', slug: 'padel-riviera', name: 'Padel Riviera', accentColor: '#d6ff3f',
  siret: '12345678900012', siretLegalName: 'PADEL RIVIERA SAS',
  legalEntityName: null, legalForm: null, legalRepresentative: null,
  legalEmail: null, legalPhone: null,
} as unknown as ClubAdminDetail;

// Le téléphone vient du PROFIL du gérant : `createClub` écrit le même `ownerPhone` sur
// `User.phone` et sur `Club.contactPhone`, mais ce dernier n'est pas exposé au DTO admin.
const owner = { firstName: 'Camille', lastName: 'Rey', email: 'cam@club.fr', phone: '0102030405' };

const wrap = (club: ClubAdminDetail, advance = jest.fn()) => {
  render(
    <ThemeProvider>
      <StepLegal club={club} owner={owner} clubId="c1" token="t" onPatched={jest.fn()} advance={advance} />
    </ThemeProvider>,
  );
  return advance;
};

describe('StepLegal', () => {
  beforeEach(() => jest.clearAllMocks());

  it('pré-remplit les cinq champs déjà connus', () => {
    wrap(base);
    expect(screen.getByLabelText('Raison sociale')).toHaveValue('PADEL RIVIERA SAS');
    expect(screen.getByLabelText('Directeur de la publication')).toHaveValue('Camille Rey');
    expect(screen.getByLabelText('E-mail de contact')).toHaveValue('cam@club.fr');
    expect(screen.getByLabelText('Téléphone')).toHaveValue('0102030405');
    // seul champ réellement nouveau
    expect(screen.getByLabelText('Forme juridique')).toHaveValue('');
  });

  // ⚠️ checkSiret renvoie null quand l'API d'État est injoignable : le club est alors créé sans
  // siretLegalName. L'étape doit se dégrader en saisie normale, pas laisser croire à une
  // vérification qui n'a pas eu lieu.
  it('se dégrade en saisie vide si l’API d’État n’a rien renvoyé', () => {
    wrap({ ...base, siretLegalName: null } as ClubAdminDetail);
    expect(screen.getByLabelText('Raison sociale')).toHaveValue('');
  });

  it('ne réécrase pas une valeur déjà saisie par le club', () => {
    wrap({ ...base, legalEntityName: 'SAISI À LA MAIN' } as ClubAdminDetail);
    expect(screen.getByLabelText('Raison sociale')).toHaveValue('SAISI À LA MAIN');
  });

  it('enregistre les cinq champs éditables et avance', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(base);
    const advance = wrap(base);
    fireEvent.change(screen.getByLabelText('Forme juridique'), { target: { value: 'SAS' } });
    fireEvent.click(screen.getByText('Continuer →'));
    await waitFor(() => expect(api.adminUpdateClub).toHaveBeenCalledWith('c1', {
      legalEntityName: 'PADEL RIVIERA SAS',
      legalForm: 'SAS',
      legalRepresentative: 'Camille Rey',
      legalEmail: 'cam@club.fr',
      legalPhone: '0102030405',
    }, 't'));
    expect(advance).toHaveBeenCalled();
  });

  it('dit ce que coûte le fait de passer', () => {
    wrap(base);
    expect(screen.getByText(/annuaire/i)).toBeInTheDocument();
    expect(screen.getByText(/calendrier national/i)).toBeInTheDocument();
  });

  it('Passer cette étape avance sans rien écrire', () => {
    const advance = wrap(base);
    fireEvent.click(screen.getByText('Passer cette étape'));
    expect(api.adminUpdateClub).not.toHaveBeenCalled();
    expect(advance).toHaveBeenCalled();
  });

  it('échec de l’enregistrement → message, pas d’avance', async () => {
    (api.adminUpdateClub as jest.Mock).mockRejectedValue(new Error('boom'));
    const advance = wrap(base);
    fireEvent.click(screen.getByText('Continuer →'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(advance).not.toHaveBeenCalled();
  });
});
