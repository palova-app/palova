import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StepRules } from '@/components/onboarding/StepRules';
import { StepLaunch } from '@/components/onboarding/StepLaunch';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ClubAdminDetail } from '@/lib/api';
import { PreviewState } from '@/lib/admin/onboarding';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { adminUpdateClub: jest.fn() },
}));
import { api } from '@/lib/api';

const club = {
  id: 'c1', slug: 'padel-riviera', name: 'Padel Riviera',
  logoUrl: null, accentColor: '#d6ff3f', defaultThemeMode: 'floodlit',
  publicBookingDays: 7, memberBookingDays: 14, cancellationCutoffHours: 0,
  listedInDirectory: true, stripeAccountStatus: 'NONE',
} as unknown as ClubAdminDetail;

const preview: PreviewState = {
  name: 'Padel Riviera', slug: 'padel-riviera', logoUrl: null, accentColor: '#d6ff3f',
  sports: [{ key: 'padel', name: 'Padel', icon: '🎾', noun: 'piste', courtCount: 4, minPrice: 25 }],
};

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('StepRules', () => {
  beforeEach(() => jest.clearAllMocks());

  it('presets pré-sélectionnés depuis le club, save envoie les 3 champs', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(club);
    const onPatched = jest.fn(); const advance = jest.fn();
    wrap(<StepRules club={club} clubId="c1" token="t" onPatched={onPatched} advance={advance} />);
    // présélection initiale depuis les valeurs du club (7/14 j, « Jusqu’au début »)
    expect(screen.getByText('7 jours').closest('button')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByText('14 jours'));
    fireEvent.click(screen.getByText('24 h avant'));
    fireEvent.click(screen.getByText('Continuer →'));
    await waitFor(() => expect(api.adminUpdateClub).toHaveBeenCalledWith(
      'c1', { publicBookingDays: 14, memberBookingDays: 28, cancellationCutoffHours: 24 }, 't',
    ));
    expect(onPatched).toHaveBeenCalled();
    expect(advance).toHaveBeenCalled();
  });

  it('Passer cette étape → avance sans appel', () => {
    const advance = jest.fn();
    wrap(<StepRules club={club} clubId="c1" token="t" onPatched={jest.fn()} advance={advance} />);
    fireEvent.click(screen.getByText('Passer cette étape'));
    expect(api.adminUpdateClub).not.toHaveBeenCalled();
    expect(advance).toHaveBeenCalled();
  });

  it('valeurs custom (aucun preset correspondant) : rien de présélectionné, Continuer avance sans écraser', async () => {
    const custom = { ...club, publicBookingDays: 10, memberBookingDays: 20, cancellationCutoffHours: 6 } as unknown as ClubAdminDetail;
    const advance = jest.fn();
    wrap(<StepRules club={custom} clubId="c1" token="t" onPatched={jest.fn()} advance={advance} />);
    ['7 jours', '14 jours', '30 jours'].forEach((l) =>
      expect(screen.getByText(l).closest('button')).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(screen.getByText('Continuer →'));
    await waitFor(() => expect(advance).toHaveBeenCalled());
    expect(api.adminUpdateClub).not.toHaveBeenCalled();
  });

  it('échec API du save des règles → message, pas d’avance', async () => {
    (api.adminUpdateClub as jest.Mock).mockRejectedValue(new Error('boom'));
    const advance = jest.fn();
    wrap(<StepRules club={club} clubId="c1" token="t" onPatched={jest.fn()} advance={advance} />);
    fireEvent.click(screen.getByText('Continuer →'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(advance).not.toHaveBeenCalled();
  });
});

describe('StepLaunch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
  });

  // ⚠️ Régression 2026-08-08 : ce bouton n'écrivait QUE `listedInDirectory`, dont le défaut
  // vaut déjà `true` — dans le cas courant il n'écrivait donc rien, tout en annonçant « en
  // ligne » avec des confettis. `sitePublished` est ce qui ouvre réellement le site.
  it('mise en ligne → publie le site ET persiste listedInDirectory, puis final festif', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(club);
    const onFinished = jest.fn();
    wrap(<StepLaunch club={club} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={onFinished} />);
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    await waitFor(() => expect(api.adminUpdateClub).toHaveBeenCalledWith('c1', { sitePublished: true, listedInDirectory: true }, 't'));
    expect(onFinished).toHaveBeenCalled();
    // le final : titre, URL copiable, récap, CTAs
    expect(screen.getByText(/en ligne\./)).toBeInTheDocument();
    // l'URL apparaît deux fois (chip copiable + aperçu téléphone) — les deux sont voulues
    expect(screen.getAllByText('padel-riviera.palova.fr').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('✓ Padel · 4 pistes')).toBeInTheDocument();
    expect(screen.getByText(/Paiement en ligne · plus tard/)).toBeInTheDocument();
    expect(screen.getByText(/Découvrir mon club-house/).closest('a')).toHaveAttribute('href', '/');
    expect(screen.getByText(/Aller à l’espace de gestion/).closest('a')).toHaveAttribute('href', '/admin');
    // rappel rôles : inviter son équipe, le staff voit moins
    expect(screen.getByText(/Invitez votre équipe/)).toBeInTheDocument();
    expect(screen.getByText(/ne voit ni les frais Palova ni ce guide/)).toBeInTheDocument();
  });

  // Les deux champs sont indépendants : renoncer à l'annuaire n'empêche pas de publier son
  // site — le club reste joignable à son adresse, il n'est simplement pas référencé.
  it('décocher l’annuaire → listedInDirectory: false, mais le site est publié quand même', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue({ ...club, listedInDirectory: false });
    wrap(<StepLaunch club={club} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={jest.fn()} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /annuaire/i }));
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    await waitFor(() => expect(api.adminUpdateClub).toHaveBeenCalledWith('c1', { sitePublished: true, listedInDirectory: false }, 't'));
  });

  it('copier l’URL du club', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(club);
    wrap(<StepLaunch club={club} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={jest.fn()} />);
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    await screen.findAllByText('padel-riviera.palova.fr');
    fireEvent.click(screen.getByText(/Copier/));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('padel-riviera')));
    expect(await screen.findByText(/Copié/)).toBeInTheDocument();
  });

  // Régression 2026-08-03 : l'écran annonçait « en ligne » alors que `listClubs` filtre sur
  // LEGAL_SOCLE_WHERE — un club neuf n'a que son `siret` et n'est donc dans aucun annuaire.
  it('socle légal incomplet → prévient avant le clic, puis nomme le non-référencement au final', async () => {
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(club);
    wrap(<StepLaunch club={club} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={jest.fn()} />);
    expect(screen.getByText(/Cocher cette case ne suffit pas encore/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    expect(await screen.findByText(/n’apparaît ni dans l’annuaire Palova ni dans le calendrier national/)).toBeInTheDocument();
    expect(screen.getByText(/Compléter mes informations légales/).closest('a')).toHaveAttribute('href', '/admin/pages');
  });

  it('socle légal complet → aucune réserve, ni avant ni après le clic', async () => {
    const legal = {
      ...club, legalEntityName: 'Padel Riviera SAS', legalForm: 'SAS', siret: '12345678900012',
      legalRepresentative: 'Cam Rey', legalEmail: 'contact@padel-riviera.fr', legalPhone: '0102030405',
    } as unknown as ClubAdminDetail;
    (api.adminUpdateClub as jest.Mock).mockResolvedValue(legal);
    wrap(<StepLaunch club={legal} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={jest.fn()} />);
    expect(screen.queryByText(/Cocher cette case ne suffit pas encore/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    await screen.findByText(/en ligne\./);
    expect(screen.queryByText(/Compléter mes informations légales/)).not.toBeInTheDocument();
  });

  it('échec API de la mise en ligne → message, on reste sur le formulaire', async () => {
    (api.adminUpdateClub as jest.Mock).mockRejectedValue(new Error('boom'));
    const onFinished = jest.fn();
    wrap(<StepLaunch club={club} preview={preview} clubId="c1" token="t" onPatched={jest.fn()} onFinished={onFinished} />);
    fireEvent.click(screen.getByText(/Mettre mon club en ligne/));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onFinished).not.toHaveBeenCalled();
    expect(screen.getByText(/Mettre mon club en ligne/)).toBeInTheDocument(); // toujours phase form
  });
});
