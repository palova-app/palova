import { render, screen, fireEvent, within } from '@testing-library/react';
import { MatchesFilterBar, KindFilter, matchesFilterCount } from '../../../components/match/MatchesFilterBar';
import { WHEN_DEFAULT } from '../../../lib/match/partiesWhen';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const noop = () => {};

const baseProps = {
  levelEnabled: true,
  authenticated: true,
  myLevel: null as number | null,
  myLevelMin: null as number | null,
  myLevelMax: null as number | null,
  fMin: 1,
  fMax: 8,
  onLevelChange: noop,
  kindFilter: 'all' as KindFilter,
  onKindChange: noop,
  genderFilter: 'all' as 'all' | 'WOMEN' | 'MIXED',
  onGenderChange: noop,
  availability: 'all' as 'all' | 'free',
  onAvailabilityChange: noop,
  sportOptions: [] as { key: string; name: string }[],
  sportFilter: 'all',
  onSportChange: noop,
  bounds: { open: 8, close: 23 },
  offPeakHours: null,
  when: WHEN_DEFAULT,
  onDayPresetChange: noop,
  onDayRangeChange: noop,
  onTimeOfDayChange: noop,
  onHourRangeChange: noop,
  onClearAll: noop,
  resultCount: 0,
};

function renderBar(overrides: Partial<typeof baseProps> = {}) {
  return render(<ThemeProvider><MatchesFilterBar {...baseProps} {...overrides} /></ThemeProvider>);
}

describe('MatchesFilterBar — rangée de puces', () => {
  it('rend les puces des facettes offertes', () => {
    renderBar();
    for (const name of ['Quand', 'Niveau', 'Type', 'Genre', 'Places']) {
      expect(screen.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument();
    }
  });

  it('taper une puce ouvre SON panneau', () => {
    renderBar();
    expect(screen.queryByRole('button', { name: 'Amicale' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Type/ }));
    expect(screen.getByRole('button', { name: 'Amicale' })).toBeInTheDocument();
  });

  // ⚠️ Deux panneaux empilés reproduiraient le mur de pastilles qu'on démonte.
  it('ouvrir une puce referme l’autre', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: /Type/ }));
    expect(screen.getByRole('button', { name: 'Amicale' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Genre/ }));
    expect(screen.queryByRole('button', { name: 'Amicale' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Féminine' })).toBeInTheDocument();
  });

  it('re-taper la même puce la referme', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: /Genre/ }));
    fireEvent.click(screen.getByRole('button', { name: /Genre/ }));
    expect(screen.queryByRole('button', { name: 'Féminine' })).toBeNull();
  });

  it('un choix dans un panneau remonte à l’appelant', () => {
    const onGenderChange = jest.fn();
    renderBar({ onGenderChange });
    fireEvent.click(screen.getByRole('button', { name: /Genre/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Féminine' }));
    expect(onGenderChange).toHaveBeenCalledWith('WOMEN');
  });

  // ⚠️ Réglée, la puce porte SA VALEUR : c'est tout l'intérêt du remplacement du mur.
  it('réglée, la puce affiche la valeur et non le nom de la facette', () => {
    renderBar({ genderFilter: 'WOMEN' });
    expect(screen.getByRole('button', { name: /Féminine/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Genre/ })).toBeNull();
  });

  it('le ✕ d’une puce ne défait QUE sa facette', () => {
    const onGenderChange = jest.fn();
    const onKindChange = jest.fn();
    renderBar({ genderFilter: 'WOMEN', kindFilter: 'friendly', onGenderChange, onKindChange });
    fireEvent.click(screen.getByLabelText('Effacer Genre'));
    expect(onGenderChange).toHaveBeenCalledWith('all');
    expect(onKindChange).not.toHaveBeenCalled();
  });

  it('la puce Quand porte le jour ET l’heure', () => {
    renderBar({ when: { ...WHEN_DEFAULT, dayPreset: 'tomorrow', timeOfDay: 'evening' } });
    expect(screen.getByRole('button', { name: /Demain · Soir/ })).toBeInTheDocument();
  });

  it('« Effacer » n’apparaît qu’avec au moins un filtre posé, et remet tout à zéro', () => {
    const onClearAll = jest.fn();
    const { rerender } = renderBar({ onClearAll });
    expect(screen.queryByRole('button', { name: 'Effacer' })).toBeNull();
    rerender(<ThemeProvider><MatchesFilterBar {...baseProps} genderFilter="WOMEN" onClearAll={onClearAll} /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Effacer' }));
    expect(onClearAll).toHaveBeenCalled();
  });

  it('le compteur de résultats reste, au singulier et au pluriel', () => {
    const { rerender } = renderBar({ resultCount: 1 });
    expect(screen.getByText('1 partie')).toBeInTheDocument();
    rerender(<ThemeProvider><MatchesFilterBar {...baseProps} resultCount={3} /></ThemeProvider>);
    expect(screen.getByText('3 parties')).toBeInTheDocument();
  });

  // Gardes reprises telles quelles de l'ancienne barre.
  it('club sans classement : ni puce Niveau ni puce Type', () => {
    renderBar({ levelEnabled: false });
    expect(screen.queryByRole('button', { name: /Niveau/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Type/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Genre/ })).toBeInTheDocument();
  });

  it('visiteur anonyme : pas de puce Niveau', () => {
    renderBar({ authenticated: false, myLevel: 5, myLevelMin: 4, myLevelMax: 6 });
    expect(screen.queryByRole('button', { name: /Niveau/ })).toBeNull();
  });

  it('un seul sport : pas de puce Sport ; deux sports : elle apparaît', () => {
    const { rerender } = renderBar({ sportOptions: [{ key: 'padel', name: 'Padel' }] });
    expect(screen.queryByRole('button', { name: /Sport/ })).toBeNull();
    rerender(<ThemeProvider><MatchesFilterBar {...baseProps}
      sportOptions={[{ key: 'padel', name: 'Padel' }, { key: 'tennis', name: 'Tennis' }]} /></ThemeProvider>);
    expect(screen.getByRole('button', { name: /Sport/ })).toBeInTheDocument();
  });

  it('le panneau Niveau porte le curseur', () => {
    renderBar({ myLevel: 5, myLevelMin: 4, myLevelMax: 6 });
    fireEvent.click(screen.getByRole('button', { name: /Niveau/ }));
    expect(screen.getByLabelText('Niveau minimum')).toBeInTheDocument();
  });

  // ⚠️ Panneau Niveau OUVERT, la puce ne porte plus la fourchette : un libellé qui suit une
  // valeur continue change de largeur à chaque dixième et fait sauter la rangée sous le doigt
  // tenu (bug du 2026-08-04). La fourchette se lit sous le curseur pendant le glissement.
  it('curseur ouvert : la puce Niveau ne porte plus la fourchette', () => {
    const { rerender } = renderBar({ myLevel: 5, myLevelMin: 4, myLevelMax: 6, fMin: 3, fMax: 6.5 });
    // Fermée, elle la porte.
    expect(screen.getByRole('button', { name: /3–6,5/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /3–6,5/ }));
    // Ouverte, elle revient au nom de la facette — et n'en bouge plus quand la valeur change.
    expect(screen.getByRole('button', { name: /^Niveau/ })).toBeInTheDocument();
    const avant = screen.getByRole('button', { name: /^Niveau/ }).textContent;
    rerender(<ThemeProvider><MatchesFilterBar {...baseProps}
      myLevel={5} myLevelMin={4} myLevelMax={6} fMin={1.4} fMax={7.9} /></ThemeProvider>);
    expect(screen.getByRole('button', { name: /^Niveau/ }).textContent).toBe(avant);
  });

  // Miroir du précédent : un choix DISCRET met la puce à jour tout de suite, panneau encore
  // ouvert — c'est le seul accusé de réception du tap.
  it('panneau ouvert : un choix discret s’écrit immédiatement sur la puce', () => {
    const { rerender } = renderBar();
    fireEvent.click(screen.getByRole('button', { name: /Genre/ }));
    rerender(<ThemeProvider><MatchesFilterBar {...baseProps} genderFilter="WOMEN" /></ThemeProvider>);
    // La puce PORTE la valeur (hors du panneau, où « Féminine » existe aussi comme chip) : le
    // panneau est toujours ouvert, donc on cible le ✕ qui n'apparaît que sur la puce réglée.
    expect(screen.getByLabelText('Effacer Genre')).toBeInTheDocument();
    // …et le panneau est TOUJOURS ouvert (on peut encore changer d'avis sans le rouvrir).
    expect(screen.getByTestId('facet-panel-genre')).toBeInTheDocument();
  });

  it('le panneau Quand porte les deux sous-axes', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: /Quand/ }));
    const panel = screen.getByTestId('facet-panel-quand');
    expect(within(panel).getByRole('button', { name: 'Demain' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Soir' })).toBeInTheDocument();
  });
});

describe('matchesFilterCount', () => {
  const base = {
    levelEnabled: true, authenticated: true, fMin: 1, fMax: 8,
    kindFilter: 'all' as KindFilter, genderFilter: 'all' as 'all' | 'WOMEN' | 'MIXED',
    availability: 'all' as 'all' | 'free',
    sportOptionCount: 2, sportFilter: 'all',
    when: WHEN_DEFAULT,
  };

  it('0 filtre actif → 0', () => {
    expect(matchesFilterCount(base)).toBe(0);
  });

  it('type + genre + disponibilité actifs → 3', () => {
    expect(matchesFilterCount({ ...base, kindFilter: 'friendly', genderFilter: 'WOMEN', availability: 'free' })).toBe(3);
  });

  it('le jour compte pour 1, l’heure pour 1', () => {
    expect(matchesFilterCount({ ...base, when: { ...WHEN_DEFAULT, dayPreset: 'today', timeOfDay: 'evening' } })).toBe(2);
  });

  it('« Creuses » compte comme filtre d’heure', () => {
    expect(matchesFilterCount({ ...base, when: { ...WHEN_DEFAULT, timeOfDay: 'offPeak' } })).toBe(1);
  });

  // ⚠️ Un filtre INVISIBLE ne doit jamais compter : le joueur n'aurait aucun contrôle pour le
  // défaire, et « Effacer » apparaîtrait sans qu'on voie ce qu'il efface.
  it('un sport posé mais la facette masquée (1 seul sport) ne compte pas', () => {
    expect(matchesFilterCount({ ...base, sportOptionCount: 1, sportFilter: 'tennis' })).toBe(0);
  });

  it('niveau restreint compte 1, mais seulement si la puce est offerte', () => {
    expect(matchesFilterCount({ ...base, fMin: 4, fMax: 6 })).toBe(1);
    expect(matchesFilterCount({ ...base, fMin: 4, fMax: 6, authenticated: false })).toBe(0);
    expect(matchesFilterCount({ ...base, fMin: 4, fMax: 6, levelEnabled: false })).toBe(0);
  });
});
