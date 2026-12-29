import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MatchAlertSheet } from '@/components/match/MatchAlertSheet';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  api: { createMatchAlert: jest.fn() },
  assetUrl: (u: string) => u,
}));
jest.mock('@/lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '#000' }) }) }));
// Stub la jauge (testée à part) : le toggle pilote l'état, la valeur par défaut vient du sheet.
jest.mock('@/components/player/LevelRangeSlider', () => ({ LevelRangeSlider: () => null }));

const clubVal: { club: { levelSystemEnabled?: boolean } | null } = { club: { levelSystemEnabled: true } };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubVal }));

const club = { slug: 'arena', timezone: 'Europe/Paris' } as any;

// ⚠️ Même trou que sur la feuille d'alerte de créneau : la grille de repères était figée
// 8h–23h. Une partie qui commence à 7h était hors d'atteinte de TOUTE alerte, en silence.
describe('MatchAlertSheet — la grille suit les horaires du club', () => {
  beforeEach(() => (api.createMatchAlert as jest.Mock).mockReset());

  // `alertHours` est DÉRIVÉ par le serveur des horaires effectifs des terrains.
  const matinal = { ...club, alertHours: { open: 7, close: 21 } };

  it('club ouvert à 7h : le repère 7h existe, et rien au-delà de sa fermeture', () => {
    render(<MatchAlertSheet club={matinal} token="t" initial={{ date: '2026-07-16', from: '07:00', to: '08:00' }} onClose={() => {}} onCreated={() => {}} />);
    expect(screen.getByRole('button', { name: '07h' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '22h' })).not.toBeInTheDocument();
  });

  it('la fenêtre demandée n’est plus repoussée à 8h', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1' });
    render(<MatchAlertSheet club={matinal} token="t" initial={{ date: '2026-07-16', from: '07:00', to: '08:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith(
      'arena', expect.objectContaining({ from: '07:00', to: '08:00' }), 't',
    ));
  });
});

describe('MatchAlertSheet', () => {
  beforeEach(() => (api.createMatchAlert as jest.Mock).mockReset());
  afterEach(() => { clubVal.club = { levelSystemEnabled: true }; });

  // Le filtre de niveau d'une alerte est INOPÉRANT sur un club sans classement : côté serveur,
  // `matchAndNotify` traite l'alerte comme ouverte à tous. C'était donc un critère offert au
  // joueur qui ne filtrait rien — et un texte d'accroche qui promettait « à votre niveau ».
  describe('club à niveau désactivé', () => {
    beforeEach(() => { clubVal.club = { levelSystemEnabled: false }; });

    it('n’offre plus le groupe Niveau', () => {
      render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
      expect(screen.queryByRole('button', { name: /choisir une fourchette/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /à mon niveau/i })).not.toBeInTheDocument();
    });

    it('l’accroche ne promet plus « à votre niveau »', () => {
      render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
      expect(screen.queryByText(/à votre niveau/i)).not.toBeInTheDocument();
      expect(screen.getByText(/libère une place/i)).toBeInTheDocument();
    });

    it('n’envoie jamais targetLevelMin/Max à l’API', async () => {
      (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: 'x', windowEnd: 'y' });
      render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
      await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith(
        'arena', { date: '2026-07-16', from: '18:00', to: '21:00' }, 't',
      ));
    });
  });

  it('crée une alerte avec date/from/to et appelle onCreated', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: '2026-07-16T16:00:00Z', windowEnd: '2026-07-16T19:00:00Z' });
    const onCreated = jest.fn();
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={onCreated} />);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', { date: '2026-07-16', from: '18:00', to: '21:00' }, 't'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it('avec la fourchette de niveau activée, envoie targetLevelMin/Max', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: 'x', windowEnd: 'y', targetLevelMin: 3, targetLevelMax: 6 });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /choisir une fourchette/i }));
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', { date: '2026-07-16', from: '18:00', to: '21:00', targetLevelMin: 3, targetLevelMax: 6 }, 't'));
  });

  it('la grille horaire pose la plage en deux taps, dans n\'importe quel ordre', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: 'x', windowEnd: 'y' });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    // fin tapée en premier : la feuille remet les bornes dans l'ordre
    fireEvent.click(screen.getByRole('button', { name: '20h' }));
    expect(screen.getByTestId('alert-window-recap')).toHaveTextContent(/touchez l.heure de fin/i);
    fireEvent.click(screen.getByRole('button', { name: '14h' }));
    expect(screen.getByTestId('alert-window-recap')).toHaveTextContent(/commence entre 14h et 20h/i);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', { date: '2026-07-16', from: '14:00', to: '20:00' }, 't'));
  });

  it('une puce de plage type pose les deux bornes d\'un coup', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: 'x', windowEnd: 'y' });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Matin' }));
    expect(screen.getByTestId('alert-window-recap')).toHaveTextContent(/commence entre 09h et 12h/i);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', { date: '2026-07-16', from: '09:00', to: '12:00' }, 't'));
  });

  it('aligne sur l\'heure pleine une fenêtre reçue à la demie, en l\'élargissant', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', windowStart: 'x', windowEnd: 'y' });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '17:30', to: '20:30' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', { date: '2026-07-16', from: '17:00', to: '21:00' }, 't'));
  });

  it('affiche le message d\'erreur ALERT_LIMIT_REACHED (quota ponctuel, 3)', async () => {
    (api.createMatchAlert as jest.Mock).mockRejectedValue(new Error('ALERT_LIMIT_REACHED'));
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(screen.getByText(/déjà 3 alertes ponctuelles/i)).toBeInTheDocument());
  });

  it('bascule vers « Toutes les semaines » pré-coche le jour de la date initiale, envoie recurring/daysOfWeek/endsAt', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', recurring: true });
    // 2026-07-17 = vendredi (jour ISO 5).
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-17', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les semaines' }));
    expect(screen.getByRole('button', { name: 'Ven.' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', {
      recurring: true, daysOfWeek: [5], from: '18:00', to: '21:00', endsAt: null,
    }, 't'));
  });

  it('coche plusieurs jours, dans n\'importe quel ordre → envoyés triés lundi→dimanche', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', recurring: true });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-17', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les semaines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mer.' })); // ajoute mercredi au vendredi pré-coché
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', expect.objectContaining({ daysOfWeek: [3, 5] }), 't'));
  });

  it('bouton désactivé si aucun jour coché en mode récurrent', async () => {
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-17', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les semaines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ven.' })); // décoche le seul jour pré-coché
    expect(screen.getByRole('button', { name: /créer l.alerte/i })).toBeDisabled();
  });

  it('renseigne une date de fin optionnelle (DateField maison, pas le picker natif)', async () => {
    (api.createMatchAlert as jest.Mock).mockResolvedValue({ id: 'a1', recurring: true });
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-17', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les semaines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Jusqu\'au' }));
    // 3 mois en avant : toujours après `min` (aujourd'hui côté club), quel que soit le jour du
    // run — pas de dépendance à `todayKey()`/`todayInTz()` (bases de fuseau différentes, un
    // « aujourd'hui » qui divergerait d'un jour ferait planter le clic sur un jour désactivé).
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    // Le 15 n'est jamais une case de bourrage (mois adjacent) : présent une seule fois, toujours
    // dans le mois affiché — seule la propagation vers le payload est testée, pas la valeur.
    const day15 = screen.getByRole('button', { name: /^15\/\d{2}\/\d{4}$/ });
    const [dd, mm, yyyy] = day15.getAttribute('aria-label')!.split('/');
    fireEvent.click(day15);
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(api.createMatchAlert).toHaveBeenCalledWith('arena', expect.objectContaining({ endsAt: `${yyyy}-${mm}-${dd}` }), 't'));
  });

  it('affiche le message d\'erreur RECURRING_ALERT_LIMIT_REACHED (quota récurrent, 2)', async () => {
    (api.createMatchAlert as jest.Mock).mockRejectedValue(new Error('RECURRING_ALERT_LIMIT_REACHED'));
    render(<MatchAlertSheet club={club} token="t" initial={{ date: '2026-07-16', from: '18:00', to: '21:00' }} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les semaines' }));
    fireEvent.click(screen.getByRole('button', { name: /créer l.alerte/i }));
    await waitFor(() => expect(screen.getByText(/déjà 2 alertes récurrentes/i)).toBeInTheDocument());
  });
});
