import { render, screen, fireEvent } from '@testing-library/react';
import { AttachmentPicker } from '@/components/support/AttachmentPicker';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

function wrap(files: File[]) {
  const onChange = jest.fn();
  render(<ThemeProvider><AttachmentPicker files={files} onChange={onChange} /></ThemeProvider>);
  return onChange;
}

const makeFile = (name: string, size: number, type: string) => new File([new Uint8Array(size)], name, { type });

describe('AttachmentPicker', () => {
  it('ajoute un fichier valide', () => {
    const onChange = wrap([]);
    const input = screen.getByLabelText('Ajouter une pièce jointe') as HTMLInputElement;
    const file = makeFile('a.png', 1024, 'image/png');
    fireEvent.change(input, { target: { files: [file] } });
    expect(onChange).toHaveBeenCalledWith([file]);
  });

  it('retire un fichier de la liste', () => {
    const file = makeFile('a.png', 1024, 'image/png');
    const onChange = wrap([file]);
    fireEvent.click(screen.getByRole('button', { name: 'Retirer a.png' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('cache le bouton d’ajout une fois 3 fichiers atteints', () => {
    const three = [makeFile('a.png', 10, 'image/png'), makeFile('b.png', 10, 'image/png'), makeFile('c.png', 10, 'image/png')];
    wrap(three);
    expect(screen.queryByRole('button', { name: '+ Joindre un fichier' })).not.toBeInTheDocument();
  });

  it('refuse un fichier de plus de 5 Mo', () => {
    const onChange = wrap([]);
    const input = screen.getByLabelText('Ajouter une pièce jointe') as HTMLInputElement;
    const big = makeFile('big.png', 5 * 1024 * 1024 + 1, 'image/png');
    fireEvent.change(input, { target: { files: [big] } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('5 Mo maximum par fichier.');
  });

  it('refuse un type non supporté', () => {
    const onChange = wrap([]);
    const input = screen.getByLabelText('Ajouter une pièce jointe') as HTMLInputElement;
    const gif = makeFile('a.gif', 10, 'image/gif');
    fireEvent.change(input, { target: { files: [gif] } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Formats acceptés : JPEG, PNG, WebP, PDF.');
  });
});
