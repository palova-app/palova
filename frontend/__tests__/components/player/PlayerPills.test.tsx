import { render, screen, fireEvent } from '@testing-library/react';
import { PlayerPills, PlayerPillData } from '../../../components/player/PlayerPills';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/api', () => ({ assetUrl: (p: string | null) => p }));

const players: PlayerPillData[] = [
  { userId: 'u-org',  firstName: 'Org',  lastName: 'A',       avatarUrl: null, isOrganizer: true,  participantId: 'p1' },
  { userId: 'u-emma', firstName: 'Emma', lastName: 'Bernard', avatarUrl: null, isOrganizer: false, participantId: 'p2' },
];
const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('PlayerPills', () => {
  it('affiche les joueurs, le badge orga et les cases « Place libre »', () => {
    wrap(<PlayerPills players={players} spotsLeft={2} />);
    expect(screen.getByText('Org A')).toBeInTheDocument();
    expect(screen.getByText('Emma Bernard')).toBeInTheDocument();
    expect(screen.getByText('orga')).toBeInTheDocument();
    expect(screen.getAllByText('Place libre')).toHaveLength(2);
  });

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
  // encore — pour verrouiller qu'il n'est plus jamais préféré au nom.
  it('affiche le nom même quand le payload porte un pseudo', () => {
    wrap(<PlayerPills players={[{ ...players[1], pseudo: 'padlo' }]} />);
    expect(screen.getByText('Emma Bernard')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
  });

  it('n affiche aucun × sans onRemove', () => {
    wrap(<PlayerPills players={players} />);
    expect(screen.queryByLabelText('Retirer Emma Bernard')).not.toBeInTheDocument();
  });

  it('affiche le × uniquement pour les joueurs retirables et appelle onRemove', () => {
    const onRemove = jest.fn();
    wrap(<PlayerPills players={players} onRemove={onRemove} canRemove={(p) => !p.isOrganizer} />);
    expect(screen.queryByLabelText('Retirer Org A')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Retirer Emma Bernard'));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ participantId: 'p2', userId: 'u-emma' }));
  });

  it('désactive le × quand busy', () => {
    wrap(<PlayerPills players={players} onRemove={jest.fn()} canRemove={() => true} busy />);
    expect(screen.getByLabelText('Retirer Emma Bernard')).toBeDisabled();
  });

  it('remplace la première place libre par firstSpotSlot', () => {
    wrap(<PlayerPills players={players} spotsLeft={2} firstSpotSlot={<button>Ajouter</button>} />);
    expect(screen.getByText('Ajouter')).toBeInTheDocument();
    expect(screen.getAllByText('Place libre')).toHaveLength(1);
  });

  it('affiche la pastille de niveau quand level est présent', () => {
    render(<ThemeProvider><PlayerPills players={[
      { userId: 'u1', firstName: 'A', lastName: 'A', level: { level: 4.2, tier: 'Intermédiaire', isProvisional: false, reliability: 92 } },
    ]} /></ThemeProvider>);
    expect(screen.getByText('4.2')).toBeInTheDocument();
  });

  it('pas de pastille sans level', () => {
    render(<ThemeProvider><PlayerPills players={[
      { userId: 'u2', firstName: 'B', lastName: 'B' },
    ]} /></ThemeProvider>);
    expect(screen.queryByText(/^\d\.\d$/)).toBeNull();
  });

  // Même règle que le mini-terrain : le nom mène à la fiche du joueur.
  it('profileLinks : le nom d’un autre joueur est un lien vers sa fiche', () => {
    wrap(<PlayerPills players={players} profileLinks viewerUserId="u-org" />);
    expect(screen.getByRole('link', { name: 'Emma Bernard' })).toHaveAttribute('href', '/joueurs/u-emma');
    // Son propre nom n'est pas un lien.
    expect(screen.queryByRole('link', { name: 'Org A' })).not.toBeInTheDocument();
  });

  // ⚠️ Sans opt-in, aucun lien : la rangée est parfois rendue DANS une carte-lien (entrée
  // d'un autre club, AgendaBillet href) — une ancre dans une ancre est un markup invalide.
  it('sans profileLinks : aucun nom n’est un lien', () => {
    wrap(<PlayerPills players={players} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('Emma Bernard')).toBeInTheDocument();
  });
});
