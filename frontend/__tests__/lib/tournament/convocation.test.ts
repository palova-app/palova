import { readFileSync } from 'fs';
import { join } from 'path';
import { ARRIVAL_MARGIN_MIN, convocationInfo, localHour } from '../../../lib/tournament/convocation';

const TZ = 'Europe/Paris';

it('l’avance demandée est la même que dans le mail (lit le fichier backend)', () => {
  const src = readFileSync(join(__dirname, '../../../../backend/src/services/tournamentDraw/convocations.ts'), 'utf8');
  expect(Number(src.match(/ARRIVAL_MARGIN_MIN = (\d+)/)![1])).toBe(ARRIVAL_MARGIN_MIN);
});

it('compte en jours du CLUB, pas en tranches de 24 h', () => {
  // La veille à 23h30 : il reste moins de 24 h, et c'est bien J-1.
  expect(convocationInfo('2026-12-23T17:00:00Z', TZ, new Date('2026-12-22T22:30:00Z')))
    .toEqual({ heure: '18h00', jour: 'mercredi 23 décembre', dans: 'J-1' });
  expect(convocationInfo('2026-12-23T17:00:00Z', TZ, new Date('2026-12-22T23:30:00Z'))!.dans).toBe('Aujourd’hui');
  expect(convocationInfo('2026-12-23T17:00:00Z', TZ, new Date('2026-12-24T10:00:00Z'))).toBeNull();
});

it('localHour', () => { expect(localHour('2026-12-23T18:05')).toBe('18h05'); });
