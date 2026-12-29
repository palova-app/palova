import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { SheetShell } from '@/components/ui/SheetShell';

describe('SheetShell', () => {
  it('rend un dialogue avec son contenu', () => {
    render(
      <ThemeProvider>
        <SheetShell onClose={jest.fn()} label="Ma feuille">
          <p>Contenu</p>
        </SheetShell>
      </ThemeProvider>
    );
    expect(screen.getByRole('dialog', { name: 'Ma feuille' })).toBeInTheDocument();
    expect(screen.getByText('Contenu')).toBeInTheDocument();
  });

  it('ferme sur Échap et sur clic overlay', () => {
    const onClose = jest.fn();
    const { container } = render(
      <ThemeProvider>
        <SheetShell onClose={onClose} label="Ma feuille">
          <p>Contenu</p>
        </SheetShell>
      </ThemeProvider>
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector('[data-overlay]')!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('SheetShell au clavier', () => {
  it('focalise le panneau, fait tourner Tab dans les deux sens et rend le focus au déclencheur', async () => {
    const user = userEvent.setup();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(
      <ThemeProvider>
        <SheetShell onClose={jest.fn()} label="Actions">
          <input aria-label="Nom" />
          <button disabled>Désactivé</button>
          <button hidden>Caché</button>
          <button tabIndex={-1}>Sauté</button>
          <button>Terminer</button>
        </SheetShell>
      </ThemeProvider>,
    );
    const panel = screen.getByRole('dialog', { name: 'Actions' });
    const first = screen.getByRole('textbox', { name: 'Nom' });
    const last = screen.getByRole('button', { name: 'Terminer' });
    expect(panel).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('ne reprend pas le focus à un champ autoFocus du contenu, et le rend quand même au déclencheur', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(
      <ThemeProvider>
        <SheetShell onClose={jest.fn()} label="Recherche">
          <input aria-label="Rechercher un membre" autoFocus />
        </SheetShell>
      </ThemeProvider>,
    );
    expect(screen.getByRole('textbox', { name: 'Rechercher un membre' })).toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('garde le focus sur le panneau quand il n’a aucun contrôle', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider><SheetShell onClose={jest.fn()} label="Information"><p>Contenu</p></SheetShell></ThemeProvider>);
    const panel = screen.getByRole('dialog', { name: 'Information' });
    await user.tab();
    expect(panel).toHaveFocus();
    await user.tab({ shift: true });
    expect(panel).toHaveFocus();
  });
});
