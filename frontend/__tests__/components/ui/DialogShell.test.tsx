import { Z } from '../../../lib/theme/theme';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { DialogShell } from '../../../components/ui/DialogShell';

describe('échelle de z-index', () => {
  it('la confirmation passe au-dessus du dialogue, le barrage au-dessus de tout', () => {
    expect(Z.dialog).toBeLessThan(Z.menu);
    expect(Z.menu).toBeLessThan(Z.confirm);
    expect(Z.confirm).toBeLessThan(Z.gate);
  });
});

function open(props: Partial<React.ComponentProps<typeof DialogShell>> = {}) {
  const onClose = jest.fn();
  render(
    <ThemeProvider>
      <DialogShell title="Modifier le tournoi" onClose={onClose} footer={<button>Enregistrer</button>} {...props}>
        <input aria-label="Nom" />
      </DialogShell>
    </ThemeProvider>,
  );
  return { onClose };
}

describe('DialogShell — structure', () => {
  it('rend un dialogue nommé par son titre', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Modifier le tournoi' })).toBeInTheDocument();
  });

  it('rend le pied hors du conteneur défilant', () => {
    open();
    const body = screen.getByTestId('dialog-body');
    expect(body).toContainElement(screen.getByLabelText('Nom'));
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Enregistrer' }));
  });

  it('le bouton ✕ ferme', () => {
    const { onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('le clic sur le voile ferme', () => {
    const { onClose } = open();
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    expect(onClose).toHaveBeenCalled();
  });

  it('Échap ferme', () => {
    const { onClose } = open();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('l’erreur est rendue dans le pied, avec role="alert"', () => {
    open({ error: 'Ce membre n’est pas juge-arbitre.' });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Ce membre n’est pas juge-arbitre.');
    expect(screen.getByTestId('dialog-body')).not.toContainElement(alert);
  });
});

describe('DialogShell — garde et effets', () => {
  it('sans dirty, le voile ferme directement', () => {
    const { onClose } = open({ dirty: false });
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    expect(onClose).toHaveBeenCalled();
  });

  it('avec dirty, le voile demande confirmation au lieu de fermer', () => {
    const { onClose } = open({ dirty: true });
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Abandonner les modifications/)).toBeInTheDocument();
  });

  it('confirmer l’abandon ferme le dialogue', () => {
    const { onClose } = open({ dirty: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Abandonner' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('renoncer à l’abandon laisse le dialogue ouvert', () => {
    const { onClose } = open({ dirty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuer la saisie' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Modifier le tournoi' })).toBeInTheDocument();
  });

  it('verrouille le défilement du fond, et le rend au démontage', () => {
    const { unmount } = render(
      <ThemeProvider>
        <DialogShell title="T" onClose={jest.fn()}><span /></DialogShell>
      </ThemeProvider>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('donne le focus au dialogue, pas au premier champ (clavier mobile)', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Modifier le tournoi' })).toHaveFocus();
  });

  it('rend le focus au déclencheur à la fermeture', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Modifier';
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(
      <ThemeProvider>
        <DialogShell title="T" onClose={jest.fn()}><input aria-label="Nom" /></DialogShell>
      </ThemeProvider>,
    );
    expect(trigger).not.toHaveFocus();
    unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('Tab boucle du dernier élément focusable au premier', () => {
    open();
    const focusables = screen.getByRole('dialog', { name: 'Modifier le tournoi' })
      .querySelectorAll<HTMLElement>('button, input');
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(focusables[0]).toHaveFocus();
  });
});

// Revue indépendante : la confirmation d'abandon (sœur du panneau, cf. contrat) était hors
// de portée du piège de focus du panneau — Échap et Tab restaient captés par le panneau au
// lieu de piloter/laisser passer vers la confirmation. WCAG 2.1.2 (pas de piège clavier).
describe('DialogShell — piège clavier quand la confirmation est ouverte', () => {
  it('avec dirty, Échap puis Échap ferme la confirmation sans fermer le dialogue', () => {
    const { onClose } = open({ dirty: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText(/Abandonner les modifications/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText(/Abandonner les modifications/)).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Modifier le tournoi' })).toBeInTheDocument();
  });

  it('le piège Tab du panneau se suspend tant que la confirmation est ouverte', () => {
    open({ dirty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' })); // dirty -> ouvre la confirmation
    const focusables = screen.getByRole('dialog', { name: 'Modifier le tournoi' })
      .querySelectorAll<HTMLElement>('button, input');
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    // Sans la garde, le piège du panneau renvoyait vers son premier focusable, empêchant
    // Tab d'atteindre les boutons de la confirmation (sœur du panneau dans le DOM).
    expect(last).toHaveFocus();
  });
});

describe('DialogShell — pied en render-prop (contourner la garde)', () => {
  it('un bouton du pied qui utilise requestClose passe par la garde de saisie', () => {
    const { onClose } = open({
      dirty: true,
      footer: (requestClose: () => void) => <button onClick={requestClose}>Annuler</button>,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Abandonner les modifications/)).toBeInTheDocument();
  });

  it('sans dirty, le même bouton ferme directement', () => {
    const { onClose } = open({
      dirty: false,
      footer: (requestClose: () => void) => <button onClick={requestClose}>Annuler</button>,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('DialogShell — défauts mineurs', () => {
  it('le bouton ✕ est de type "button" (ne doit jamais soumettre un formulaire englobant)', () => {
    open();
    expect(screen.getByRole('button', { name: 'Fermer' })).toHaveAttribute('type', 'button');
  });

  it('sans pied ni erreur, le corps récupère le safe-area-inset-bottom (bas d’iOS)', () => {
    render(
      <ThemeProvider>
        <DialogShell title="T" onClose={jest.fn()}><input aria-label="Nom" /></DialogShell>
      </ThemeProvider>,
    );
    expect(screen.getByTestId('dialog-body').style.padding).toContain('env(safe-area-inset-bottom)');
  });
});

describe('DialogShell — trous de couverture', () => {
  it('la confirmation est sœur du panneau, pas dedans', () => {
    open({ dirty: true });
    fireEvent.click(screen.getByTestId('dialog-overlay'));
    const panel = screen.getByRole('dialog', { name: 'Modifier le tournoi' });
    expect(panel).not.toContainElement(screen.getByRole('button', { name: 'Abandonner' }));
  });

  it('le corps défile verticalement', () => {
    open();
    expect(screen.getByTestId('dialog-body')).toHaveStyle({ overflowY: 'auto' });
  });

  it('le conteneur racine porte le z-index Z.dialog', () => {
    open();
    const root = screen.getByTestId('dialog-overlay').parentElement as HTMLElement;
    expect(root).toHaveStyle({ zIndex: String(Z.dialog) });
  });

  describe('variante desktop (matchMedia surchargé)', () => {
    const realMatchMedia = window.matchMedia;
    beforeEach(() => {
      window.matchMedia = ((query: string) => ({
        matches: true, media: query, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia;
    });
    afterEach(() => { window.matchMedia = realMatchMedia; });

    it('largeur plafonnée à `width`px (94vw) et coins arrondis', () => {
      open({ width: 700 });
      const panel = screen.getByRole('dialog', { name: 'Modifier le tournoi' });
      expect(panel).toHaveStyle({ width: 'min(700px, 94vw)', borderRadius: '20px' });
    });

    it('hauteur plafonnée à 90vh', () => {
      open();
      const panel = screen.getByRole('dialog', { name: 'Modifier le tournoi' });
      expect(panel).toHaveStyle({ maxHeight: '90vh' });
    });
  });
});
