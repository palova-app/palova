import { render, screen, fireEvent } from '@testing-library/react';
import { BirthDateField } from '../../../components/ui/BirthDateField';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

function renderField(value = '', onChange = jest.fn()) {
  render(
    <ThemeProvider>
      <BirthDateField value={value} onChange={onChange} ariaLabel="Date de naissance" />
    </ThemeProvider>,
  );
  return { field: screen.getByLabelText('Date de naissance'), onChange };
}

describe('BirthDateField', () => {
  it('se tape au clavier : aucun calendrier, aucun picker natif', () => {
    const { field } = renderField();
    expect(field).not.toHaveAttribute('type', 'date');
    expect(field).toHaveAttribute('placeholder', 'jj/mm/aaaa');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Ex. 14/03/1985')).toBeInTheDocument();
  });

  it('pose les séparateurs et remonte la clé une fois la date complète', () => {
    const { field, onChange } = renderField();
    fireEvent.change(field, { target: { value: '14' } });
    expect(field).toHaveValue('14/');
    fireEvent.change(field, { target: { value: '14/03' } });
    expect(field).toHaveValue('14/03/');
    expect(onChange).toHaveBeenLastCalledWith('');
    fireEvent.change(field, { target: { value: '14/03/1985' } });
    expect(onChange).toHaveBeenLastCalledWith('1985-03-14');
    expect(screen.getByText(/14 mars 1985/)).toBeInTheDocument();
  });

  it('signale tout de suite une date complète impossible, et ne remonte rien', () => {
    const { field, onChange } = renderField();
    fireEvent.change(field, { target: { value: '31/02/1990' } });
    expect(screen.getByText('Cette date n’existe pas')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('ne crie pas « incomplète » pendant la frappe, seulement une fois le champ quitté', () => {
    const { field } = renderField();
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '14/03' } });
    expect(screen.queryByText('Date incomplète (jj/mm/aaaa)')).toBeNull();
    fireEvent.blur(field);
    expect(screen.getByText('Date incomplète (jj/mm/aaaa)')).toBeInTheDocument();
  });

  it('affiche une valeur existante en jj/mm/aaaa', () => {
    const { field } = renderField('1992-09-04');
    expect(field).toHaveValue('04/09/1992');
    expect(screen.getByText(/4 septembre 1992/)).toBeInTheDocument();
  });
});
