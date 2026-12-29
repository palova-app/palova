import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { CreateEventModal } from '../components/admin/planning/CreateEventModal';
import { props } from '../testUtils/createEventProps';

function mount(over: Parameters<typeof props>[0] = {}) {
  const p = props(over);
  render(<ThemeProvider><CreateEventModal {...p} /></ThemeProvider>);
  return p;
}

describe('CreateEventModal — la phrase vivante', () => {
  it('dit le terrain, l’horaire, la durée et le prix, et suit le changement de durée', () => {
    mount();
    const line = screen.getByTestId('create-sentence');
    expect(line).toHaveTextContent('Terrain 1');
    expect(line).toHaveTextContent('08:00 → 09:30');
    expect(line).toHaveTextContent('1 h 30');
    expect(line).toHaveTextContent('26 €');
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    expect(screen.getByTestId('create-sentence')).toHaveTextContent('08:00 → 09:00');
  });

  // ⚠️ Elle remplace l'ancien panneau récapitulatif, qui affichait la date en ISO.
  it('la date y est lisible, jamais en ISO', () => {
    mount();
    const line = screen.getByTestId('create-sentence');
    expect(line).not.toHaveTextContent('2026-');
    expect(line).toHaveTextContent(/août/);
  });

  it('l’intitulé passe devant le terrain dès qu’il est saisi', () => {
    mount();
    fireEvent.change(screen.getByPlaceholderText(/Maintenance/), { target: { value: 'Entretien' } });
    expect(screen.getByTestId('create-sentence')).toHaveTextContent('Entretien · Terrain 1');
  });

  it('annonce le conflit à la place de « Créneau libre », et nomme ce qui gêne', () => {
    mount({ startHour: 10 });
    const line = screen.getByTestId('create-sentence');
    expect(line).toHaveTextContent(/Chevauche Hugo Faure/);
    expect(line).not.toHaveTextContent('Créneau libre');
  });
});

describe('CreateEventModal — l’aperçu du planning', () => {
  it('nomme le terrain et ses voisins, et pose le nouveau créneau', () => {
    mount();
    expect(screen.getByTestId('create-preview')).toHaveTextContent('Terrain 1');
    expect(screen.getByTestId('create-preview')).toHaveTextContent('Hugo Faure');
    expect(screen.getByTestId('create-preview-new')).toHaveTextContent('Nouveau');
    expect(screen.getByTestId('create-preview-new')).toHaveTextContent('08:00 · 1 h 30');
  });

  it('le bloc passe en « Conflit » quand il chevauche', () => {
    mount({ startHour: 10 });
    expect(screen.getByTestId('create-preview-new')).toHaveTextContent('Conflit');
  });
});
