import { render, screen } from '@testing-library/react';
import { ParticipantsGrid } from '../../../components/events/ParticipantsGrid';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { EventParticipant } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {},
}));

const reg = (id: string, status: 'CONFIRMED' | 'WAITLISTED', avatarUrl: string | null = null): EventParticipant =>
  ({ id, status, userId: `u-${id}`, user: { firstName: 'Léa', lastName: 'Martin', avatarUrl } });

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('ParticipantsGrid', () => {
  it('chargement puis liste vide', () => {
    wrap(<ParticipantsGrid participants={null} />);
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
    wrap(<ParticipantsGrid participants={[]} />);
    expect(screen.getByText(/Aucun inscrit/)).toBeInTheDocument();
  });

  it('sections avec compteurs et positions d attente', () => {
    wrap(<ParticipantsGrid participants={[reg('r1', 'CONFIRMED'), reg('r2', 'WAITLISTED'), reg('r3', 'WAITLISTED')]} />);
    expect(screen.getByText('Confirmés (1)')).toBeInTheDocument();
    expect(screen.getByText("Liste d'attente (2)")).toBeInTheDocument();
    expect(screen.getByText('Attente · n°1')).toBeInTheDocument();
    expect(screen.getByText('Attente · n°2')).toBeInTheDocument();
  });

  // Le nom d'un inscrit ne doit JAMAIS être tronqué : c'est l'information que le
  // joueur vient chercher sur cette grille. On aligne le comportement sur TeamsGrid
  // (tournoi), où le nom passe simplement à la ligne.
  it('nom long : passe à la ligne, jamais d ellipsis', () => {
    const long: EventParticipant = {
      id: 'r1', status: 'CONFIRMED',
      user: { firstName: 'Jean-Christophe', lastName: 'de la Villardière', avatarUrl: null },
    };
    wrap(<ParticipantsGrid participants={[long]} />);
    const name = screen.getByTestId('participant-name-r1');
    expect(name).toHaveTextContent('Jean-Christophe de la Villardière');
    expect(name.style.textOverflow).toBe('');
    expect(name.style.whiteSpace).toBe('');
    expect(name.style.overflow).toBe('');
  });

  it('le nom d un inscrit est un lien vers son profil quand userId est fourni', () => {
    wrap(<ParticipantsGrid participants={[reg('r1', 'CONFIRMED')]} />);
    expect(screen.getByRole('link', { name: /Léa Martin/ })).toHaveAttribute('href', '/joueurs/u-r1');
  });

  it('sans userId (payload plus ancien) : nom en texte simple, pas de lien', () => {
    const noId: EventParticipant = { id: 'r1', status: 'CONFIRMED', user: { firstName: 'Léa', lastName: 'Martin', avatarUrl: null } };
    wrap(<ParticipantsGrid participants={[noId]} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByTestId('participant-name-r1')).toHaveTextContent('Léa Martin');
  });

  it('photo si avatarUrl, initiales sinon, et badge « Vous »', () => {
    wrap(<ParticipantsGrid participants={[reg('r1', 'CONFIRMED', '/uploads/avatars/l.jpg'), reg('r2', 'CONFIRMED')]} myRegId="r2" />);
    expect(screen.getByAltText('Léa Martin')).toHaveAttribute('src', '/uploads/avatars/l.jpg');
    expect(screen.getByText('LM')).toBeInTheDocument();
    expect(screen.getByText('Vous')).toBeInTheDocument();
    expect(screen.getByTestId('participant-r2').style.boxShadow).not.toBe(screen.getByTestId('participant-r1').style.boxShadow);
  });
});
