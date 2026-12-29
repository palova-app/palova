import { render, screen, fireEvent } from '@testing-library/react';
import { EventHero } from '../../../components/events/EventHero';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { ClubEventDetail } from '../../../lib/api';

const NOW = new Date('2026-06-10T12:00:00Z');

const event = (over: Partial<ClubEventDetail> = {}): ClubEventDetail => ({
  id: 'e1', clubId: 'c1', name: 'Mêlée du vendredi', kind: 'MELEE',
  description: null, startTime: '2026-07-09T12:01:00Z', endTime: null,
  registrationDeadline: '2026-07-04T12:01:00Z', capacity: 12, price: null,
  memberOnly: false, status: 'PUBLISHED', confirmedCount: 7, waitlistCount: 0,
  club: { slug: 'demo', name: 'Toulouse Padel Indoor', timezone: 'Europe/Paris' },
  ...over,
});

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('EventHero', () => {
  it('affiche titre, club, compteur et countdown explicite', () => {
    wrap(<EventHero event={event()} now={NOW} />);
    expect(screen.getByText('Mêlée du vendredi')).toBeInTheDocument();
    expect(screen.getByText('Toulouse Padel Indoor')).toBeInTheDocument();
    expect(screen.getByText('7/12 inscrits')).toBeInTheDocument();
    expect(screen.getByText('Clôture J-24')).toBeInTheDocument();
    expect(screen.getByText('Plus que 5 places')).toBeInTheDocument();
  });

  it('pill du type d\'event, et « Réservé aux membres » seulement si memberOnly', () => {
    wrap(<EventHero event={event()} now={NOW} />);
    expect(screen.getByText('Mêlée')).toBeInTheDocument();
    expect(screen.queryByText('Réservé aux membres')).not.toBeInTheDocument();
  });

  it('memberOnly → pill « Réservé aux membres »', () => {
    wrap(<EventHero event={event({ memberOnly: true })} now={NOW} />);
    expect(screen.getByText('Réservé aux membres')).toBeInTheDocument();
  });

  it('club multi-sport → pill du sport en tête', () => {
    wrap(<EventHero event={event({ sport: { key: 'padel', name: 'Padel' } })} now={NOW} multiSport />);
    expect(screen.getByText('Padel')).toBeInTheDocument();
  });

  it('club mono-sport → pas de pill sport même si le sport est peuplé', () => {
    wrap(<EventHero event={event({ sport: { key: 'padel', name: 'Padel' } })} now={NOW} />);
    expect(screen.queryByText('Padel')).not.toBeInTheDocument();
  });

  it('sans capacité → pas de jauge, compteur simple, pas de badge places', () => {
    wrap(<EventHero event={event({ capacity: null })} now={NOW} />);
    expect(screen.queryByTestId('hero-fill')).not.toBeInTheDocument();
    expect(screen.getByText('7 inscrits')).toBeInTheDocument();
  });

  it('complet avec liste d\'attente → compteur enrichi', () => {
    wrap(<EventHero event={event({ confirmedCount: 12, waitlistCount: 3 })} now={NOW} />);
    expect(screen.getByText('12/12 inscrits · 3 en attente')).toBeInTheDocument();
  });

  it('now=null (avant mount) → pas de countdown, jauge à 0', () => {
    wrap(<EventHero event={event()} now={null} />);
    expect(screen.queryByText('Clôture J-24')).not.toBeInTheDocument();
    expect(screen.getByTestId('hero-fill').style.width).toBe('0px');
  });
});

// C'est LE point de la correction : les faits (horaire, clôture, prix) vivent DANS le hero,
// plus dans une rangée de cartes séparée en dessous — comme la fiche tournoi.
describe('EventHero — bande méta intégrée au hero', () => {
  it('horaire et clôture rendus à l\'intérieur du bloc hero', () => {
    wrap(<EventHero event={event()} now={NOW} />);
    const hero = screen.getByTestId('agenda-hero');
    expect(hero).toHaveTextContent('jeu. 9 juil. · 14h01');
    expect(hero).toHaveTextContent('Clôture');
    expect(hero).toHaveTextContent('sam. 4 juil. · 14h01');
  });

  it('avec heure de fin → plage compacte, libellé « Horaire »', () => {
    wrap(<EventHero event={event({ endTime: '2026-07-09T16:00:00Z' })} now={NOW} />);
    expect(screen.getByText('Horaire')).toBeInTheDocument();
    expect(screen.getByText('jeu. 9 juil. · 14h01 → 18h00')).toBeInTheDocument();
  });

  it('sans heure de fin → libellé « Début »', () => {
    wrap(<EventHero event={event()} now={NOW} />);
    expect(screen.getByText('Début')).toBeInTheDocument();
  });

  it('prix payable au club', () => {
    wrap(<EventHero event={event({ price: '15', requirePrepayment: false })} now={NOW} />);
    expect(screen.getByText('15 € · au club')).toBeInTheDocument();
  });

  it('prix payable en ligne', () => {
    wrap(<EventHero event={event({ price: '15', requirePrepayment: true })} now={NOW} />);
    expect(screen.getByText('15 € · en ligne')).toBeInTheDocument();
  });

  it('prix nul ou absent → pas d\'entrée prix', () => {
    wrap(<EventHero event={event({ price: '0' })} now={NOW} />);
    expect(screen.queryByText(/€ ·/)).not.toBeInTheDocument();
  });

  it('affiche le nom de l’organisateur', () => {
    wrap(<EventHero event={event({ organizer: { name: 'Léa Girard', contactable: false } })} now={NOW} />);
    expect(screen.getByText('Organisateur')).toBeInTheDocument();
    expect(screen.getByText('Léa Girard')).toBeInTheDocument();
  });

  it('n’affiche rien quand aucun organisateur n’est désigné', () => {
    wrap(<EventHero event={event({ organizer: null })} now={NOW} />);
    expect(screen.queryByText('Organisateur')).not.toBeInTheDocument();
  });

  // Le bouton n'est PAS gouverné par `contactable` côté hero : la page décide (connecté +
  // contactable + inscrit) et ne passe le handler que dans ce cas. Il faut EN PLUS que le
  // canal choisi soit la messagerie.
  it('affiche « Contacter » seulement quand le handler est fourni', () => {
    const onContact = jest.fn();
    const organizer = { name: 'Léa Girard', contactable: true };
    const messagerie = { messaging: true, phone: null, email: null };
    const { rerender } = wrap(<EventHero event={event({ organizer })} now={NOW} contact={messagerie} />);
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();

    rerender(<ThemeProvider><EventHero event={event({ organizer })} now={NOW} contact={messagerie} onContactOrganizer={onContact} /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Contacter' }));
    expect(onContact).toHaveBeenCalled();
  });

  it('téléphone seul → le numéro en lien tel:, et pas de bouton', () => {
    wrap(<EventHero event={event({ organizer: { name: 'Léa Girard', contactable: true } })} now={NOW}
      contact={{ messaging: false, phone: '06 12 34 56 78', email: null }} onContactOrganizer={jest.fn()} />);
    expect(screen.getByRole('link', { name: '06 12 34 56 78' })).toHaveAttribute('href', 'tel:0612345678');
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
  });

  // Les canaux sont cumulables côté organisateur aussi.
  it('messagerie + email → le bouton ET le lien, sur la même tuile', () => {
    wrap(<EventHero event={event({ organizer: { name: 'Léa Girard', contactable: true } })} now={NOW}
      contact={{ messaging: true, phone: null, email: 'lea@palova.fr' }} onContactOrganizer={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Contacter' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'lea@palova.fr' })).toHaveAttribute('href', 'mailto:lea@palova.fr');
    expect(screen.getAllByText('Organisateur')).toHaveLength(1);
  });

  // Les canaux arrivent par un appel authentifié, donc après le premier rendu : tant qu'ils
  // sont inconnus, ni bouton ni lien — sinon « Contacter » disparaîtrait sous les yeux d'un
  // inscrit dont l'organisateur a décoché la messagerie.
  it('canaux pas encore connus → ni bouton ni lien, juste le nom', () => {
    wrap(<EventHero event={event({ organizer: { name: 'Léa Girard', contactable: true } })} now={NOW}
      onContactOrganizer={jest.fn()} />);
    expect(screen.getByText('Léa Girard')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Contacter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

// Décision d'Emil du 2026-09-30 : l'event reprend le dessin de la fiche tournoi, SANS le liseré
// latéral — que seul le tournoi garde.
describe('EventHero — le dessin de la fiche tournoi, sans liseré', () => {
  it("aucun liseré sur l'en-tête d'un event", () => {
    const { container } = wrap(<EventHero event={event()} now={NOW} />);
    expect(container.querySelector('.tp-hero')).not.toBeNull();
    expect(container.querySelector('[data-club-stripe]')).toBeNull();
  });
});
