import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import NewClubByPlatform from '../app/superadmin/clubs/new/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

const platformCreateClub = jest.fn();
const platformLookupOwner = jest.fn();
// Le sport se CHOISIT dans le catalogue depuis le 2026-08-22 (le champ était libre, et le
// serveur ignorait en silence une clé inconnue : un club naissait sans aucun sport).
const platformListSports = jest.fn();
jest.mock('../lib/api', () => ({
  api: {
    platformCreateClub: (...a: unknown[]) => platformCreateClub(...a),
    platformLookupOwner: (...a: unknown[]) => platformLookupOwner(...a),
    platformListSports: (...a: unknown[]) => platformListSports(...a),
  },
}));
jest.mock('../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok' }) }));

function renderPage() {
  return render(<ThemeProvider><NewClubByPlatform /></ThemeProvider>);
}

function fillRequired() {
  fireEvent.change(screen.getByLabelText(/Nom du club/i), { target: { value: 'X' } });
  fireEvent.change(screen.getByLabelText(/Pr[ée]nom/i), { target: { value: 'A' } });
  fireEvent.change(screen.getByLabelText(/^Nom$/i), { target: { value: 'B' } });
  fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'a@b.fr' } });
  fireEvent.change(screen.getByLabelText(/^Mot de passe/i), { target: { value: 'password123' } });
}

beforeEach(() => {
  jest.clearAllMocks();
  platformListSports.mockResolvedValue([
    { id: 's1', key: 'padel',  name: 'Padel',  icon: '🎾', published: true },
    { id: 's2', key: 'tennis', name: 'Tennis', icon: '🎾', published: true },
    { id: 's3', key: 'caché',  name: 'Caché',  icon: null, published: false },
  ]);
});

it('ne propose que les sports PUBLIÉS du catalogue', async () => {
  renderPage();
  const select = await screen.findByLabelText(/Sport principal/i);
  await waitFor(() => expect(select).toHaveDisplayValue(/Padel/));
  expect(screen.getByRole('option', { name: /Tennis/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /Caché/ })).not.toBeInTheDocument();
});

it('transmet le sport choisi (tennis)', async () => {
  platformCreateClub.mockResolvedValue({ club: { id: 'c', slug: 's', name: 'X' }, owner: { id: 'o', email: 'e' } });
  renderPage();
  const select = await screen.findByLabelText(/Sport principal/i);
  await waitFor(() => expect(screen.getByRole('option', { name: /Tennis/ })).toBeInTheDocument());
  fireEvent.change(select, { target: { value: 'tennis' } });
  fillRequired();
  fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
  await waitFor(() => expect(platformCreateClub).toHaveBeenCalledWith(
    expect.objectContaining({ club: expect.objectContaining({ sportKey: 'tennis' }) }), expect.anything()));
});

it('transmet un SIRET optionnel si saisi', async () => {
  platformCreateClub.mockResolvedValue({ club: { id: 'c', slug: 's', name: 'X' }, owner: { id: 'o', email: 'e' } });
  renderPage();
  fillRequired();
  fireEvent.change(screen.getByLabelText(/SIRET/i), { target: { value: '44306184100047' } });
  fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
  await waitFor(() => expect(platformCreateClub).toHaveBeenCalledWith(
    expect.objectContaining({ club: expect.objectContaining({ siret: '44306184100047' }) }), expect.anything()));
});

it('sans SIRET saisi, ne transmet pas de siret', async () => {
  platformCreateClub.mockResolvedValue({ club: { id: 'c', slug: 's', name: 'X' }, owner: { id: 'o', email: 'e' } });
  renderPage();
  fillRequired();
  fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
  await waitFor(() => expect(platformCreateClub).toHaveBeenCalledWith(
    expect.objectContaining({ club: expect.objectContaining({ siret: undefined }) }), expect.anything()));
});

// Miroir de createClubWithOwner (backend) : un mot de passe < 8 caractères passait ici et
// retombait sur le message combiné « Champs manquants ou mot de passe trop court », qui ne dit
// pas LEQUEL des deux corriger — et sans appeler le serveur en vain.
it('mot de passe trop court : message précis, aucun appel API', async () => {
  renderPage();
  fillRequired();
  fireEvent.change(screen.getByLabelText(/^Mot de passe/i), { target: { value: 'court12' } });
  fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
  expect(await screen.findByText('Le mot de passe du gérant doit faire au moins 8 caractères.')).toBeInTheDocument();
  expect(platformCreateClub).not.toHaveBeenCalled();
});

it('SIRET_INVALID affiche un message dédié', async () => {
  platformCreateClub.mockRejectedValue(new Error('SIRET_INVALID'));
  renderPage();
  fillRequired();
  fireEvent.change(screen.getByLabelText(/SIRET/i), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
  expect(await screen.findByText(/SIRET invalide/)).toBeInTheDocument();
});

// Le trou bouché : un gérant pilote est très souvent DÉJÀ joueur sur Palova, et son adresse
// butait sur EMAIL_TAKEN — plus aucune surface ne pouvait lui donner son club.
describe('gérant déjà titulaire d un compte Palova', () => {
  const found = { found: true, id: 'u-joueur', firstName: 'Camille', lastName: 'Roux' };

  function typeEmail(value: string) {
    const input = screen.getByLabelText(/Email/i);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }

  it('annonce de QUI est le compte trouvé — sans ce nom, une faute de frappe donnerait le club à un homonyme', async () => {
    platformLookupOwner.mockResolvedValue(found);
    renderPage();
    typeEmail('camille@x.fr');
    expect(await screen.findByText(/Camille Roux/)).toBeInTheDocument();
  });

  it('bascule en rattachement : ni mot de passe ni identité à saisir', async () => {
    platformLookupOwner.mockResolvedValue(found);
    renderPage();
    typeEmail('camille@x.fr');
    await screen.findByText(/Camille Roux/);
    expect(screen.queryByLabelText(/^Mot de passe/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pr[ée]nom/i)).not.toBeInTheDocument();
  });

  it('envoie attachExisting, sans mot de passe', async () => {
    platformLookupOwner.mockResolvedValue(found);
    platformCreateClub.mockResolvedValue({ club: { id: 'c', slug: 's', name: 'X' }, owner: { id: 'o', email: 'e' } });
    renderPage();
    fireEvent.change(screen.getByLabelText(/Nom du club/i), { target: { value: 'X' } });
    typeEmail('camille@x.fr');
    await screen.findByText(/Camille Roux/);
    fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));

    await waitFor(() => expect(platformCreateClub).toHaveBeenCalled());
    expect(platformCreateClub.mock.calls[0][0].owner).toEqual({ email: 'camille@x.fr', attachExisting: true });
  });

  it('corriger l adresse ressort du rattachement et redemande la saisie du gérant', async () => {
    platformLookupOwner.mockResolvedValue(found);
    renderPage();
    typeEmail('camille@x.fr');
    await screen.findByText(/Camille Roux/);

    platformLookupOwner.mockResolvedValue({ found: false });
    typeEmail('camille@y.fr');
    await waitFor(() => expect(screen.queryByText(/Camille Roux/)).not.toBeInTheDocument());
    expect(screen.getByLabelText(/^Mot de passe/i)).toBeInTheDocument();
  });

  // Une adresse libre ne doit rien changer : le formulaire reste celui d'une création de compte.
  it('adresse inconnue : le formulaire ne bouge pas', async () => {
    platformLookupOwner.mockResolvedValue({ found: false });
    renderPage();
    typeEmail('nouveau@x.fr');
    await waitFor(() => expect(platformLookupOwner).toHaveBeenCalled());
    expect(screen.getByLabelText(/^Mot de passe/i)).toBeInTheDocument();
  });

  // La vérification est un confort, pas une garantie : le serveur reste seul juge (EMAIL_TAKEN
  // ou OWNER_NOT_FOUND). Une panne de la sonde ne doit pas bloquer la création.
  it('une sonde en échec laisse le formulaire utilisable', async () => {
    platformLookupOwner.mockRejectedValue(new Error('réseau'));
    renderPage();
    typeEmail('camille@x.fr');
    await waitFor(() => expect(platformLookupOwner).toHaveBeenCalled());
    expect(screen.getByLabelText(/^Mot de passe/i)).toBeInTheDocument();
  });

  it('OWNER_NOT_FOUND affiche un message dédié', async () => {
    platformLookupOwner.mockResolvedValue({ found: false });
    platformCreateClub.mockRejectedValue(new Error('OWNER_NOT_FOUND'));
    renderPage();
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: /cr[ée]er/i }));
    expect(await screen.findByText(/aucun compte/i)).toBeInTheDocument();
  });
});
