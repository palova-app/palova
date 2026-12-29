import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { PlayerStatsBilan } from '@/components/player/PlayerStatsBilan';
import type { PlayerAggregate } from '@/lib/api';

/** Bilan serveur par défaut — 10 matchs, 7 V / 3 D. */
function aggregate(overrides: Partial<PlayerAggregate> = {}): PlayerAggregate {
  return {
    played: 10, wins: 7, losses: 3, winRate: 70,
    setsWon: 16, setsLost: 8, gamesWon: 142, gamesLost: 98,
    currentStreak: 2, bestWinStreak: 4,
    form: ['W', 'L', 'W', 'W'],
    partners: [], opponents: [],
    nemesis: null, favouriteOpponent: null, playPattern: null,
    ...overrides,
  };
}

function renderBilan(stats: PlayerAggregate) {
  return render(<ThemeProvider><PlayerStatsBilan stats={stats} /></ThemeProvider>);
}

describe('PlayerStatsBilan', () => {
  it('sans match, affiche un message neutre plutôt qu’un cadre vide', () => {
    renderBilan(aggregate({ played: 0, wins: 0, losses: 0, winRate: null, form: [] }));
    expect(screen.getByText(/Aucun match confirmé/)).toBeInTheDocument();
  });

  it('affiche le nombre de matchs, le détail V/D et le taux de victoires', () => {
    renderBilan(aggregate());
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('7 V')).toBeInTheDocument();
    expect(screen.getByText('3 D')).toBeInTheDocument();
    expect(screen.getByText(/70/)).toBeInTheDocument();
  });

  // ⚠️ Le bilan vient du serveur et couvre TOUT l'historique. Le régresseur à empêcher est le
  // retour à un calcul depuis `profile.matches` (une page de 10) : le composant afficherait
  // alors moins de matchs que l'en-tête de la fiche juste au-dessus.
  it('affiche le total du serveur, pas la taille d’une page d’historique', () => {
    renderBilan(aggregate({ played: 42, wins: 30, losses: 12, winRate: 71 }));
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('affiche sets et jeux avec leur pourcentage', () => {
    renderBilan(aggregate());
    expect(screen.getByText('Sets')).toBeInTheDocument();
    expect(screen.getByText('Jeux')).toBeInTheDocument();
    expect(screen.getByText('67 %')).toBeInTheDocument();  // 16 sets sur 24
    expect(screen.getByText('59 %')).toBeInTheDocument();  // 142 jeux sur 240
  });

  it('dit la série en cours et le record', () => {
    renderBilan(aggregate());
    expect(screen.getByText('2 victoires')).toBeInTheDocument();
    expect(screen.getByText(/record 4 d’affilée/)).toBeInTheDocument();
  });

  // ⚠️ La série s'écrit en toutes lettres : « 3 D » était indistinguable du compteur de
  // défaites affiché juste au-dessus, alors que les deux nombres ne disent pas la même chose.
  it('sur une série de défaites, la série ne se confond pas avec le total de défaites', () => {
    renderBilan(aggregate({ losses: 3, currentStreak: -3 }));
    expect(screen.getByText('3 défaites')).toBeInTheDocument();
    expect(screen.getByText('3 D')).toBeInTheDocument();     // le compteur, lui, reste abrégé
    expect(screen.queryByText('-3')).not.toBeInTheDocument();
  });

  it('sans série en cours, le dit plutôt que d’afficher un zéro', () => {
    renderBilan(aggregate({ currentStreak: 0 }));
    expect(screen.getByText('Aucune série en cours')).toBeInTheDocument();
  });

  // Habitudes de jeu — dérivées côté serveur, absentes quand rien ne se dégage.
  it('dit quand il joue quand une habitude ressort', () => {
    renderBilan(aggregate({ playPattern: { weekday: 4, weekdayShare: 62, slot: 'EVENING', slotShare: 80 } }));
    expect(screen.getByText('Joue surtout le jeudi, en soirée.')).toBeInTheDocument();
  });

  it('ne retient que la tranche quand le jour n’est pas net', () => {
    renderBilan(aggregate({ playPattern: { weekday: null, weekdayShare: 0, slot: 'EVENING', slotShare: 80 } }));
    expect(screen.getByText('Joue surtout en soirée.')).toBeInTheDocument();
  });

  // ⚠️ Pas de phrase prudente : sans habitude nette, la ligne disparaît.
  it('ne dit rien sur les habitudes quand le serveur n’en donne pas', () => {
    renderBilan(aggregate({ playPattern: null }));
    expect(screen.queryByText(/Joue surtout/)).not.toBeInTheDocument();
  });

  it('affiche la forme, et dit son sens de lecture', () => {
    renderBilan(aggregate());
    expect(screen.getAllByTitle('Victoire')).toHaveLength(3);
    expect(screen.getByTitle('Défaite')).toBeInTheDocument();
    // Sans mention du sens, dix pastilles se lisent dans les deux sens.
    expect(screen.getByText(/ancien → récent/)).toBeInTheDocument();
  });
});
