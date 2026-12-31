import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { PairsTab } from '@/components/tournament/player/PairsTab';
import type { TournamentParticipant } from '@/lib/api';

const pair = (id: string, over: Partial<TournamentParticipant> = {}): TournamentParticipant => ({
  id, status: 'CONFIRMED',
  captain: { firstName: 'Cap', lastName: id, avatarUrl: null },
  partner: { firstName: 'Par', lastName: id, avatarUrl: null },
  seed: null, seedWeight: null, ...over,
});
const mount = (ps: TournamentParticipant[] | null, myRegId?: string) =>
  render(<ThemeProvider><PairsTab participants={ps} myRegId={myRegId} /></ThemeProvider>);

describe('PairsTab', () => {
  it('rend une liste (pas un tableau) dans l’ordre reçu', () => {
    mount([pair('b', { seed: 1 }), pair('a', { seed: 2 })]);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Cap b');
    expect(items[1]).toHaveTextContent('Cap a');
  });

  it('sépare la liste d’attente sous son propre titre', () => {
    mount([pair('a'), pair('w', { status: 'WAITLISTED' })]);
    expect(screen.getByRole('heading', { name: /Liste d’attente · 1/ })).toBeInTheDocument();
  });

  it('met ma paire en évidence avec « Vous », dans le seul panneau de verre', () => {
    mount([pair('a'), pair('me')], 'me');
    expect(screen.getByText('Vous')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Votre binôme' })).toHaveTextContent('Cap me');
    expect(screen.getAllByRole('region')).toHaveLength(1);
  });

  it('un poids absent ne s’affiche jamais comme un zéro', () => {
    mount([pair('a', { seedWeight: null })]);
    expect(screen.queryByText(/\b0\b/)).not.toBeInTheDocument();
  });

  it('filtre par nom dès 16 paires', () => {
    mount(Array.from({ length: 16 }, (_, i) => pair(`p${i}`)));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Rechercher un joueur' }), { target: { value: 'p15' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('vide → une phrase, pas une liste vide', () => {
    mount([]);
    expect(screen.getByText(/Aucun binôme inscrit/)).toBeInTheDocument();
  });
});

// 2026-09-23 : chaque classement en face de SON joueur, le poids nommé.
describe('PairsTab — classements et poids', () => {
  const nbsp = (s: string) => s.replace(/[  ]/g, ' ');

  it('les points de chaque joueur sont sur SA ligne, au format français', () => {
    mount([pair('a', { captainRankPoints: 4000, partnerRankPoints: 3600, seedWeight: 7600 })]);
    const cap = screen.getByText('Cap a').parentElement!;
    const par = screen.getByText('Par a').parentElement!;
    expect(nbsp(cap.textContent!)).toContain('4 000');
    expect(nbsp(par.textContent!)).toContain('3 600');
    expect(nbsp(cap.textContent!)).not.toContain('3 600');
  });

  it('le poids est nommé et au format français', () => {
    mount([pair('a', { captainRankPoints: 4000, partnerRankPoints: 3600, seedWeight: 7600 })]);
    expect(screen.getByText('Poids de la paire')).toBeInTheDocument();
    expect(nbsp(screen.getByRole('listitem').textContent!)).toContain('7 600');
    expect(screen.getByRole('listitem').textContent).not.toContain('7600');
  });

  it('un classement inconnu s’écrit « non classé », et sans poids la paire n’en affiche pas', () => {
    mount([pair('a', { captainRankPoints: 4000, partnerRankPoints: null, seedWeight: null })]);
    expect(screen.getByText('non classé')).toBeInTheDocument();
    expect(screen.queryByText('Poids de la paire')).not.toBeInTheDocument();
  });

  it('la paire au plus petit poids a la barre la plus longue', () => {
    mount([pair('fort', { seedWeight: 90759 }), pair('faible', { seedWeight: 221566 })]);
    const bars = screen.getAllByRole('listitem').map((li) =>
      parseInt((li.querySelector('[aria-hidden="true"] > div') as HTMLElement).style.width, 10));
    expect(bars[0]).toBe(100);
    expect(bars[1]).toBeLessThan(bars[0]);
  });

  it('personne n’est classé → ni colonne de points ni légende', () => {
    mount([pair('a')]);
    expect(screen.queryByText('non classé')).not.toBeInTheDocument();
    expect(screen.queryByText(/somme des classements/)).not.toBeInTheDocument();
  });
});
