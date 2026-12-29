import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { CreateEventModal } from '../components/admin/planning/CreateEventModal';
import { props, RESOURCES } from '../testUtils/createEventProps';
import type { AdminResource } from '../lib/api';

function mount(over: Parameters<typeof props>[0] = {}) {
  const p = props(over);
  render(<ThemeProvider><CreateEventModal {...p} /></ThemeProvider>);
  return p;
}

const REPEAT = { name: /Répéter ce créneau/ };
const deuxTerrains = (): AdminResource[] => [
  RESOURCES[0],
  { ...RESOURCES[0], id: 'court-2', name: 'Terrain 2' } as AdminResource,
];

/**
 * Les trois défauts que la CAPTURE a montrés et qu'aucun test ne voyait — une garde verte ne
 * prouve pas ce qu'il y a à l'écran. Ils sont gardés ici pour ne pas revenir.
 */
describe('CreateEventModal — une série ne porte qu un terrain', () => {
  // ⚠️ `adminCreateSeries` ne connaît qu'un `resourceId`. Laisser cocher les six mentait sur
  // toute la ligne : le hero annonçait « 2 terrains », le pied « 2 × 25 € », et le geste n'en
  // posait qu'un.
  it('cocher « Répéter » redescend la sélection au premier terrain', () => {
    const { onSubmit } = mount({ resources: deuxTerrains() });
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    expect(screen.getAllByText(/2 terrains/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('switch', REPEAT));
    expect(screen.queryAllByText(/2 terrains/)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ resourceIds: ['court-1'] }));
  });

  it('en série, cocher un autre terrain REMPLACE le premier au lieu de s y ajouter', () => {
    const { onSubmit } = mount({ resources: deuxTerrains() });
    fireEvent.click(screen.getByRole('switch', REPEAT));
    fireEvent.click(screen.getByRole('button', { name: 'Terrain 2' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer la série/ }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ resourceIds: ['court-2'] }));
  });
});

describe('CreateEventModal — une date prise ne condamne pas la série', () => {
  // ⚠️ Le conflit ne porte que sur la PREMIÈRE date, et le serveur saute les dates prises pour
  // créer les autres. Le bouton restait pourtant gris : la récurrence devenait inutilisable dès
  // qu'une seule date était vendue.
  it('le bouton reste ACTIF malgré un conflit sur la première séance', () => {
    mount({ startHour: 10 }); // 10:00 tombe sur la réservation du jeu de props
    expect(screen.getByRole('button', { name: /Créer l'événement/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('switch', REPEAT));
    expect(screen.getByRole('button', { name: /Créer la série/ })).toBeEnabled();
  });

  // ⚠️ Un verdict au ton de refus sous un bouton ACTIF ne se comprend pas : il doit dire ce que
  // le geste va faire, pas ce qu'il refuse.
  it('le verdict dit que la séance sera SAUTÉE, pas qu elle chevauche', () => {
    mount({ startHour: 10 });
    expect(screen.getByText(/Chevauche/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', REPEAT));
    expect(screen.queryByText(/Chevauche/)).toBeNull();
    expect(screen.getByText(/première séance est déjà prise — elle sera sautée/)).toBeInTheDocument();
  });
});

// Garde de SOURCE (idiome `fontTitleUsage`) : le style ne se teste pas au rendu, mais l'écart se
// relit dans le fichier.
describe('CreateRecurrenceBlock — la liste d aperçu ne défile pas toute seule', () => {
  // ⚠️ Le dialogue défile déjà : deux zones défilantes imbriquées coupent la liste en HAUT comme
  // en bas. Même règle que le sélecteur de membre de la Caisse, monté dans une feuille.
  it('aucun maxHeight ni overflowY dans le bloc de récurrence', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'admin', 'planning', 'CreateRecurrenceBlock.tsx'), 'utf8');
    const code = src.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n');
    expect(code).not.toMatch(/maxHeight\s*:/);
    expect(code).not.toMatch(/overflowY\s*:/);
  });
});
