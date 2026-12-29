import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { PlayerPicker } from '../../../components/admin/PlayerPicker';
import type { Member } from '../../../lib/api';

const members: Member[] = [
  { id: 'mb-1', userId: 'u-1', firstName: 'Jean', lastName: 'Dupont', email: 'jean@x.fr', phone: null, isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null, avatarUrl: null, level: { level: 6.2, tier: 'Confirmé', isProvisional: false, reliability: 82 } },
  { id: 'mb-2', userId: 'u-2', firstName: 'Marie', lastName: 'Curie', email: 'marie@x.fr', phone: null, isSubscriber: false, membershipNo: null, status: 'ACTIVE', note: null },
];

function setup(over: Partial<React.ComponentProps<typeof PlayerPicker>> = {}) {
  const onSelect = jest.fn();
  const onClear  = jest.fn();
  const onCreate = jest.fn().mockResolvedValue({ tempPassword: 'abc12345', existed: false, userId: 'u-new', member: members[0] });
  render(
    <ThemeProvider>
      <PlayerPicker members={members} value={null} onSelect={onSelect} onClear={onClear} onCreate={onCreate} {...over} />
    </ThemeProvider>,
  );
  return { onSelect, onClear, onCreate };
}

// Ouvre la feuille depuis le déclencheur fermé (bouton, jamais un champ tapable).
const openSheet = () => fireEvent.click(screen.getByRole('button', { name: /Rechercher un joueur/ }));

// ⚠️ En feuille (mode par défaut, 2026-09-01), même chrome que `AssociateMemberPicker` /
// `AddPlayerSheet` : le déclencheur OUVRE une feuille modale, la recherche vit dedans. Le mode
// `inline` (encart en place, réservé à `CreateEventModal` — imbriqué dans un `DialogShell`) a
// sa propre suite plus bas.
describe('PlayerPicker — feuille (défaut)', () => {
  it('le déclencheur est un BOUTON (jamais un champ tapable) qui ouvre une feuille modale', () => {
    setup();
    const trigger = screen.getByRole('button', { name: /Rechercher un joueur/ });
    expect(trigger.tagName).toBe('BUTTON');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Ajouter un joueur' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Rechercher un membre…')).toBeInTheDocument();
  });

  it('filtre les membres et sélectionne au clic', () => {
    const { onSelect } = setup();
    openSheet();
    fireEvent.change(screen.getByPlaceholderText('Rechercher un membre…'), { target: { value: 'mar' } });
    fireEvent.click(screen.getByRole('button', { name: /Marie Curie/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-2' }));
  });

  it('choisir un membre referme la feuille', () => {
    setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: /Marie Curie/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sélection d\'un membre existant : bandeau « Sélection… » tant que l\'appelant est busy (pas figé)', () => {
    const onSelect = jest.fn();
    const { rerender } = render(
      <ThemeProvider><PlayerPicker members={members} value={null} onSelect={onSelect} onClear={jest.fn()} onCreate={jest.fn()} busy={false} /></ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Rechercher un joueur/ }));
    fireEvent.click(screen.getByRole('button', { name: /Marie Curie/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-2' }));
    // Le parent passe busy=true dès le clic (synchrone, avant résolution réseau).
    rerender(
      <ThemeProvider><PlayerPicker members={members} value={null} onSelect={onSelect} onClear={jest.fn()} onCreate={jest.fn()} busy /></ThemeProvider>,
    );
    expect(screen.getByText('Sélection…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rechercher un joueur/ })).not.toBeInTheDocument();
    // Résolution réseau → le parent repasse busy=false : le bandeau disparaît (repli sur le
    // déclencheur tant que `value` n'a pas encore été mis à jour par le parent).
    rerender(
      <ThemeProvider><PlayerPicker members={members} value={null} onSelect={onSelect} onClear={jest.fn()} onCreate={jest.fn()} busy={false} /></ThemeProvider>,
    );
    expect(screen.queryByText('Sélection…')).not.toBeInTheDocument();
  });

  it('la feuille se ferme par ✕ ou par Échap, jamais par un clic à côté qui ferait perdre la saisie', () => {
    setup();
    openSheet();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    openSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('affiche la pastille de niveau dans la liste (look annuaire du front)', () => {
    setup();
    openSheet();
    expect(screen.getByText('6.2')).toBeInTheDocument();
  });

  it('affiche le joueur sélectionné et « Changer » ouvre la feuille', () => {
    const { onClear } = setup({ value: { firstName: 'Jean', lastName: 'Dupont' } });
    expect(screen.getByText('Jean Dupont')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Changer'));
    expect(onClear).toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('« + Créer un joueur » vit DANS la feuille, pré-rempli depuis la recherche', () => {
    setup();
    openSheet();
    fireEvent.change(screen.getByPlaceholderText('Rechercher un membre…'), { target: { value: 'Paul Martin' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    expect((screen.getByLabelText('Prénom') as HTMLInputElement).value).toBe('Paul');
    expect((screen.getByLabelText('Nom') as HTMLInputElement).value).toBe('Martin');
    expect(screen.getByRole('dialog')).toBeInTheDocument();   // la création reste dans la feuille
  });

  it('refuse la création sans email', () => {
    const { onCreate } = setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByText(/requis/)).toBeInTheDocument();
  });

  it('crée un joueur et affiche le mot de passe temporaire', async () => {
    const { onCreate } = setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Paul', lastName: 'Martin', email: 'paul@x.fr' }),
    ));
    expect(await screen.findByText(/mot de passe temporaire à transmettre : abc12345/)).toBeInTheDocument();
  });

  // ⚠️ Le mot de passe temporaire doit rester lisible même une fois la feuille refermée
  // (l'opérateur doit pouvoir le recopier) : `Fermer` ne l'efface jamais.
  it('le message de création reste affiché même après avoir refermé la feuille', async () => {
    setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    await screen.findByText(/mot de passe temporaire à transmettre : abc12345/);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/mot de passe temporaire à transmettre : abc12345/)).toBeInTheDocument();
  });

  it('message « rattaché » si le compte existait déjà', async () => {
    const onCreate = jest.fn().mockResolvedValue({ tempPassword: null, existed: true, userId: 'u-1', member: members[0] });
    setup({ onCreate });
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    expect(await screen.findByText(/rattaché au club/)).toBeInTheDocument();
  });

  // ⚠️ Sans sexe, le joueur créé ici naît `sex: null` et se voit refuser l'entrée d'une partie
  // Féminine ou Mixte (`SEX_REQUIRED`) — même liste que partout ailleurs sur le site.
  it('le formulaire de création porte le sexe (facultatif) et le transmet', async () => {
    const { onCreate } = setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Femme' }));
    fireEvent.click(screen.getByText('Créer le joueur'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ sex: 'FEMALE' })));
  });

  it('sexe non renseigné : la clé n\'est pas envoyée', async () => {
    const { onCreate } = setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: '+ Créer un joueur' }));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('sex');
  });
});

// ⚠️ Réservé aux pickers imbriqués dans un `DialogShell` (Échap y fermerait déjà tout) :
// `CreateEventModal` est le seul appelant. Comportement INCHANGÉ depuis le 2026-08-31.
describe('PlayerPicker — inline (encart en place, imbriqué dans un dialogue)', () => {
  it('affiche une loupe dans le champ de recherche, pas de feuille', () => {
    setup({ inline: true });
    expect(screen.getByTestId('player-search-loupe').querySelector('svg')).toBeInTheDocument();
    fireEvent.focus(screen.getByPlaceholderText('Rechercher un joueur…'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/Marie Curie/)).toBeInTheDocument();
  });

  it('filtre les membres et sélectionne au clic', () => {
    const { onSelect } = setup({ inline: true });
    fireEvent.change(screen.getByPlaceholderText('Rechercher un joueur…'), { target: { value: 'mar' } });
    fireEvent.click(screen.getByText(/Marie Curie/));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-2' }));
  });

  it('la liste vit dans le flux : elle ne se referme plus au blur, seul « Fermer » la ferme', () => {
    setup({ inline: true });
    const field = screen.getByPlaceholderText('Rechercher un joueur…');
    fireEvent.focus(field);
    expect(screen.getByText(/Marie Curie/)).toBeInTheDocument();
    fireEvent.blur(field);
    expect(screen.getByText(/Marie Curie/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Fermer'));
    expect(screen.queryByText(/Marie Curie/)).not.toBeInTheDocument();
  });

  it('« Fermer » vide aussi la recherche', () => {
    setup({ inline: true });
    const field = screen.getByPlaceholderText('Rechercher un joueur…') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'mar' } });
    fireEvent.click(screen.getByText('Fermer'));
    expect(field.value).toBe('');
    expect(screen.queryByText(/Marie Curie/)).not.toBeInTheDocument();
  });

  it('crée un joueur, en place, et affiche le mot de passe temporaire', async () => {
    const { onCreate } = setup({ inline: true });
    fireEvent.click(screen.getByText('+ Créer un joueur'));
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Paul' } });
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Martin' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'paul@x.fr' } });
    fireEvent.click(screen.getByText('Créer le joueur'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Paul', lastName: 'Martin', email: 'paul@x.fr' }),
    ));
    expect(await screen.findByText(/mot de passe temporaire à transmettre : abc12345/)).toBeInTheDocument();
  });
});
