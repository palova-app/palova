import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { EventsFilterBar } from '@/components/events/EventsFilterBar';
import { emptyFilterState, EventFilterState, AgendaCounts } from '@/lib/events/events';

const facets = {
  categories: ['P100', 'P500'],
  genders: ['MEN' as const],
  kinds: ['MELEE' as const],
  hasMemberOnly: true,
};
const counts: AgendaCounts = {
  sources: { tout: 6, competitions: 3, animations: 2, cours: 1 },
  when: { weekend: 1, thisMonth: 4, days30: 6 },
  categories: [{ value: 'P100', count: 1 }, { value: 'P500', count: 2 }],
  genders: [{ value: 'MEN', count: 2 }],
  kinds: [{ value: 'MELEE', count: 1 }],
  memberOnly: 1,
};

const wrap = (state: EventFilterState, filtersOpen = true) => {
  const onChange = jest.fn();
  render(
    <ThemeProvider>
      <EventsFilterBar state={state} onChange={onChange} facets={facets} counts={counts} resultCount={6}
        filtersOpen={filtersOpen} />
    </ThemeProvider>,
  );
  return onChange;
};

it('affiche les 4 sources avec leurs compteurs', () => {
  wrap(emptyFilterState());
  const counts: Record<string, string> = { Compétitions: '3', Animations: '2', Cours: '1', Tout: '6' };
  for (const [label, count] of Object.entries(counts)) {
    const btn = screen.getByRole('button', { name: label });
    expect(btn.querySelector('span[aria-hidden]')).toHaveTextContent(count);
  }
});

it('changer de source réinitialise les facettes mais garde « quand »', () => {
  const onChange = wrap({ ...emptyFilterState(), source: 'competitions', categories: new Set(['P100']), when: 'weekend' });
  fireEvent.click(screen.getByRole('button', { name: /Animations/ }));
  const next = onChange.mock.calls[0][0] as EventFilterState;
  expect(next.source).toBe('animations');
  expect(next.when).toBe('weekend');
  expect(next.categories.size).toBe(0);
});

it('toggle d une catégorie (multi-sélection)', () => {
  const onChange = wrap({ ...emptyFilterState(), source: 'competitions', categories: new Set(['P500']) });
  fireEvent.click(screen.getByRole('button', { name: /P100/ }));
  const next = onChange.mock.calls[0][0] as EventFilterState;
  expect([...next.categories].sort()).toEqual(['P100', 'P500']);
});

it('les groupes sont contextuels : Genre absent sur « Tout », présent sur Compétitions', () => {
  wrap(emptyFilterState());
  expect(screen.getByText('Catégorie')).toBeInTheDocument();
  expect(screen.getByText('Type')).toBeInTheDocument();
  expect(screen.queryByText('Genre')).toBeNull();
});

it('« Quand » toggle un preset (re-cliquer désélectionne)', () => {
  const onChange = wrap({ ...emptyFilterState(), when: 'weekend' });
  fireEvent.click(screen.getByRole('button', { name: /Ce week-end/ }));
  expect((onChange.mock.calls[0][0] as EventFilterState).when).toBeNull();
});

it('choisir un preset efface une plage custom active', () => {
  const onChange = wrap({ ...emptyFilterState(), from: '2026-06-20', to: '2026-06-25' });
  fireEvent.click(screen.getByRole('button', { name: /Ce mois-ci/ }));
  const next = onChange.mock.calls[0][0] as EventFilterState;
  expect(next.when).toBe('thisMonth');
  expect(next.from).toBeNull();
  expect(next.to).toBeNull();
});

it('le calendrier « Dates » est présent dans le groupe Quand et efface le preset', () => {
  const onChange = wrap({ ...emptyFilterState(), when: 'weekend' });
  fireEvent.click(screen.getByRole('button', { name: 'Dates' }));
  const day = screen.getAllByRole('button', { name: /^\d{2}\/\d{2}\/\d{4}$/ })[10];
  fireEvent.click(day);
  const next = onChange.mock.calls[0][0] as EventFilterState;
  expect(next.from).toEqual(expect.any(String));
  expect(next.when).toBeNull();
});

it('une plage custom active affiche la chip pleine (bornes visibles)', () => {
  wrap({ ...emptyFilterState(), from: '2026-06-20', to: '2026-06-25' });
  expect(screen.getByRole('button', { name: /20 juin → 25 juin/ })).toBeInTheDocument();
});

// Le nettoyage n'est plus dans le pied de la barre : il vit dans le « Effacer » du bouton
// « Filtres · N » (EventsClient), visible tiroir ouvert comme fermé — deux boutons « Effacer »
// à l'écran faisaient doublon.
it('le pied ne porte plus de bouton « Effacer les filtres »', () => {
  wrap({ ...emptyFilterState(), source: 'competitions', categories: new Set(['P100']), when: 'days30' });
  expect(screen.queryByRole('button', { name: /Effacer/ })).toBeNull();
});

it('tiroir fermé : les chips disparaissent, le pied (résultats) reste', () => {
  wrap({ ...emptyFilterState(), source: 'competitions', categories: new Set(['P100']) }, false);
  expect(screen.queryByRole('button', { name: /Compétitions/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /P100/ })).toBeNull();
  expect(screen.getByText(/6 résultats/)).toBeInTheDocument();
});

it('tiroir fermé sans filtre actif : rien du tout (pas de boîte vide)', () => {
  const { container } = render(
    <ThemeProvider>
      <EventsFilterBar state={emptyFilterState()} onChange={jest.fn()} facets={facets} counts={counts}
        resultCount={6} filtersOpen={false} />
    </ThemeProvider>,
  );
  expect(container).toBeEmptyDOMElement();
});

it('la source seule suffit à afficher le pied (elle compte comme filtre actif)', () => {
  wrap({ ...emptyFilterState(), source: 'cours' });
  expect(screen.getByText(/6 résultats/)).toBeInTheDocument();
});

it('compteur de résultats affiché quand un filtre est actif, masqué sinon', () => {
  wrap({ ...emptyFilterState(), when: 'weekend' });
  expect(screen.getByText(/6 résultats/)).toBeInTheDocument();
});

it('pas de pied « résultats / Effacer » sans filtre actif', () => {
  wrap(emptyFilterState());
  expect(screen.queryByText(/résultats/)).toBeNull();
  expect(screen.queryByRole('button', { name: /Effacer/ })).toBeNull();
});
