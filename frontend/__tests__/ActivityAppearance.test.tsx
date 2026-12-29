import { render, screen } from '@testing-library/react';
import { AgendaCardHeader } from '@/components/agenda/AgendaCardHeader';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { AgendaAdminCard } from '@/components/admin/AgendaAdminCard';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { activityTint, activityVariables } from '@/lib/theme/activityTheme';
import { agendaKindMeta } from '@/lib/agenda/calendar';
import { TYPE_META } from '@/lib/booking/reservationType';
import { BACKGROUND_TINTS, contrastRatio, makeTheme, type BackgroundTint, type ThemeMode } from '@/lib/theme/theme';

it('conserve le jour du club quand la date UTC tombe la veille', () => {
  render(<ThemeProvider><ActivityDate startTime="2026-10-06T23:30:00Z" timezone="Europe/Paris" accent={activityTint('lesson')} /></ThemeProvider>);
  expect(screen.getByLabelText('mercredi 7 octobre 2026')).toHaveAttribute('datetime', '2026-10-06T23:30:00Z');
  expect(screen.getByText('07')).toBeInTheDocument();
});

it('conserve la bonne date locale après le changement à l’heure d’hiver', () => {
  render(<ThemeProvider><ActivityDate startTime="2026-10-25T23:30:00Z" timezone="Europe/Paris" accent={activityTint('tournament')} /></ThemeProvider>);
  expect(screen.getByLabelText('lundi 26 octobre 2026')).toBeInTheDocument();
});

it('partage les couleurs entre agenda joueur et planning administratif', () => {
  expect(TYPE_META.TOURNAMENT.color).toBe(agendaKindMeta('tournament').color);
  expect(TYPE_META.COACHING.color).toBe(agendaKindMeta('lesson').color);
  expect(TYPE_META.EVENT.color).toBe(agendaKindMeta('event').color);
  expect(new Set([TYPE_META.TOURNAMENT.color, TYPE_META.COACHING.color, TYPE_META.EVENT.color]).size).toBe(3);
});

for (const mode of ['daylight', 'floodlit'] as ThemeMode[]) {
  for (const tint of Object.keys(BACKGROUND_TINTS) as BackgroundTint[]) {
    it('garde des textes lisibles : ' + mode + ' / ' + tint, () => {
      const th = makeTheme(mode, { tint });
      for (const kind of ['tournament', 'lesson', 'event'] as const) {
        const vars = activityVariables(th, activityTint(kind, mode, th.text)) as Record<string, string>;
        expect(contrastRatio(vars['--activity-ink'], th.bgElev)).toBeGreaterThanOrEqual(4.5);
        // « Inscriptions closes » était écrit dans la couleur exacte de son fond.
        expect(contrastRatio(vars['--activity-soft-ink'], vars['--activity-soft-bg'])).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(vars['--activity-date-ink'], vars['--activity-date-bg'])).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
}

it('affiche la date sur la carte admin et garde les actions disponibles', () => {
  render(<ThemeProvider><AgendaAdminCard icon="trophy" accent="#ef9f6a" stripe="draft"
    tag="P500" title="Open" dateLabel="7 octobre" startTime="2026-10-07T17:00:00Z"
    timezone="Europe/Paris" now={null} ratio={.5} countLabel="6 / 12 équipes"
    actions={<button>Modifier</button>} /></ThemeProvider>);
  expect(screen.getByLabelText('mercredi 7 octobre 2026')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
});

it('ne pose jamais l’encre d’activité sur sa propre teinte', () => {
  render(<ThemeProvider><AgendaCardHeader icon="trophy" tag="P25" title="Open" accent={activityTint('tournament')} dateLabel="" now={new Date('2026-12-28T12:00:00Z')} deadline="2026-12-27T12:00:00Z"
    places={{ text: '', urgent: false }} ratio={null} /></ThemeProvider>);
  const pill = screen.getByText('Inscriptions closes');
  expect(pill.style.background).toBe('var(--activity-soft-bg)');
  expect(pill.style.color).toBe('var(--activity-soft-ink)');
});
