import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { CreateEventModal } from '../components/admin/planning/CreateEventModal';
import { props, RESOURCES } from '../testUtils/createEventProps';
import type { AdminResource } from '../lib/api';

function mount(over: Parameters<typeof props>[0] = {}) {
  const p = props(over);
  render(<ThemeProvider><CreateEventModal {...p} /></ThemeProvider>);
  return p;
}

const CREATE = { name: /Créer l'événement/ };
const OPEN = { name: /Ouvrir les places restantes/ };
const seats = () => screen.getAllByRole('button', { name: /Place libre/ });

/** Pose un membre sur la première place libre (la liste ne s'ouvre qu'au focus du champ). */
function seat(name: string) {
  fireEvent.click(seats()[0]);
  fireEvent.focus(screen.getByPlaceholderText(/Chercher un membre/));
  fireEvent.click(screen.getByText(name));
}

const openIt = () => fireEvent.click(screen.getByRole('switch', OPEN));

describe('CreateEventModal — ouvrir les places restantes', () => {
  // ⚠️ Sans titulaire, une partie ouverte n'a ni organisateur ni clé de répartition du prix :
  // le serveur refuse (OPEN_MATCH_NEEDS_HOLDER). Offrir le geste ici serait un cul-de-sac.
  it('rien à ouvrir tant qu aucun titulaire n est posé', () => {
    mount();
    expect(screen.queryByRole('switch', OPEN)).toBeNull();
  });

  it('le geste apparaît dès qu un titulaire occupe une place', () => {
    mount();
    seat('Jean Dupont');
    expect(screen.getByRole('switch', OPEN)).toBeInTheDocument();
  });

  // ⚠️ Sur un terrain COMPLET, « ouvrir » ne veut rien dire — et un bloc qui reste là se lit
  // comme un réglage qu'on aurait oublié de remplir.
  it('disparaît quand le terrain est plein', () => {
    // Un padel SIMPLE tient 2 places : deux joueurs suffisent à le remplir.
    mount({ resources: [{ ...RESOURCES[0], attributes: { format: 'single' } } as AdminResource] });
    seat('Jean Dupont');
    expect(screen.getByRole('switch', OPEN)).toBeInTheDocument();
    seat('Marie Martin');
    expect(screen.queryByRole('switch', OPEN)).toBeNull();
  });

  it('n émet rien tant que le comptoir n a pas coché', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ openMatch: null }));
  });

  it('coché, il émet une ouverture sans fourchette ni genre par défaut', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    openIt();
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      openMatch: { level: null, gender: null },
    }));
  });

  // ⚠️ Le MÊME bloc que l'écran de succès de réservation et la carte de Mon agenda : c'est le
  // même réglage, il doit se présenter pareil (`MatchFineSettings`).
  it('déplie le genre et la fourchette, comme côté joueur', () => {
    mount();
    seat('Jean Dupont');
    openIt();
    expect(screen.getByText(/Genre de la partie/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Limiter le niveau/ })).toBeInTheDocument();
  });

  it('émet le genre choisi', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    openIt();
    fireEvent.click(screen.getByRole('button', { name: /Mixte/ }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      openMatch: { level: null, gender: 'MIXED' },
    }));
  });

  it('émet la fourchette une fois le niveau limité', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    openIt();
    fireEvent.click(screen.getByRole('switch', { name: /Limiter le niveau/ }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      openMatch: expect.objectContaining({ level: [3, 5] }),
    }));
  });

  // ⚠️ La fourchette n'a pas de sens dans un club qui a coupé le classement — et le serveur
  // l'efface de toute façon (`keepLevel`). Le genre, lui, survit à ce réglage.
  it('club sans classement : pas de fourchette, mais le genre reste', () => {
    mount({ levelEnabled: false });
    seat('Jean Dupont');
    openIt();
    expect(screen.queryByRole('switch', { name: /Limiter le niveau/ })).toBeNull();
    expect(screen.getByText(/Genre de la partie/)).toBeInTheDocument();
  });

  // ⚠️ Un cours, un tournoi ou un événement ne se REJOINT pas : ce sont des créneaux du club,
  // pas des parties de joueurs.
  it('rien à ouvrir sur un type autre que Terrain', () => {
    mount();
    seat('Jean Dupont');
    fireEvent.click(screen.getByRole('button', { name: /Tournoi/ }));
    expect(screen.queryByRole('switch', OPEN)).toBeNull();
  });
});
