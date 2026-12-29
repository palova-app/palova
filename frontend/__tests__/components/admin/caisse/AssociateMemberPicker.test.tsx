import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AssociateMemberPicker } from '../../../../components/admin/caisse/AssociateMemberPicker';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { api } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({
  api: {
    searchClubMembers: jest.fn().mockResolvedValue([]),
  },
  assetUrl: (u: string | null) => u,
}));

const member = (over: Record<string, unknown> = {}) => ({
  id: 'mb', userId: 'u1', firstName: 'Léa', lastName: 'Roy', email: 'l@x.fr', phone: null,
  isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, ...over,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any;

const renderPicker = (props: Record<string, unknown> = {}) => render(
  <ThemeProvider>
    <AssociateMemberPicker slug="padel-arena-paris" token="tok" excludeIds={[]} members={[]}
      onSelect={jest.fn()} onCancel={jest.fn()} onCreate={jest.fn()} {...props} />
  </ThemeProvider>,
);

beforeEach(() => { jest.clearAllMocks(); (api.searchClubMembers as jest.Mock).mockResolvedValue([]); });

it('affiche l\'annuaire (avatars + niveau) SANS la rangée « Favoris ★ »', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u2', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  renderPicker();
  expect(await screen.findByText('Nora Kaci')).toBeInTheDocument();
  expect(screen.queryByText('Favoris ★')).not.toBeInTheDocument();
});

it('exclut les joueurs déjà présents', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u2', firstName: 'Nora', lastName: 'Kaci', level: null },
    { id: 'u3', firstName: 'Max', lastName: 'Bo', level: null },
  ]);
  renderPicker({ excludeIds: ['u3'] });
  expect(await screen.findByText('Nora Kaci')).toBeInTheDocument();
  expect(screen.queryByText('Max Bo')).not.toBeInTheDocument();
});

it('choisir un membre appelle onSelect avec son userId', async () => {
  (api.searchClubMembers as jest.Mock).mockResolvedValueOnce([
    { id: 'u2', firstName: 'Nora', lastName: 'Kaci', level: null },
  ]);
  const onSelect = jest.fn();
  renderPicker({ onSelect });
  fireEvent.click(await screen.findByRole('button', { name: /Nora Kaci/ }));
  expect(onSelect).toHaveBeenCalledWith('u2');
});

it('repli sur la liste locale des membres actifs si l\'annuaire échoue', async () => {
  (api.searchClubMembers as jest.Mock).mockRejectedValueOnce(new Error('MEMBERSHIP_REQUIRED'));
  renderPicker({ members: [member({ userId: 'u1', firstName: 'Léa', lastName: 'Roy' }), member({ userId: 'u4', firstName: 'Ali', lastName: 'Ben', status: 'BLOCKED' })] });
  expect(await screen.findByText('Léa Roy')).toBeInTheDocument();
  expect(screen.queryByText('Ali Ben')).not.toBeInTheDocument();   // bloqué → masqué
});

it('« + Créer un joueur » ouvre le formulaire et appelle onCreate', async () => {
  const onCreate = jest.fn().mockResolvedValue({ tempPassword: 'abc', existed: false });
  renderPicker({ onCreate });
  fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
  fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Jo' } });
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Doe' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jo@x.fr' } });
  fireEvent.click(screen.getByRole('button', { name: /Créer le joueur/ }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Jo', lastName: 'Doe', email: 'jo@x.fr' })));
});

// ⚠️ Le sexe manquait au formulaire : le joueur créé au comptoir naissait `sex: null` et se
// voyait refuser l'entrée d'une partie Féminine ou Mixte (`SEX_REQUIRED`), sans que rien à
// l'écran ne l'explique — et le sexe ne se rattrapait que dans la fiche membre.
it('le formulaire de création porte le sexe et le transmet', async () => {
  const onCreate = jest.fn().mockResolvedValue({ tempPassword: 'abc', existed: false });
  renderPicker({ onCreate });
  fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
  fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Léa' } });
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Roy' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'l@x.fr' } });
  fireEvent.click(screen.getByRole('button', { name: 'Femme' }));
  fireEvent.click(screen.getByRole('button', { name: /Créer le joueur/ }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ sex: 'FEMALE' })));
});

// ⚠️ Non renseigné = champ ABSENT, jamais `null` : le serveur ne comble un trou que sur une
// valeur reçue, et un compte déjà existant ne doit rien se faire réécrire.
it('sexe non renseigné : la clé n’est pas envoyée', async () => {
  const onCreate = jest.fn().mockResolvedValue({ tempPassword: 'abc', existed: false });
  renderPicker({ onCreate });
  fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
  fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Jo' } });
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Doe' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jo@x.fr' } });
  fireEvent.click(screen.getByRole('button', { name: /Créer le joueur/ }));
  await waitFor(() => expect(onCreate).toHaveBeenCalled());
  expect(onCreate.mock.calls[0][0]).not.toHaveProperty('sex');
});

// ⚠️ En CALQUE comme le site joueur (décision du 2026-09-01), plus un encart dans la tuile.
it('le sélecteur est une feuille modale, fermée par ✕ et par Échap', () => {
  const onCancel = jest.fn();
  renderPicker({ onCancel });
  expect(screen.getByRole('dialog', { name: 'Associer un membre' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  expect(onCancel).toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onCancel).toHaveBeenCalledTimes(2);
});
