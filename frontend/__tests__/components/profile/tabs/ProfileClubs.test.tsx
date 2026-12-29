import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfileClubs } from '../../../../components/profile/tabs/ProfileClubs';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';

jest.mock('../../../../lib/api', () => ({
  api: {
    leaveClub: jest.fn(),
    setClubFavorite: jest.fn(),
  },
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../../lib/api') as { api: Record<string, jest.Mock> };

// Contexte club pilotable : le bouton « Trouver un club » de l'état vide est une porte vers
// l'annuaire de la plateforme, donc soumis au mur du club (cf. lib/access/platformDoors.ts).
let clubCtx: { slug: string | null; club: { showPlatformLinks?: boolean } | null } = { slug: null, club: null };
jest.mock('../../../../lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));
afterEach(() => { clubCtx = { slug: null, club: null }; });

const MEMBERSHIP_PARIS = {
  clubId: 'c1', slug: 'paris', isSubscriber: true, status: 'ACTIVE', isFavorite: false,
  club: { id: 'c1', slug: 'paris', name: 'Padel Paris', city: 'Paris', accentColor: '#5e93da' },
};
const MEMBERSHIP_LYON = {
  clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false,
  club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', city: 'Lyon', accentColor: '#ff6b6b' },
};

function wrap(props: Partial<React.ComponentProps<typeof ProfileClubs>> = {}) {
  const onLeft = jest.fn();
  render(
    <ThemeProvider>
      <ProfileClubs memberships={[MEMBERSHIP_PARIS] as any} managedClubs={[]} token="tok" onLeft={onLeft} {...props} />
    </ThemeProvider>,
  );
  return { onLeft };
}

describe('ProfileClubs', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  // On arrive presque toujours ici en venant de quitter son dernier club : sans issue, la page
  // est un cul-de-sac (c'est ce que proposait l'ancienne rangée « Mes clubs » de l'accueil).
  it('état vide sans adhésion : la phrase ET une sortie vers l’annuaire', () => {
    wrap({ memberships: [] });
    expect(screen.getByText('Vous n’êtes membre d’aucun club pour l’instant.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trouver un club' })).toHaveAttribute('href', expect.stringContaining('#clubs'));
  });

  // Un club qui a bloqué le joueur ne doit pas lui offrir « Quitter » : la ligne supprimée, sa
  // prochaine réservation en recrée une ACTIVE — il effacerait son propre blocage.
  it('adhésion BLOCKED : club non listé, donc aucun bouton Quitter', () => {
    wrap({ memberships: [MEMBERSHIP_PARIS, { ...MEMBERSHIP_LYON, status: 'BLOCKED' }] as any });
    expect(screen.getByText('Padel Paris')).toBeInTheDocument();
    expect(screen.queryByText('Padel Lyon')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitter Padel Lyon' })).not.toBeInTheDocument();
  });

  it('seule adhésion BLOCKED : état vide (et sa sortie), pas une liste vide muette', () => {
    wrap({ memberships: [{ ...MEMBERSHIP_PARIS, status: 'BLOCKED' }] as any });
    expect(screen.getByText('Vous n’êtes membre d’aucun club pour l’instant.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trouver un club' })).toBeInTheDocument();
  });

  it('affiche chaque club avec sa ville et le chip Abonné (un seul des deux ici)', () => {
    wrap({ memberships: [MEMBERSHIP_PARIS, MEMBERSHIP_LYON] as any });
    expect(screen.getByText('Padel Paris')).toBeInTheDocument();
    expect(screen.getByText('Paris')).toBeInTheDocument();
    expect(screen.getAllByText('Abonné')).toHaveLength(1); // seul Paris est abonné
    expect(screen.getByText('Padel Lyon')).toBeInTheDocument();
  });

  it('bouton Quitter désactivé + texte explicatif pour un club où le joueur a un rôle staff', () => {
    wrap({
      memberships: [MEMBERSHIP_PARIS] as any,
      managedClubs: [{ clubId: 'c1', slug: 'paris', name: 'Padel Paris', role: 'OWNER', accentColor: '#5e93da' }],
    });
    expect(screen.getByRole('button', { name: 'Quitter Padel Paris' })).toBeDisabled();
    expect(screen.getByText('Vous êtes gérant de ce club · retirez votre rôle avant de le quitter.')).toBeInTheDocument();
  });

  it('quitter : confirme puis appelle leaveClub, retire la ligne au succès', async () => {
    api.leaveClub.mockResolvedValue({ ok: true });
    const { onLeft } = wrap({ memberships: [MEMBERSHIP_PARIS, MEMBERSHIP_LYON] as any });

    fireEvent.click(screen.getByRole('button', { name: 'Quitter Padel Paris' }));
    expect(await screen.findByText('Quitter Padel Paris ?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter le club' }));

    await waitFor(() => expect(api.leaveClub).toHaveBeenCalledWith('c1', 'tok'));
    expect(onLeft).toHaveBeenCalledWith('c1');
  });

  it('quitter : échec affiche un message inline sous la ligne concernée, sans retirer la ligne', async () => {
    api.leaveClub.mockRejectedValue(new Error('MEMBER_IS_STAFF'));
    const { onLeft } = wrap({ memberships: [MEMBERSHIP_PARIS] as any });

    fireEvent.click(screen.getByRole('button', { name: 'Quitter Padel Paris' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Quitter le club' }));

    expect(await screen.findByText('Vous êtes gérant de ce club · retirez votre rôle avant de le quitter.')).toBeInTheDocument();
    expect(onLeft).not.toHaveBeenCalled();
  });

  it('annuler ferme la confirmation sans appeler leaveClub', async () => {
    wrap({ memberships: [MEMBERSHIP_PARIS] as any });
    fireEvent.click(screen.getByRole('button', { name: 'Quitter Padel Paris' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Quitter Padel Paris ?')).not.toBeInTheDocument();
    expect(api.leaveClub).not.toHaveBeenCalled();
  });
});

describe('mur « Palova sur votre site » ferme', () => {
  it('l\u2019etat vide garde sa phrase mais perd la sortie vers l\u2019annuaire', () => {
    clubCtx = { slug: 'paris', club: { showPlatformLinks: false } };
    wrap({ memberships: [] });
    expect(screen.getByText('Vous n\u2019\u00eates membre d\u2019aucun club pour l\u2019instant.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Trouver un club' })).not.toBeInTheDocument();
  });

  it('mur ouvert : la sortie est la', () => {
    clubCtx = { slug: 'paris', club: { showPlatformLinks: true } };
    wrap({ memberships: [] });
    expect(screen.getByRole('link', { name: 'Trouver un club' })).toBeInTheDocument();
  });
});
