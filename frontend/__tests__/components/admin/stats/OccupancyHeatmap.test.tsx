import { render, screen } from '@testing-library/react';
import { OccupancyHeatmap } from '../../../../components/admin/stats/OccupancyHeatmap';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';

const cell = (weekday: number, hour: number, openMin: number, soldMin: number) =>
  ({ weekday, hour, openMin, soldMin });

const monter = (cells: ReturnType<typeof cell>[], fromHour = 8, toHour = 11) =>
  render(
    <ThemeProvider>
      <OccupancyHeatmap cells={cells} fromHour={fromHour} toHour={toHour} />
    </ThemeProvider>,
  );

describe('OccupancyHeatmap', () => {
  /**
   * ⚠️ Les infobulles sont des `<title>` DANS chaque `<rect>` — la forme correcte pour un
   * SVG, et celle de `DayHourHeatmap`. `getByTitle` ne les trouve pas : sa requête ne couvre
   * que `svg > title`, donc les titres directement sous le `<svg>`. On lit donc le contenu.
   */
  const titres = (c: HTMLElement) => [...c.querySelectorAll('title')].map((t) => t.textContent ?? '');

  // ⚠️ Fermé ≠ 0 %. Une case sans capacité ne dit pas « journée ratée », elle dit « rien
  // n'était en vente » — et ne porte donc AUCUN pourcentage.
  it('une case fermee est annoncee « fermé », jamais « 0 % »', () => {
    const { container } = monter([cell(1, 8, 0, 0)]);
    const lundi8 = titres(container).filter((t) => t.startsWith('lundi 8h'));
    expect(lundi8).toEqual(['lundi 8h : fermé']);
  });

  it('une case ouverte et vide dit bien 0 %', () => {
    const { container } = monter([cell(1, 8, 120, 0)]);
    expect(titres(container)).toContain('lundi 8h : 0 % · 0 min vendues sur 120');
  });

  /**
   * ⚠️ Échelle ABSOLUE : 40 % doit avoir la même couleur dans tous les clubs. `DayHourHeatmap`
   * (fiche membre) est relative au maximum du joueur regardé — l'y réutiliser peindrait « en
   * plein » le moins mauvais créneau d'un club vide, et rendrait deux clubs incomparables.
   */
  it('l opacite suit le taux, jamais le maximum de la grille', () => {
    const { container } = monter([cell(1, 8, 100, 50), cell(1, 9, 100, 100)]);
    const rects = container.querySelectorAll('rect[data-rate]');
    const taux = [...rects].map((r) => r.getAttribute('data-rate'));
    expect(taux).toContain('0.5');
    expect(taux).toContain('1');
  });

  // ⚠️ Une case fermée ne porte PAS de `data-rate` : elle n'a pas de taux, c'est tout le point.
  it('une case fermee ne porte aucun taux', () => {
    const { container } = monter([cell(1, 8, 0, 0)]);
    expect(container.querySelectorAll('rect[data-rate]')).toHaveLength(0);
  });

  it('dessine les sept jours sur toute la plage horaire demandee', () => {
    const { container } = monter([cell(1, 8, 60, 30)], 8, 11);
    // 7 jours × 3 heures
    expect(container.querySelectorAll('rect')).toHaveLength(21);
  });

  // ⚠️ La carte défile dans SON conteneur : le corps de page ne défile jamais latéralement.
  it('defile dans son propre conteneur', () => {
    const { container } = monter([cell(1, 8, 60, 30)]);
    const svg = container.querySelector('svg')!;
    expect((svg.parentElement as HTMLElement).style.overflowX).toBe('auto');
  });

  // ⚠️ Une carte de chaleur SANS échelle est une décoration : rien ne dit ce que les bleus
  // veulent dire, et pas un pourcentage n'apparaît nulle part. Constaté en capture.
  it('porte une echelle chiffree et la moyenne de la periode', () => {
    monter([cell(1, 8, 100, 50), cell(1, 9, 100, 0)]);
    expect(screen.getByText('Occupation')).toBeInTheDocument();
    expect(screen.getByText('0 %')).toBeInTheDocument();
    expect(screen.getByText('100 %')).toBeInTheDocument();
    expect(screen.getByText(/Moyenne : 25 %/)).toBeInTheDocument();
    expect(screen.getByText('fermé')).toBeInTheDocument();
  });

  // ⚠️ Rien d'ouvert sur la période ⇒ la moyenne DISPARAÎT, elle ne s'écrit pas « 0 % ».
  it('sans rien d ouvert, aucune moyenne n est annoncee', () => {
    monter([cell(1, 8, 0, 0)]);
    expect(screen.queryByText(/Moyenne/)).toBeNull();
  });

  // ⚠️ Taille naturelle : la carte ne s'étire pas à la largeur du panneau, sinon ses cases
  // font 65 px et se lisent comme une grille décorative.
  it('garde une taille naturelle, sans etirement', () => {
    const { container } = monter([cell(1, 8, 60, 30)]);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBeTruthy();
    expect(svg.style.width).not.toBe('100%');
  });
});
