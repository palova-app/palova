import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { useDirtyForm } from '../../../lib/hooks/useDirtyForm';

function Harness({ ignore }: { ignore?: string[] }) {
  const [form, setForm] = useState({ name: 'Open', groupChatEnabled: true });
  const dirty = useDirtyForm(form, ignore);
  return (
    <div>
      <span data-testid="dirty">{dirty ? 'sale' : 'propre'}</span>
      <button onClick={() => setForm({ ...form, name: 'Open 2' })}>renommer</button>
      <button onClick={() => setForm({ ...form, groupChatEnabled: !form.groupChatEnabled })}>chat</button>
      <button onClick={() => setForm({ ...form, name: 'Open' })}>revenir</button>
    </div>
  );
}

it('propre au montage', () => {
  render(<Harness />);
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');
});

it('sale après modification d’un champ suivi', () => {
  render(<Harness />);
  fireEvent.click(screen.getByText('renommer'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('sale');
});

it('redevient propre si la valeur d’origine est restaurée', () => {
  render(<Harness />);
  fireEvent.click(screen.getByText('renommer'));
  fireEvent.click(screen.getByText('revenir'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');
});

it('reste propre quand seule une clé exclue change', () => {
  render(<Harness ignore={['groupChatEnabled']} />);
  fireEvent.click(screen.getByText('chat'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');
});

it('sans exclusion, la même clé rend bien le formulaire sale', () => {
  render(<Harness />);
  fireEvent.click(screen.getByText('chat'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('sale');
});

// Reproduit le cycle ouverture/fermeture d'un DialogShell : le composant appelant (la page)
// reste monté en permanence, seul `form` bascule entre `null` (fermé) et un objet (ouvert).
// Le hook doit se re-baseliner à chaque ouverture, pas figer son instantané au tout premier
// rendu de la PAGE (où `form` vaut encore `null`).
function ReopenHarness() {
  const [form, setForm] = useState<{ name: string } | null>(null);
  const dirty = useDirtyForm(form);
  return (
    <div>
      <span data-testid="dirty">{dirty ? 'sale' : 'propre'}</span>
      <button onClick={() => setForm({ name: 'Babolat' })}>ouvrir</button>
      <button onClick={() => setForm((f) => (f ? { ...f, name: 'Babolat modifié' } : f))}>renommer</button>
      <button onClick={() => setForm(null)}>fermer</button>
      <button onClick={() => setForm({ name: 'Decathlon' })}>rouvrir avec un autre objet</button>
    </div>
  );
}

it('réarme la garde à chaque ouverture (form: null -> objet -> édition -> null -> objet)', () => {
  render(<ReopenHarness />);
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');

  // Ouverture du formulaire (form passe de null à un objet rempli) : ce n'est PAS une
  // modification, l'instantané doit se prendre à CE moment-là, pas avant.
  fireEvent.click(screen.getByText('ouvrir'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');

  // Une vraie frappe rend bien le formulaire sale.
  fireEvent.click(screen.getByText('renommer'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('sale');

  // Fermeture (form redevient null) puis réouverture avec un autre objet : la garde doit
  // être repartie à zéro, pas comparer le nouvel objet à l'instantané de la session précédente.
  fireEvent.click(screen.getByText('fermer'));
  fireEvent.click(screen.getByText('rouvrir avec un autre objet'));
  expect(screen.getByTestId('dirty')).toHaveTextContent('propre');
});
