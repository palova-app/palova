import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { PlayerMatchHistoryList } from '@/components/player/PlayerMatchHistoryList';
import type { PlayerMatchSummary } from '@/lib/api';

const MATCH: PlayerMatchSummary = {
  matchId: 'm1', status: 'CONFIRMED', sets: [[6, 3], [4, 6]], playedAt: '2026-07-12T18:00:00.000Z', winningTeam: 1, myTeam: 1,
  levelDelta: 0.06,
  players: [
    { userId: 'u2', team: 1, firstName: 'Karim', lastName: 'Bennali', pseudo: null, isMe: true, level: 4.2 },
    { userId: 'u3', team: 2, firstName: 'Léa', lastName: 'Girard', pseudo: 'LeaG', isMe: false, level: 5.1 },
  ],
};

function renderList(props: Partial<Parameters<typeof PlayerMatchHistoryList>[0]> = {}) {
  return render(
    <ThemeProvider>
      <PlayerMatchHistoryList matches={[]} hasMore={false} onLoadMore={jest.fn()} loadingMore={false} {...props} />
    </ThemeProvider>,
  );
}

describe('PlayerMatchHistoryList', () => {
  it('affiche un message neutre sans match', () => {
    renderList();
    expect(screen.getByText(/Aucun match confirmé/)).toBeInTheDocument();
  });

  it('affiche « Gagné » quand winningTeam === myTeam', () => {
    renderList({ matches: [MATCH] });
    expect(screen.getByText('Gagné')).toBeInTheDocument();
  });

  // Le score est un TABLEAU : une ligne par équipe, une colonne par manche. C'est aussi le
  // seul endroit où l'on vérifie que les manches ne sont pas servies à l'envers.
  it('range le score par équipe et par manche, sans les intervertir', () => {
    renderList({ matches: [MATCH] });
    // sets = [[6, 3], [4, 6]] → équipe 1 (celle du sujet) : 6 puis 4 ; équipe 2 : 3 puis 6.
    // Chaque rangée porte ses manches en aria-label, seul moyen de les distinguer sans
    // ambiguïté (les chiffres nus se répètent d'une équipe à l'autre).
    expect(screen.getByLabelText('Manches : 6, 4')).toBeInTheDocument();
    expect(screen.getByLabelText('Manches : 3, 6')).toBeInTheDocument();
  });

  // ⚠️ Le niveau affiché est celui du joueur AU MOMENT du match (`ratingBefore`), pas son
  // niveau d'aujourd'hui : c'est ce qui rend un vieux score interprétable.
  it('affiche le niveau de chaque joueur au moment du match', () => {
    renderList({ matches: [MATCH] });
    expect(screen.getByText('4.2')).toBeInTheDocument();
    expect(screen.getByText('5.1')).toBeInTheDocument();
  });

  it('ne montre aucun niveau quand le match n’était pas classé', () => {
    const unrated: PlayerMatchSummary = {
      ...MATCH,
      players: MATCH.players.map((p) => ({ ...p, level: null })),
    };
    renderList({ matches: [unrated] });
    expect(screen.queryByText('4.2')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0')).not.toBeInTheDocument();
  });

  // Retrait du pseudo (2026-07-29) : la fixture garde EXPRÈS le pseudo « LeaG » — le payload
  // le porte encore — pour verrouiller qu'il n'est plus jamais préféré au nom.
  it('affiche le prénom+nom de l’adversaire même quand il a un pseudo', () => {
    renderList({ matches: [MATCH] });
    expect(screen.getByText(/Léa Girard/)).toBeInTheDocument();
    expect(screen.queryByText(/LeaG/)).not.toBeInTheDocument();
  });

  it('le nom de l’adversaire est un lien vers son propre profil (transitivité, cf. spec)', () => {
    renderList({ matches: [MATCH] });
    expect(screen.getByRole('link', { name: 'Léa Girard' })).toHaveAttribute('href', '/joueurs/u3');
  });

  it('n’affiche jamais « Vous » — le sujet de la page n’est pas forcément le visiteur', () => {
    renderList({ matches: [MATCH] });
    expect(screen.queryByText(/Vous/)).not.toBeInTheDocument();
  });

  it('« Voir plus » appelle onLoadMore uniquement si hasMore', () => {
    const onLoadMore = jest.fn();
    renderList({ matches: [MATCH], hasMore: true, onLoadMore });
    fireEvent.click(screen.getByText('Voir plus'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('pas de bouton « Voir plus » si hasMore=false', () => {
    renderList({ matches: [MATCH] });
    expect(screen.queryByText('Voir plus')).not.toBeInTheDocument();
  });

  // Le « +0.06 » : ce que le match a fait au niveau du sujet.
  it('affiche l’effet du match sur le niveau, avec son signe', () => {
    renderList({ matches: [MATCH] });
    expect(screen.getByText('+0.06')).toBeInTheDocument();
  });

  it('affiche une baisse avec un signe moins', () => {
    renderList({ matches: [{ ...MATCH, levelDelta: -0.08 }] });
    expect(screen.getByText('−0.08')).toBeInTheDocument();
  });

  // ⚠️ Muet à zéro comme à null : « +0.00 » se lit comme une donnée alors que ce n'en est pas
  // une, et un match amical n'a pas de delta du tout.
  it('ne montre rien quand le match n’a pas bougé le niveau', () => {
    renderList({ matches: [{ ...MATCH, levelDelta: 0 }] });
    expect(screen.queryByText(/[+−]0\.00/)).not.toBeInTheDocument();
  });

  it('ne montre rien sur un match non classé', () => {
    renderList({ matches: [{ ...MATCH, levelDelta: null }] });
    expect(screen.queryByText(/[+−]0\./)).not.toBeInTheDocument();
  });

  it('sans onQueryChange, aucun champ de recherche', () => {
    renderList({ matches: [MATCH] });
    expect(screen.queryByLabelText('Chercher un joueur dans les matchs')).not.toBeInTheDocument();
  });

  it('la frappe remonte au parent — c’est lui qui interroge le serveur', () => {
    const onQueryChange = jest.fn();
    renderList({ matches: [MATCH], query: '', onQueryChange });
    fireEvent.change(screen.getByLabelText('Chercher un joueur dans les matchs'), { target: { value: 'lea' } });
    expect(onQueryChange).toHaveBeenCalledWith('lea');
  });

  // ⚠️ Une recherche sans résultat ne doit pas dire « aucun match confirmé » : le joueur en a,
  // c'est la recherche qui ne trouve rien — deux situations qui n'appellent pas la même réaction.
  it('recherche sans résultat : le dit sans nier l’existence de matchs', () => {
    renderList({ matches: [], total: 0, query: 'zoltan', onQueryChange: jest.fn() });
    expect(screen.getByText(/Aucun match avec « zoltan »/)).toBeInTheDocument();
    expect(screen.queryByText(/Aucun match confirmé/)).not.toBeInTheDocument();
  });

  // ⚠️ Le compte vient du serveur : avec 12 résultats et une page de 10, afficher
  // `matches.length` annoncerait « 10 trouvés » au-dessus d'un bouton « Voir plus ».
  it('annonce le nombre de résultats du serveur, pas la taille de la page', () => {
    renderList({ matches: [MATCH], total: 12, hasMore: true, query: 'lea', onQueryChange: jest.fn() });
    expect(screen.getByText('12 matchs trouvés')).toBeInTheDocument();
  });

  it('sans recherche, aucun compteur de résultats', () => {
    renderList({ matches: [MATCH], total: 40, query: '', onQueryChange: jest.fn() });
    expect(screen.queryByText(/trouvés?/)).not.toBeInTheDocument();
  });

  it('« Effacer » n’apparaît que si une recherche est en cours', () => {
    const onQueryChange = jest.fn();
    const { rerender } = renderList({ matches: [MATCH], query: '', onQueryChange });
    expect(screen.queryByLabelText('Effacer la recherche')).not.toBeInTheDocument();
    rerender(
      <ThemeProvider>
        <PlayerMatchHistoryList matches={[MATCH]} hasMore={false} onLoadMore={jest.fn()} loadingMore={false} query="lea" onQueryChange={onQueryChange} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByLabelText('Effacer la recherche'));
    expect(onQueryChange).toHaveBeenCalledWith('');
  });
});
