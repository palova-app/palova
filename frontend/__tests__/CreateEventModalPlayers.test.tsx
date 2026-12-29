import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { CreateEventModal } from '../components/admin/planning/CreateEventModal';
import { props } from '../testUtils/createEventProps';

function mount(over: Parameters<typeof props>[0] = {}) {
  const p = props(over);
  render(<ThemeProvider><CreateEventModal {...p} /></ThemeProvider>);
  return p;
}

const CREATE = { name: /Créer l'événement/ };
const seats = () => screen.getAllByRole('button', { name: /Place libre/ });

/** Pose un membre sur la première place libre (la liste ne s'ouvre qu'au focus du champ). */
function seat(name: string) {
  fireEvent.click(seats()[0]);
  fireEvent.focus(screen.getByPlaceholderText(/Chercher un membre/));
  fireEvent.click(screen.getByText(name));
}

describe('CreateEventModal — les joueurs', () => {
  // ⚠️ La capacité vient du terrain (`playerCount(attributes.format)`), jamais un 4 en dur : un
  // padel simple en tient 2, et un court de tennis aussi.
  it('un terrain de padel double offre 4 places', () => {
    mount();
    expect(seats()).toHaveLength(4);
  });

  it('la première place occupée est le TITULAIRE, pas un champ à part', () => {
    mount();
    seat('Jean Dupont');
    expect(screen.getByText('Titulaire')).toBeInTheDocument();
    expect(seats()).toHaveLength(3);
  });

  it('soumet le titulaire ET les partenaires, dans l’ordre des places', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    seat('Marie Martin');
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      holder: expect.objectContaining({ userId: 'u1' }),
      players: [expect.objectContaining({ userId: 'u2' })],
    }));
  });

  it('retirer une place la rend libre et la sort de la soumission', () => {
    const { onSubmit } = mount();
    seat('Jean Dupont');
    fireEvent.click(screen.getByRole('button', { name: 'Retirer Jean Dupont' }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ holder: null, players: [] }));
  });

  // ⚠️ Un invité n'a PAS d'email : c'est le cas banal du comptoir. Le serveur lui fabrique une
  // adresse de synthèse (`invites.palova.invalid`), refusée au transport.
  it('un invité se crée avec nom et téléphone, sans email', async () => {
    const createForResa = jest.fn().mockResolvedValue({
      tempPassword: null, existed: false,
      member: { id: 'mem-9', userId: 'u9', firstName: 'Camille', lastName: 'Roux', email: 'invite-x@invites.palova.invalid' },
    });
    mount({ createForResa });
    fireEvent.click(seats()[0]);
    fireEvent.click(screen.getByRole('button', { name: /Créer un joueur/ }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Camille' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Roux' } });
    fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '0612345678' } });
    // ⚠️ Le libellé du bouton bascule dès que l'email est vide et le téléphone rempli.
    fireEvent.click(screen.getByRole('button', { name: /Créer l’invité/ }));

    await waitFor(() => expect(createForResa).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Camille', lastName: 'Roux', phone: '0612345678' }),
    ));
    expect(createForResa.mock.calls[0][0].email).toBeFalsy();
    // L'adresse de synthèse se lit à l'écran : la place dit « invité ».
    expect(await screen.findByText(/· invité/)).toBeInTheDocument();
  });

  it('« Prévenir les joueurs » n’apparaît qu’avec au moins un joueur, coché par défaut', () => {
    const { onSubmit } = mount();
    expect(screen.queryByRole('switch', { name: /Prévenir/ })).toBeNull();
    seat('Jean Dupont');
    const sw = screen.getByRole('switch', { name: /Prévenir/ });
    expect(sw).toBeChecked();
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ notify: true }));
  });

  it('sans joueur, on ne prévient personne', () => {
    const { onSubmit } = mount();
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ notify: false }));
  });

  it('la part par joueur apparaît dès qu’il y a du monde', () => {
    mount();
    seat('Jean Dupont');
    seat('Marie Martin');
    expect(screen.getByText(/13 € par joueur/)).toBeInTheDocument();
  });
});

describe('CreateEventModal — la note interne', () => {
  it('est transmise à la soumission, et se présente comme réservée à l’équipe', () => {
    const { onSubmit } = mount();
    fireEvent.change(screen.getByLabelText('Note interne'), { target: { value: 'clé au comptoir' } });
    expect(screen.getByText(/jamais par les joueurs/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ notes: 'clé au comptoir' }));
  });
});

describe('CreateEventModal — enchaîner', () => {
  it('« Créer et enchaîner » soumet avec chain, le bouton principal sans', () => {
    const { onSubmit } = mount();
    fireEvent.click(screen.getByRole('button', { name: /enchaîner/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ chain: true }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ chain: false }));
  });

  // Une série se crée d'un bloc : « enchaîner » n'y veut rien dire.
  it('« Créer et enchaîner » disparaît sur une série', () => {
    mount();
    fireEvent.click(screen.getByRole('switch', { name: /Répéter ce créneau/ }));
    expect(screen.queryByRole('button', { name: /enchaîner/ })).toBeNull();
  });

  it('⌘/Ctrl + ↵ vaut le bouton principal', () => {
    const { onSubmit } = mount();
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ chain: false }));
  });
});
