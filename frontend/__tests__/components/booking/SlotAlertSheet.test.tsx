import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SlotAlertSheet } from '../../../components/booking/SlotAlertSheet';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: { createSlotAlert: jest.fn().mockResolvedValue({ id: 'sa1' }) },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const club = { slug: 'arena', timezone: 'Europe/Paris' };
const initial = { date: '2030-06-13', from: '18:00', to: '21:00' };

function open(props: Partial<React.ComponentProps<typeof SlotAlertSheet>> = {}) {
  return render(
    <ThemeProvider>
      <SlotAlertSheet club={club} token="t" initial={initial} onClose={jest.fn()} onCreated={jest.fn()} {...props} />
    </ThemeProvider>,
  );
}

// `alertHours` est DÉRIVÉ par le serveur des horaires effectifs des terrains (cf.
// `openingHours.alertHourBounds`) : la feuille ne fait que le consommer.
const openAt = (open: number, close: number) => ({ open, close });

describe('SlotAlertSheet — la grille suit les horaires du club', () => {
  beforeEach(() => { mocked.createSlotAlert.mockClear(); });

  // ⚠️ Grille figée 8h–23h : un club qui ouvre à 7h ne pouvait viser aucun de ses créneaux de
  // 7h. La feuille pré-remplissait « 8h → 9h », l'alerte partait, et elle ne sonnait jamais.
  it('club ouvert à 7h : le repère 7h existe et la fenêtre demandée est conservée', async () => {
    open({
      club: { ...club, alertHours: openAt(7, 21) },
      initial: { date: '2030-06-13', from: '07:00', to: '08:00' },
    });
    expect(await screen.findByRole('button', { name: '07h' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /créer l’alerte/i }));
    await waitFor(() => expect(mocked.createSlotAlert).toHaveBeenCalledWith(
      'arena', { date: '2030-06-13', from: '07:00', to: '08:00' }, 't',
    ));
  });

  it('club fermé à 21h : aucun repère au-delà de sa fermeture', async () => {
    open({ club: { ...club, alertHours: openAt(9, 21) } });
    expect(await screen.findByRole('button', { name: '21h' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '22h' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '08h' })).not.toBeInTheDocument();
  });

  // Un raccourci qui dépasse la fermeture poserait une fenêtre partiellement inatteignable.
  it('les raccourcis horaires sont ramenés dans la grille du club', async () => {
    open({ club: { ...club, alertHours: openAt(9, 21) } });
    fireEvent.click(await screen.findByRole('button', { name: 'Tard' }));
    fireEvent.click(screen.getByRole('button', { name: /créer l’alerte/i }));
    await waitFor(() => expect(mocked.createSlotAlert).toHaveBeenCalledWith(
      'arena', { date: '2030-06-13', from: '20:00', to: '21:00' }, 't',
    ));
  });
});

describe('SlotAlertSheet', () => {
  beforeEach(() => { mocked.createSlotAlert.mockClear(); });

  it('parle de TERRAIN qui se libère, jamais de partie ni de niveau', async () => {
    open();
    expect(await screen.findByRole('dialog', { name: /alerte de créneau/i })).toBeInTheDocument();
    expect(screen.getByText(/se libère/i)).toBeInTheDocument();
    expect(screen.queryByText(/niveau/i)).not.toBeInTheDocument();
  });

  it('le récapitulatif énonce la RÈGLE : ce qui COMMENCE dans la fenêtre', async () => {
    open();
    // Sans ça, « 18h → 21h » se lit comme « un créneau de 18h à 21h » et un créneau d'1 h 30
    // semble exclu — c'est la lecture qui laissait des alertes muettes.
    const recap = await screen.findByTestId('slot-alert-window-recap');
    expect(recap).toHaveTextContent(/tout créneau qui commence entre 18h et 21h/i);
  });

  it('crée une alerte ponctuelle avec la fenêtre pré-remplie', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: /créer l’alerte/i }));
    await waitFor(() => expect(mocked.createSlotAlert).toHaveBeenCalledWith(
      'arena', { date: '2030-06-13', from: '18:00', to: '21:00' }, 't',
    ));
  });

  it('bascule en récurrente et pré-coche le jour de la date choisie', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: /toutes les semaines/i }));
    // 13 juin 2030 = un jeudi.
    expect(screen.getByRole('button', { name: 'Jeu.' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /créer l’alerte/i }));
    await waitFor(() => expect(mocked.createSlotAlert).toHaveBeenCalledWith(
      'arena', { recurring: true, daysOfWeek: [4], from: '18:00', to: '21:00', endsAt: null }, 't',
    ));
  });

  it('affiche un message clair sur le quota atteint', async () => {
    mocked.createSlotAlert.mockRejectedValueOnce(new Error('SLOT_ALERT_LIMIT_REACHED'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: /créer l’alerte/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/3 alertes ponctuelles/i);
  });

  it('propose le repli vers l’alerte de partie en padel seulement, en NOMMANT la promesse', async () => {
    const onSwitch = jest.fn();
    const { unmount } = open({ sportKey: 'padel', onSwitchToMatchAlert: onSwitch });
    fireEvent.click(await screen.findByRole('button', { name: /une partie cherche des joueurs/i }));
    expect(onSwitch).toHaveBeenCalled();
    unmount();

    open({ sportKey: 'tennis', onSwitchToMatchAlert: onSwitch });
    expect(screen.queryByRole('button', { name: /une partie cherche des joueurs/i })).not.toBeInTheDocument();
  });
});
