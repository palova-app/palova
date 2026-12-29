import { render, screen, fireEvent } from '@testing-library/react';
import { CourtBlocksConflicts } from '../../../../components/admin/agenda/CourtBlocksConflicts';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { CourtBlockConflict } from '../../../../lib/api';

const NAMES: Record<string, string> = { c1: 'Court 1', c2: 'Court 2', c3: 'Court 3' };

const marc: CourtBlockConflict = {
  resourceId: 'c2', startTime: '2026-03-14T08:00:00.000Z', endTime: '2026-03-14T09:30:00.000Z',
  reservationId: 'r-marc', status: 'CONFIRMED', holderName: 'Marc Dupont', playerCount: 1, paidCents: 2500,
};
const partie: CourtBlockConflict = {
  resourceId: 'c3', startTime: '2026-03-15T09:30:00.000Z', endTime: '2026-03-15T11:00:00.000Z',
  reservationId: 'r-partie', status: 'CONFIRMED', holderName: 'Ines Colin', playerCount: 3, paidCents: 0,
};
const maintenance: CourtBlockConflict = {
  resourceId: 'c1', startTime: '2026-03-14T08:00:00.000Z', endTime: '2026-03-14T17:00:00.000Z',
  reservationId: 'r-club', status: 'CONFIRMED', holderName: null, playerCount: 0, paidCents: 0,
};
const hold: CourtBlockConflict = {
  resourceId: 'c1', startTime: '2026-03-14T13:00:00.000Z', endTime: '2026-03-14T14:30:00.000Z',
  reservationId: 'r-hold', status: 'PENDING', holderName: 'Lucie Bar', playerCount: 0, paidCents: 0,
};

function setup(conflicts: CourtBlockConflict[], over: Record<string, unknown> = {}) {
  const onFree = jest.fn();
  const onDismiss = jest.fn();
  render(
    <ThemeProvider>
      <CourtBlocksConflicts
        conflicts={conflicts}
        created={9}
        requested={12}
        courtName={(id) => NAMES[id] ?? id}
        timezone="Europe/Paris"
        busy={false}
        onFree={onFree}
        onDismiss={onDismiss}
        {...over}
      />
    </ThemeProvider>,
  );
  return { onFree, onDismiss };
}

it('annonce combien de blocages sont passes et combien restent', () => {
  setup([marc]);
  expect(screen.getByText(/9 blocages créés sur 12/)).toBeInTheDocument();
});

it('nomme le titulaire, le terrain, l heure et le montant encaisse', () => {
  setup([marc]);
  expect(screen.getByText(/Marc Dupont/)).toBeInTheDocument();
  expect(screen.getByText(/Court 2/)).toBeInTheDocument();
  expect(screen.getByText(/25,00 €/)).toBeInTheDocument();
});

it('dit le nombre de joueurs d une partie ouverte', () => {
  setup([partie]);
  expect(screen.getByText(/3 joueurs/)).toBeInTheDocument();
});

it('dit « réservation du club » quand il n y a aucun joueur', () => {
  setup([maintenance]);
  expect(screen.getByText(/réservation du club/)).toBeInTheDocument();
});

it('marque une tenue de place « en cours de paiement » et explique qu elle expire seule', () => {
  setup([hold]);
  expect(screen.getByText(/en cours de paiement/)).toBeInTheDocument();
  expect(screen.getByText(/expire seule/)).toBeInTheDocument();
});

it('« Liberer » n envoie QUE les reservations CONFIRMED affichees', () => {
  const { onFree } = setup([marc, hold, partie]);
  fireEvent.click(screen.getByRole('button', { name: /Libérer ces créneaux/ }));
  expect(onFree).toHaveBeenCalledWith(['r-marc', 'r-partie']);
});

it('n offre pas « Liberer » quand tous les conflits sont des tenues de place', () => {
  setup([hold]);
  expect(screen.queryByRole('button', { name: /Libérer ces créneaux/ })).not.toBeInTheDocument();
});

it('« Laisser tel quel » referme sans rien annuler', () => {
  const { onFree, onDismiss } = setup([marc]);
  fireEvent.click(screen.getByRole('button', { name: 'Laisser tel quel' }));
  expect(onDismiss).toHaveBeenCalled();
  expect(onFree).not.toHaveBeenCalled();
});

it('les deux boutons sont inertes pendant le traitement', () => {
  setup([marc], { busy: true });
  expect(screen.getByRole('button', { name: /Libérer ces créneaux/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Laisser tel quel' })).toBeDisabled();
});
