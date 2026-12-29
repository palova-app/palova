import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { CreateRecurrenceBlock, RecurrenceValue } from '../../../../components/admin/planning/CreateRecurrenceBlock';
import type { SeriesPreview } from '../../../../lib/api';

const START: RecurrenceValue = {
  freq: 'WEEKLY', weekdays: [1], endMode: 'DATE', endDate: '2026-03-23', endCount: 12,
  excludedPeriods: [], skipDates: [],
};

const preview = (over: Partial<SeriesPreview> = {}): SeriesPreview => ({
  willCreate: 3,
  taken: 1,
  excluded: 0,
  rows: [
    { date: '2026-03-02', startTime: '18:00', endTime: '19:30', state: 'FREE' },
    { date: '2026-03-09', startTime: '18:00', endTime: '19:30', state: 'TAKEN',
      conflict: { resourceId: 'c1', startTime: '', endTime: '', reservationId: 'r', status: 'CONFIRMED', holderName: 'Marc Dupont', playerCount: 0, paidCents: 2500 } },
    { date: '2026-03-16', startTime: '18:00', endTime: '19:30', state: 'FREE' },
    { date: '2026-03-23', startTime: '18:00', endTime: '19:30', state: 'CLOSED' },
  ],
  ...over,
});

/** Monte le bloc avec son état, comme la modale le fait. */
function mount(onPreview?: () => Promise<SeriesPreview>) {
  const seen: RecurrenceValue[] = [];
  function Host() {
    const [value, setValue] = useState(START);
    seen.push(value);
    return <CreateRecurrenceBlock value={value} onChange={setValue} startTime="18:00" onPreview={onPreview} />;
  }
  render(<ThemeProvider><Host /></ThemeProvider>);
  /** Le dernier état rendu — ce que la modale soumettrait. */
  return { last: () => seen[seen.length - 1] };
}

describe('CreateRecurrenceBlock — le rythme', () => {
  it('offre les quatre rythmes, chaque semaine par défaut', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Chaque semaine' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Une semaine sur deux' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chaque mois' })).toBeInTheDocument();
  });

  // ⚠️ « Lundi ET mercredi » est UNE série, pas deux — et la sélection suit l'ORDRE des jours,
  // jamais l'ordre des clics, sinon le récapitulatif se réordonne sous les yeux du lecteur.
  it('coche plusieurs jours, et les garde dans l ordre du calendrier', () => {
    const { last } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'mercredi' }));
    expect(last().weekdays).toEqual([1, 3]);
    expect(screen.getByText(/lundi et mercredi/)).toBeInTheDocument();
  });

  it('refuse de décocher le dernier jour — une série sans jour n existe pas', () => {
    const { last } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'lundi' }));
    expect(last().weekdays).toEqual([1]);
  });

  // Un rythme quotidien ou mensuel n'a aucun jour de semaine à cocher : les proposer serait
  // offrir un réglage sans effet.
  it('cache les jours pour « chaque jour » et « chaque mois »', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Chaque jour' }));
    expect(screen.queryByRole('button', { name: 'lundi' })).toBeNull();
  });

  it('bascule la fin par NOMBRE de séances', () => {
    const { last } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Un nombre de séances' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: /Nombre de séances/ }), { target: { value: '20' } });
    expect(last().endMode).toBe('COUNT');
    expect(last().endCount).toBe(20);
    // ⚠️ « 20 séances » veut dire vingt séances JOUÉES : les semaines exclues n'en mangent pas.
    expect(screen.getByText(/Les semaines exclues ne comptent pas/)).toBeInTheDocument();
  });
});

describe('CreateRecurrenceBlock — l aperçu', () => {
  it('ne charge rien tant qu on ne le demande pas', () => {
    const onPreview = jest.fn();
    mount(onPreview);
    expect(onPreview).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Voir les dates' })).toBeInTheDocument();
  });

  // ⚠️ Tout l'objet de l'aperçu : la ligne NOMME qui occupe la place. « 3 ignorée(s) » n'apprend
  // rien à qui doit arbitrer.
  it('liste les dates et NOMME celle qui est déjà prise', async () => {
    mount(async () => preview());
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    expect(await screen.findByText(/Déjà pris — Marc Dupont/)).toBeInTheDocument();
    expect(screen.getByText('2026-03-02')).toBeInTheDocument();
  });

  // ⚠️ Un jour FERMÉ est signalé, jamais filtré : un club pose légitimement un cours ou un
  // entretien un jour de fermeture, et ça compte dans ce qui sera créé.
  it('signale un jour fermé sans l écarter du compte', async () => {
    mount(async () => preview());
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    expect(await screen.findByText(/fermé ce jour-là/)).toBeInTheDocument();
    expect(screen.getByText('3 séances seront créées')).toBeInTheDocument();
  });

  it('décocher une date la retire de ce qui sera créé', async () => {
    const { last } = mount(async () => preview());
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    fireEvent.click(await screen.findByRole('button', { name: '2026-03-02' }));
    expect(last().skipDates).toEqual(['2026-03-02']);
    expect(screen.getByText('2 séances seront créées')).toBeInTheDocument();
  });

  // Une date déjà VENDUE ou écartée par une période n'est pas dans ce qui sera créé : la
  // décocher n'aurait aucun sens.
  it('une date déjà prise ne se décoche pas', async () => {
    mount(async () => preview());
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    expect(await screen.findByRole('button', { name: '2026-03-09' })).toBeDisabled();
  });

  // ⚠️ Un aperçu qui survit à une retouche du rythme ferait lire des dates qui ne sont plus
  // celles qu'on créerait — pire qu'un aperçu absent.
  it('changer le rythme PÉRIME l aperçu', async () => {
    mount(async () => preview());
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    await screen.findByText('3 séances seront créées');
    fireEvent.click(screen.getByRole('button', { name: 'Chaque jour' }));
    expect(screen.queryByText('3 séances seront créées')).toBeNull();
    expect(screen.getByRole('button', { name: 'Voir les dates' })).toBeInTheDocument();
  });

  it('un aperçu qui échoue le dit, sans casser le formulaire', async () => {
    mount(async () => { throw new Error('SERIES_TOO_LONG'); });
    fireEvent.click(screen.getByRole('button', { name: 'Voir les dates' }));
    await waitFor(() => expect(screen.getByText('SERIES_TOO_LONG')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Chaque semaine' })).toBeInTheDocument();
  });
});
