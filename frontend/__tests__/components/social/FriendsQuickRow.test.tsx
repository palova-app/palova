import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FriendsQuickRow } from '@/components/social/FriendsQuickRow';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: { accent: '#06c', onAccent: '#fff', surface: '#fff', surface2: '#eee', line: '#ccc', text: '#111', textMute: '#666', fontUI: 'sans-serif' } }) }));
jest.mock('@/lib/hooks/useLevelSystem', () => ({ useLevelSystemEnabled: () => true }));
const listClubFriends = jest.fn();
jest.mock('@/lib/api', () => ({ assetUrl: (p: string | null) => p, api: { listClubFriends: (...a: unknown[]) => listClubFriends(...a) } }));

describe('FriendsQuickRow', () => {
  beforeEach(() => { listClubFriends.mockReset(); });

  // Pseudo retiré du site le 2026-07-29 : le payload le porte encore, la chip compacte
  // affiche toujours le PRÉNOM seul, et le filtre `query` ne matche plus le pseudo.
  it('ignore le pseudo du payload : chip au prénom seul, pas trouvable par pseudo', async () => {
    listClubFriends.mockResolvedValue([{ id: 'u2', firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo', avatarUrl: null, mutual: true }]);
    const { container, rerender } = render(<FriendsQuickRow slug="demo" token="t" excludeIds={[]} onPick={jest.fn()} />);
    expect(await screen.findByText('Jean')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
    rerender(<FriendsQuickRow slug="demo" token="t" excludeIds={[]} query="padlo" onPick={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('liste les amis du club et déclenche onPick au clic', async () => {
    listClubFriends.mockResolvedValue([{ id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, level: null, mutual: true }]);
    const onPick = jest.fn();
    render(<FriendsQuickRow slug="demo" token="t" excludeIds={[]} onPick={onPick} />);
    const chip = await screen.findByRole('button', { name: /léa/i });
    fireEvent.click(chip);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'u2' }));
  });

  it('masque les amis déjà ajoutés (excludeIds) et ne rend rien si vide', async () => {
    listClubFriends.mockResolvedValue([{ id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, level: null, mutual: true }]);
    const { container } = render(<FriendsQuickRow slug="demo" token="t" excludeIds={['u2']} onPick={jest.fn()} />);
    await waitFor(() => expect(listClubFriends).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement(); // tous filtrés → rien
  });

  it("rend la rangée en avatars : prénom sous l'avatar, défilement sans barre (.sp-scroll-x)", async () => {
    listClubFriends.mockResolvedValue([
      { id: 'u2', firstName: 'Léa', lastName: 'M', avatarUrl: null, level: null, mutual: true },
    ]);
    const { container } = render(<FriendsQuickRow slug="demo" token="t" excludeIds={[]} onPick={jest.fn()} />);
    await screen.findByRole('button', { name: /léa/i });
    expect(container.querySelector('.sp-scroll-x')).toBeInTheDocument();
  });
});
