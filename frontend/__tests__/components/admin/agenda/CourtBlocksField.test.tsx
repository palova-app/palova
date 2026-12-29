import { render, screen, fireEvent } from '@testing-library/react';
import { CourtBlocksField } from '../../../../components/admin/agenda/CourtBlocksField';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';

Element.prototype.scrollIntoView = jest.fn();

const RESOURCES = [
  { id: 'c1', name: 'Court 1' },
  { id: 'c2', name: 'Court 2' },
  { id: 'c3', name: 'Court 3' },
];
const DAYS = ['2026-03-14', '2026-03-15'];

function setup(over: Partial<React.ComponentProps<typeof CourtBlocksField>> = {}) {
  const onChange = jest.fn();
  render(
    <ThemeProvider>
      <CourtBlocksField
        resources={RESOURCES}
        days={DAYS}
        value={{ resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00' }}
        onChange={onChange}
        {...over}
      />
    </ThemeProvider>,
  );
  return { onChange };
}

it('offre une puce par terrain, la coche marquee pressee', () => {
  setup();
  expect(screen.getByRole('button', { name: 'Court 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Court 2' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'Court 3' })).toBeInTheDocument();
});

it('cocher un terrain l ajoute a la selection, sans perdre les autres', () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Court 2' }));
  expect(onChange).toHaveBeenCalledWith({ resourceIds: ['c1', 'c2'], fromHm: '09:00', toHm: '18:00' });
});

it('decocher un terrain le retire', () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Court 1' }));
  expect(onChange).toHaveBeenCalledWith({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
});

it('la selection suit l ordre des terrains, pas l ordre des clics', () => {
  const { onChange } = setup({ value: { resourceIds: ['c3'], fromHm: '09:00', toHm: '18:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Court 1' }));
  expect(onChange).toHaveBeenCalledWith({ resourceIds: ['c1', 'c3'], fromHm: '09:00', toHm: '18:00' });
});

it('affiche le recap de ce qui va se passer', () => {
  setup({ value: { resourceIds: ['c1', 'c2', 'c3'], fromHm: '09:00', toHm: '18:00' } });
  expect(screen.getByText(/6 blocages/)).toBeInTheDocument();
  expect(screen.getByText(/9h → 18h/)).toBeInTheDocument();
});

it('dit qu aucun terrain n est bloque quand rien n est coche', () => {
  setup({ value: { resourceIds: [], fromHm: '09:00', toHm: '18:00' } });
  expect(screen.getByText('Aucun terrain bloqué.')).toBeInTheDocument();
});

it('previent que les terrains ne seront plus reservables', () => {
  setup();
  expect(screen.getByText(/ne seront plus réservables/)).toBeInTheDocument();
});

it('sans heure de fin : demande de la renseigner, et n offre AUCUNE puce', () => {
  setup({ days: [] });
  expect(screen.getByText(/Indiquez une heure de fin/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Court 1' })).not.toBeInTheDocument();
});

it('les deux champs d heure nomment leur objet', () => {
  setup();
  expect(screen.getByLabelText('Heure de début du blocage')).toBeInTheDocument();
  expect(screen.getByLabelText('Heure de fin du blocage')).toBeInTheDocument();
});

it('en lecture seule : le recap reste, les puces disparaissent', () => {
  setup({ disabled: true });
  expect(screen.getByText(/2 blocages/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Court 1' })).not.toBeInTheDocument();
  expect(screen.getByText(/Court 1/)).toBeInTheDocument(); // nommé en texte
});

it('sans aucun terrain actif : le dit, plutot qu une rangee vide', () => {
  setup({ resources: [] });
  expect(screen.getByText(/Rien d’actif pour ce sport/)).toBeInTheDocument();
});

it('summaryOverride remplace le recap calcule', () => {
  setup({ summaryOverride: '2 terrains · chaque mardi, 20h → 22h' });
  expect(screen.getByText('2 terrains · chaque mardi, 20h → 22h')).toBeInTheDocument();
  expect(screen.queryByText(/blocages? ·/)).not.toBeInTheDocument();
});

it('forceOpen affiche les puces meme sans jours (cas recurrent)', () => {
  setup({ days: [], forceOpen: true, summaryOverride: 'Choisissez une date de fin.' });
  expect(screen.getByRole('button', { name: 'Court 1' })).toBeInTheDocument();
  expect(screen.queryByText(/Indiquez une heure de fin/)).not.toBeInTheDocument();
});

it('nomme les ressources par leur mot : des simulateurs ne sont pas des « terrains »', () => {
  setup({ resources: [{ id: 's1', name: 'Simulateur 1', noun: 'simulateur' }] });
  expect(screen.getByText('Simulateurs')).toBeInTheDocument();
  expect(screen.queryByText('Terrains')).toBeNull();
});
