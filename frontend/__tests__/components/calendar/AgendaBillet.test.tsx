import { render, screen } from '@testing-library/react';
import { AgendaBillet } from '../../../components/calendar/AgendaBillet';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

function renderBillet(over: Partial<React.ComponentProps<typeof AgendaBillet>> = {}) {
  return render(
    <ThemeProvider>
      <AgendaBillet
        accent="#ff7a4d"
        kindIcon="calendar"
        kindLabel="Réservation"
        timeLabel="17h00–18h30"
        title="Terrain 3"
        clubLabel="Padel Confluence Lyon"
        {...over}
      />
    </ThemeProvider>,
  );
}

describe('AgendaBillet', () => {
  it('rend le bandeau teinté à `accent`, l\'horaire, le titre et le club', () => {
    const { container } = renderBillet();
    const band = container.querySelector('[data-agenda-band]');
    expect(band).toBeInTheDocument();
    expect(band?.getAttribute('style')).toContain('#ff7a4d');
    expect(screen.getByText('17h00–18h30')).toBeInTheDocument();
    expect(screen.getByText('Terrain 3')).toBeInTheDocument();
    expect(screen.getByText('Padel Confluence Lyon')).toBeInTheDocument();
  });

  it('dayLabel absent → la ligne jour n\'est pas rendue', () => {
    renderBillet();
    // Aucune ligne de jour distincte de l'horaire quand dayLabel n'est pas fourni.
    expect(screen.queryByText(/JUIL|juil/)).not.toBeInTheDocument();
  });

  it('dayLabel fourni → rendu sous l\'horaire', () => {
    renderBillet({ dayLabel: 'jeu. 25 juil. · 1 h 30' });
    expect(screen.getByText('jeu. 25 juil. · 1 h 30')).toBeInTheDocument();
  });

  it('la tuile d\'icône porte le type en title (nom accessible)', () => {
    renderBillet();
    expect(screen.getByTitle('Réservation')).toBeInTheDocument();
  });

  it('status/chips/children sont rendus quand fournis', () => {
    renderBillet({
      status: <span>2 places</span>,
      chips: <span>Niveau 3 à 5</span>,
      children: <div>Corps additionnel</div>,
    });
    expect(screen.getByText('2 places')).toBeInTheDocument();
    expect(screen.getByText('Niveau 3 à 5')).toBeInTheDocument();
    expect(screen.getByText('Corps additionnel')).toBeInTheDocument();
  });

  it('href fourni → toute la carte devient un lien', () => {
    const { container } = renderBillet({ href: '/parties/xyz' });
    const link = container.querySelector('a[href="/parties/xyz"]');
    expect(link).toBeInTheDocument();
    expect(link?.textContent).toContain('Terrain 3');
  });

  it('sans href → un simple div (pas de lien)', () => {
    const { container } = renderBillet();
    expect(container.querySelector('a')).not.toBeInTheDocument();
  });

  it('past → opacité réduite', () => {
    const { container } = renderBillet({ past: true });
    const card = container.firstChild as HTMLElement;
    expect(card).toHaveStyle('opacity: 0.7');
  });

  it('pastMark → pastille « Terminé » dans le bandeau, à côté du statut', () => {
    const { container } = renderBillet({ past: true, pastMark: true, status: <span>Inscrit</span> });
    expect(screen.getByText('Terminé')).toBeInTheDocument();
    expect(container.querySelector('[data-agenda-band]')?.textContent).toContain('Terminé');
    expect(screen.getByText('Inscrit')).toBeInTheDocument();
  });

  it('sans pastMark → aucune pastille « Terminé » (l\'opacité seule marque le passé)', () => {
    renderBillet({ past: true });
    expect(screen.queryByText('Terminé')).not.toBeInTheDocument();
  });
});
