import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsSports } from '@/components/admin/settings/SettingsSports';

jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }) }) }));

const CATALOG = [
  { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
  { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
];
const ITEMS = [{ sportId: 'padel', clubSportId: 'cs1', durationsMin: [90] }];

/** Ligne serveur minimale — c'est elle qui porte `removable`/`blockers`, jamais le brouillon. */
const serverSport = (sportId: string, blockers = { resources: 0, tournaments: 0, events: 0, series: 0 }) => ({
  id: `cs-${sportId}`, slotStepMin: null, durationsMin: [90],
  sport: { id: sportId, key: sportId, name: sportId, resourceNoun: 'Court', defaultDurationsMin: [90], surfaces: [], hasLighting: false },
  blockers,
  removable: Object.values(blockers).every((n) => n === 0),
});

describe('SettingsSports (composant contrôlé)', () => {
  it('liste les sports activés avec leurs durées et propose les sports du catalogue à ajouter', () => {
    render(<SettingsSports catalog={CATALOG} items={ITEMS} onAdd={jest.fn()} onToggleDuration={jest.fn()} />);
    expect(screen.getByText('Padel')).toBeInTheDocument();
    expect(screen.getByText('Proposés par le club')).toBeInTheDocument();
    // Durées cochables du padel : 30 min, 1 h, 1 h 30, 2 h.
    expect(screen.getByRole('button', { name: '1 h 30' })).toBeInTheDocument();
    // Tennis (non activé) est proposé à l'ajout.
    expect(screen.getByRole('button', { name: /Tennis/ })).toBeInTheDocument();
  });

  it('appelle onAdd au clic sur un sport du catalogue, sans appel réseau', () => {
    const onAdd = jest.fn();
    render(<SettingsSports catalog={CATALOG} items={ITEMS} onAdd={onAdd} onToggleDuration={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Tennis/ }));
    expect(onAdd).toHaveBeenCalledWith('tennis');
  });

  it('appelle onToggleDuration au clic sur une durée', () => {
    const onToggleDuration = jest.fn();
    render(<SettingsSports catalog={CATALOG} items={ITEMS} onAdd={jest.fn()} onToggleDuration={onToggleDuration} />);
    fireEvent.click(screen.getByRole('button', { name: '1 h' }));
    expect(onToggleDuration).toHaveBeenCalledWith('padel', 60);
  });

  it('brouillon vide : message dédié + tout le catalogue proposé à l\'ajout', () => {
    render(<SettingsSports catalog={CATALOG} items={[]} onAdd={jest.fn()} onToggleDuration={jest.fn()} />);
    expect(screen.getByText(/Aucun sport activé/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Padel/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tennis/ })).toBeInTheDocument();
  });
});

describe('SettingsSports — retirer un sport', () => {
  const props = {
    catalog: CATALOG, items: ITEMS, onAdd: jest.fn(), onToggleDuration: jest.fn(), onRemove: jest.fn(),
  };

  it('un sport vide porte un bouton « Retirer » qui nomme son sport', () => {
    render(<SettingsSports {...props} serverSports={[serverSport('padel')]} />);
    expect(screen.getByRole('button', { name: 'Retirer Padel' })).toBeInTheDocument();
  });

  it('appelle onRemove au clic', () => {
    const onRemove = jest.fn();
    render(<SettingsSports {...props} onRemove={onRemove} serverSports={[serverSport('padel')]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retirer Padel' }));
    expect(onRemove).toHaveBeenCalledWith('padel');
  });

  it('un sport qui porte encore quelque chose n\'a pas de bouton, mais dit ce qui le retient', () => {
    render(<SettingsSports {...props}
      serverSports={[serverSport('padel', { resources: 2, tournaments: 1, events: 0, series: 0 })]} />);
    expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument();
    expect(screen.getByText(/2 terrains, 1 tournoi/)).toBeInTheDocument();
  });

  it('un sport tout juste AJOUTÉ au brouillon est retirable (il ne porte rien)', () => {
    // Il n'est pas encore côté serveur : rien ne peut le retenir.
    const draft = [...ITEMS, { sportId: 'tennis', clubSportId: null, durationsMin: [] }];
    render(<SettingsSports {...props} items={draft} serverSports={[serverSport('padel')]} />);
    expect(screen.getByRole('button', { name: 'Retirer Tennis' })).toBeInTheDocument();
  });

  it('sans onRemove, aucun bouton « Retirer » (la prop reste optionnelle)', () => {
    render(<SettingsSports catalog={CATALOG} items={ITEMS} onAdd={jest.fn()} onToggleDuration={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument();
  });
});
