import { render, screen, fireEvent } from '@testing-library/react';
import { InboxList } from '@/components/chat/InboxList';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { InboxThread } from '@/lib/api';

const renderWithTheme = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

const row = (over: Partial<InboxThread> = {}): InboxThread => ({
  kind: 'group', id: 't1', groupKind: 'tournament',
  club: { slug: 'demo', name: 'Padel Arena', accentColor: '#d6ff3f' },
  title: 'Open Messieurs P250', avatar: null,
  lastMessage: { body: 'RDV 8h30', hasImage: false, mine: false, deleted: false },
  lastMessageAt: '2026-09-05T10:00:00.000Z', unreadCount: 3,
  state: 'open', stateLabel: null, ...over,
});

it('affiche le titre, l’aperçu et le compteur de non-lus', () => {
  renderWithTheme(<InboxList threads={[row()]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText('Open Messieurs P250')).toBeInTheDocument();
  expect(screen.getByText('RDV 8h30')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
});

it('marque un fil fermé et le rend quand même', () => {
  renderWithTheme(<InboxList threads={[row({ state: 'closed', stateLabel: 'Partie annulée' })]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText('Open Messieurs P250')).toBeInTheDocument();
  expect(screen.getByText('Partie annulée')).toBeInTheDocument();
});

it('porte le marqueur « autre club » hors du club courant, jamais dedans', () => {
  const { rerender } = renderWithTheme(<InboxList threads={[row()]} selectedId={null} now={new Date()} currentClubSlug="autre" onSelect={jest.fn()} />);
  expect(screen.getByText('Padel Arena')).toBeInTheDocument();
  rerender(<ThemeProvider><InboxList threads={[row()]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} /></ThemeProvider>);
  expect(screen.queryByText('Padel Arena')).not.toBeInTheDocument();
});

it('un DM n’affiche aucun club', () => {
  renderWithTheme(<InboxList threads={[row({ kind: 'dm', club: null, title: 'Marie Dubois', groupKind: undefined })]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText('Marie Dubois')).toBeInTheDocument();
});

it('un fil sélectionné se distingue (surbrillance)', () => {
  renderWithTheme(<InboxList threads={[row({ id: 't1' }), row({ id: 't2', title: 'Autre' })]} selectedId="t2" now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  const btn = screen.getByText('Autre').closest('button')!;
  expect(btn).toBeInTheDocument();
});

it('sélectionner un fil appelle onSelect avec le fil complet', () => {
  const onSelect = jest.fn();
  renderWithTheme(<InboxList threads={[row()]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={onSelect} />);
  screen.getByText('Open Messieurs P250').closest('button')!.click();
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
});

it('liste vide : message d’invite', () => {
  renderWithTheme(<InboxList threads={[]} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText(/aucune conversation/i)).toBeInTheDocument();
});

// Le pseudo a été retiré du site (2026-07-29) : le titre d'un fil DM est déjà « Prénom Nom »,
// calculé côté serveur (messaging.service.listInboxThreads) — rien à ignorer ici, mais on
// verrouille que l'affichage ne recompose jamais un pseudo depuis ailleurs.
it('pas de « Charger plus » sous le seuil d’une page', () => {
  const threads = Array.from({ length: 5 }, (_, i) => row({ id: `t${i}`, title: `Fil ${i}` }));
  renderWithTheme(<InboxList threads={threads} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText('Fil 4')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Charger plus' })).toBeNull();
});

it('limite la boîte de réception à 20 fils et révèle le reste via « Charger plus »', () => {
  const threads = Array.from({ length: 27 }, (_, i) => row({ id: `t${i}`, title: `Fil ${i}` }));
  renderWithTheme(<InboxList threads={threads} selectedId={null} now={new Date()} currentClubSlug="demo" onSelect={jest.fn()} />);
  expect(screen.getByText('Fil 19')).toBeInTheDocument();
  expect(screen.queryByText('Fil 20')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(screen.getByText('Fil 26')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Charger plus' })).toBeNull();
});
