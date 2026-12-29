import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { CreateEventModal } from '../components/admin/planning/CreateEventModal';
import { props } from '../testUtils/createEventProps';

function mount(over: Parameters<typeof props>[0] = {}) {
  const p = props(over);
  render(<ThemeProvider><CreateEventModal {...p} /></ThemeProvider>);
  return p;
}

const CREATE = { name: /Créer l'événement/ };

describe('CreateEventModal — prix & encaissement', () => {
  // ⚠️ Le repli tarif de `dueCents` ne joue QUE pour un COURT : un cours, un tournoi ou un
  // événement créé sans prix était facturé 0 € et ne réapparaissait jamais à la caisse.
  it('un COACHING a lui aussi un champ prix', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Coaching' }));
    expect(screen.getByLabelText('Prix')).toBeInTheDocument();
  });

  it('le tarif du terrain est PRÉ-REMPLI, pas seulement suggéré', () => {
    mount();
    expect(screen.getByLabelText('Prix')).toHaveValue('26,00');
  });

  it('« Offert » demande un motif, met la phrase à « offert » et grise le champ', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Offert' }));
    expect(screen.getByLabelText('Motif')).toBeInTheDocument();
    expect(screen.getByLabelText('Prix')).toBeDisabled();
    expect(screen.getByTestId('create-sentence')).toHaveTextContent('offert');
  });

  it('soumet le prix tapé au format API, et rien dans « offert »', () => {
    const { onSubmit } = mount();
    fireEvent.change(screen.getByLabelText('Prix'), { target: { value: '18,50' } });
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: '18.50', free: null }));
  });

  it('soumet le motif d’offert, et aucun prix', () => {
    const { onSubmit } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Offert' }));
    fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'Terrain impraticable' } });
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      price: '', free: { reason: 'Terrain impraticable' },
    }));
  });

  it('sans rien toucher, c’est le tarif du club qui est soumis (le prix est DÉCIDÉ)', () => {
    const { onSubmit } = mount();
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: '26.00' }));
  });

  it('un moyen d’encaissement choisi est transmis', () => {
    const { onSubmit } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Espèces' }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ payMethod: 'CASH' }));
  });

  it('« Plus tard » est le défaut, et rien n’est encaissé', () => {
    const { onSubmit } = mount();
    expect(screen.getByRole('button', { name: 'Plus tard' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ payMethod: null }));
  });

  // ⚠️ Les moyens viennent du club, MÊME source que la caisse (`counterMethods`) : un moyen que
  // le club a baptisé lui-même part en `OTHER` + `note`, sinon il se relit « Autre » partout.
  it('un moyen nommé par le club part en OTHER avec sa note', () => {
    const { onSubmit } = mount({ customMethods: ['Chèque vacances'] });
    fireEvent.click(screen.getByRole('button', { name: 'Chèque vacances' }));
    fireEvent.click(screen.getByRole('button', CREATE));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payMethod: 'OTHER', payNote: 'Chèque vacances',
    }));
  });
});
