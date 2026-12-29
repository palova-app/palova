import { render, screen, fireEvent } from '@testing-library/react';
import { TournamentHero } from '../../../components/tournament/TournamentHero';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { TournamentDetail } from '../../../lib/api';

const NOW = new Date('2026-06-10T12:00:00Z');

const tournament = (over: Partial<TournamentDetail> = {}): TournamentDetail => ({
  id: 't1', clubId: 'c1', clubSportId: 'cs1', name: 'Grand Prix Messieurs', category: 'P500', gender: 'MEN', openToWomen: false,
  description: null, contactInfo: null, startTime: '2026-07-09T12:01:00Z', endTime: null,
  registrationDeadline: '2026-07-04T12:01:00Z', maxTeams: 12, entryFee: '40', status: 'PUBLISHED',
  confirmedCount: 7, waitlistCount: 0,
  club: { slug: 'demo', name: 'Toulouse Padel Indoor', timezone: 'Europe/Paris' },
  clubSport: { sport: { key: 'padel', name: 'Padel' } },
  ...over,
});

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('TournamentHero', () => {
  it('affiche titre, club, compteur et countdown explicite « Clôture J-x »', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} />);
    expect(screen.getByText('Grand Prix Messieurs')).toBeInTheDocument();
    expect(screen.getByText('Toulouse Padel Indoor')).toBeInTheDocument();
    expect(screen.getByText('7/12 binômes')).toBeInTheDocument();
    expect(screen.getByText('Clôture J-24')).toBeInTheDocument();
    expect(screen.getByText('Plus que 5 places')).toBeInTheDocument();
  });

  it('now=null (avant mount) → pas de countdown, jauge à 0', () => {
    wrap(<TournamentHero t={tournament()} now={null} />);
    expect(screen.queryByText('Clôture J-24')).not.toBeInTheDocument();
    expect(screen.getByTestId('hero-fill').style.width).toBe('0px');
  });

  it('jauge remplie au prorata une fois monté', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} />);
    expect(screen.getByTestId('hero-fill').style.width).toBe('58%');
  });

  it('urgence places restantes → badge « Plus que X places »', () => {
    wrap(<TournamentHero t={tournament({ confirmedCount: 10 })} now={NOW} />);
    expect(screen.getByText('Plus que 2 places')).toBeInTheDocument();
  });

  it('deadline < 48 h → countdown en heures « Clôture dans X h »', () => {
    wrap(<TournamentHero t={tournament({ registrationDeadline: '2026-06-10T18:00:00Z' })} now={NOW} />);
    expect(screen.getByText('Clôture dans 6 h')).toBeInTheDocument();
  });

  it('sans capacité → pas de jauge, compteur simple, pas de badge places', () => {
    wrap(<TournamentHero t={tournament({ maxTeams: null })} now={NOW} />);
    expect(screen.queryByTestId('hero-fill')).not.toBeInTheDocument();
    expect(screen.getByText('7 binômes')).toBeInTheDocument();
    expect(screen.queryByText('7 binômes inscrits')).not.toBeInTheDocument();
  });

  it('complet → badge court « Complet », compteur avec attente', () => {
    wrap(<TournamentHero t={tournament({ confirmedCount: 12, waitlistCount: 3 })} now={NOW} />);
    expect(screen.getByText('Complet')).toBeInTheDocument();
    expect(screen.queryByText(/liste d'attente/)).not.toBeInTheDocument();
    expect(screen.getByText('12/12 binômes · 3 en attente')).toBeInTheDocument();
  });

  it('Messieurs ouvert aux femmes → pill « Ouvert aux femmes »', () => {
    wrap(<TournamentHero t={tournament({ gender: 'MEN', openToWomen: true })} now={NOW} />);
    expect(screen.getByText('Messieurs')).toBeInTheDocument();
    expect(screen.getByText('Ouvert aux femmes')).toBeInTheDocument();
  });

  it('Messieurs NON ouvert aux femmes → pas de pill « Ouvert aux femmes »', () => {
    wrap(<TournamentHero t={tournament({ gender: 'MEN', openToWomen: false })} now={NOW} />);
    expect(screen.queryByText('Ouvert aux femmes')).not.toBeInTheDocument();
  });

  it('Mixte avec openToWomen=true → pas de pill « Ouvert aux femmes » (réservé à Messieurs)', () => {
    wrap(<TournamentHero t={tournament({ gender: 'MIXED', openToWomen: true })} now={NOW} />);
    expect(screen.queryByText('Ouvert aux femmes')).not.toBeInTheDocument();
  });
});

// La bande méta (horaire, clôture, prix, J/A) est désormais intégrée en pied de hero.
describe('TournamentHero — bande méta intégrée', () => {
  it('début, clôture (formats courts) et prix dans le fuseau du club', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} />);
    expect(screen.getByText('jeu. 9 juil. · 14h01')).toBeInTheDocument();
    expect(screen.getByText('Clôture')).toBeInTheDocument();
    expect(screen.queryByText('Clôture des inscriptions')).not.toBeInTheDocument();
    expect(screen.getByText('sam. 4 juil. · 14h01')).toBeInTheDocument();
    expect(screen.getByText('40 € / binôme')).toBeInTheDocument();
  });

  it('avec heure de fin → plage compacte sur un jour', () => {
    wrap(<TournamentHero t={tournament({ endTime: '2026-07-09T16:00:00Z' })} now={NOW} />);
    expect(screen.getByText('jeu. 9 juil. · 14h01 → 18h00')).toBeInTheDocument();
  });

  it('pas d\'entrée prix sans entryFee', () => {
    wrap(<TournamentHero t={tournament({ entryFee: null })} now={NOW} />);
    expect(screen.queryByText(/€ \/ binôme/)).not.toBeInTheDocument();
  });

  // Le J/A est public : c'est lui qui répond du tournoi. Nom seul (spec §7) — le canal de
  // contact reste `contactInfo`, affiché ailleurs sur la fiche.
  it('J/A désigné → entrée « Juge-arbitre » avec son nom', () => {
    wrap(<TournamentHero t={tournament({ referee: { name: 'Julien Martin' } })} now={NOW} />);
    expect(screen.getByText('Juge-arbitre')).toBeInTheDocument();
    expect(screen.getByText('Julien Martin')).toBeInTheDocument();
  });

  it('aucun J/A désigné → pas d\'entrée « Juge-arbitre »', () => {
    wrap(<TournamentHero t={tournament({ referee: null })} now={NOW} />);
    expect(screen.queryByText('Juge-arbitre')).not.toBeInTheDocument();
  });

  it('champ referee absent du payload (listes) → pas d\'entrée', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} />);
    expect(screen.queryByText('Juge-arbitre')).not.toBeInTheDocument();
  });
});

// Le bouton « Contacter » n'est qu'un relais : le GATING (contactable + inscrit) vit dans
// la page — le hero rend le bouton ssi la page lui passe onContactReferee ET que le canal
// choisi par le J/A est bien la messagerie.
const JA = { name: 'Julien Martin', contactable: true };
const MESSAGERIE = { messaging: true, phone: null, email: null };

describe('TournamentHero — contact du J/A', () => {
  it('canal messagerie + onContactReferee → bouton « Contacter » sur la carte J/A', () => {
    const onContact = jest.fn();
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW} contact={MESSAGERIE} onContactReferee={onContact} />);
    fireEvent.click(screen.getByRole('button', { name: 'Contacter' }));
    expect(onContact).toHaveBeenCalled();
  });

  it('sans onContactReferee → nom seul, pas de bouton', () => {
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW} contact={MESSAGERIE} />);
    expect(screen.getByText('Julien Martin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  it('sans J/A → pas de bouton même avec le callback', () => {
    wrap(<TournamentHero t={tournament({ referee: null })} now={NOW} contact={MESSAGERIE} onContactReferee={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  it('téléphone seul → le numéro en lien tel:, et pas de bouton', () => {
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW}
      contact={{ messaging: false, phone: '06 12 34 56 78', email: null }} onContactReferee={jest.fn()} />);
    expect(screen.getByRole('link', { name: '06 12 34 56 78' })).toHaveAttribute('href', 'tel:0612345678');
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  it('email seul → l\'adresse en lien mailto:', () => {
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW}
      contact={{ messaging: false, phone: null, email: 'ja@palova.fr' }} onContactReferee={jest.fn()} />);
    expect(screen.getByRole('link', { name: 'ja@palova.fr' })).toHaveAttribute('href', 'mailto:ja@palova.fr');
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  // Les canaux sont cumulables : un seul ENDROIT, mais autant de moyens que le J/A en a ouverts.
  it('messagerie + téléphone + email → le bouton ET les deux liens, au même endroit', () => {
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW}
      contact={{ messaging: true, phone: '06 12 34 56 78', email: 'ja@palova.fr' }}
      onContactReferee={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Contacter' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '06 12 34 56 78' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ja@palova.fr' })).toBeInTheDocument();
    // Toujours une seule tuile « Juge-arbitre » : plusieurs moyens, pas plusieurs endroits.
    expect(screen.getAllByText('Juge-arbitre')).toHaveLength(1);
  });

  // Le canal arrive par un appel authentifié, donc APRÈS le premier rendu. Tant qu'il est
  // inconnu on ne montre rien : afficher « Contacter » par défaut le ferait disparaître sous
  // les yeux d'un inscrit dont le J/A est joignable au téléphone.
  it('canal pas encore connu → ni bouton ni lien, juste le nom', () => {
    wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW} onContactReferee={jest.fn()} />);
    expect(screen.getByText('Julien Martin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

// Refonte du 2026-09-23 : le bandeau vit sur le papier du tournoi.
describe('TournamentHero — sur le papier', () => {
  it('aucune étiquette en capitales tracées', () => {
    const { container } = wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW} />);
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('.tp-hero-copy *'))) {
      expect(el.style.textTransform).not.toBe('uppercase');
    }
  });

  it('en direct → pastille « En direct » et le tour, à la place du compte à rebours', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} live="Tour 2" />);
    expect(screen.getByText('En direct')).toBeInTheDocument();
    expect(screen.getByText('Tour 2')).toBeInTheDocument();
    expect(screen.queryByText('Clôture J-24')).not.toBeInTheDocument();
  });

  it('aucun fond blanc opaque', () => {
    const { container } = wrap(<TournamentHero t={tournament({ referee: JA })} now={NOW} />);
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('*'))) {
      expect(el.style.background).not.toMatch(/^(#fff|#ffffff|white|rgb\(255, 255, 255\))$/i);
    }
  });

  it('le nom du tournoi est le titre de la page', () => {
    wrap(<TournamentHero t={tournament()} now={NOW} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Grand Prix Messieurs' })).toBeInTheDocument();
  });
});

// Le tournoi est la seule activité qui garde le liseré (les events reprennent le dessin sans lui).
describe('TournamentHero — liseré', () => {
  it("l'en-tête du tournoi garde son liseré", () => {
    const { container } = render(<ThemeProvider><TournamentHero t={tournament()} now={null} /></ThemeProvider>);
    expect(container.querySelector('[data-club-stripe]')).not.toBeNull();
  });
});
