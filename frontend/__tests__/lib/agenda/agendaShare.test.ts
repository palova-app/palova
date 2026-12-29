import fs from 'fs';
import path from 'path';
import { tournamentShareUrl, tournamentShareText, eventShareUrl, eventShareText } from '../../../lib/agenda/agendaShare';
import { GENDER_LABEL, KIND_LABEL } from '../../../lib/events/events';

const TZ = 'Europe/Paris';

const tournament = {
  id: 't1', name: 'Open de printemps', category: 'P100', gender: 'MIXED' as const,
  startTime: '2026-09-12T07:00:00.000Z', endTime: '2026-09-12T17:00:00.000Z',
  registrationDeadline: '2026-09-10T21:59:00.000Z',
  maxTeams: 16, confirmedCount: 12, cardVersion: 'abc123def456',
};

const event = {
  id: 'e1', name: 'Mêlée du vendredi', kind: 'MELEE' as const,
  startTime: '2026-09-05T17:00:00.000Z', endTime: '2026-09-05T20:00:00.000Z',
  registrationDeadline: '2026-09-05T12:00:00.000Z',
  capacity: 12, confirmedCount: 8, cardVersion: 'evt123456789',
};

describe('tournamentShareUrl / eventShareUrl', () => {
  it("porte l'état en ?s= (WhatsApp fige l'aperçu par URL)", () => {
    expect(tournamentShareUrl('https://demo.palova.fr', tournament)).toBe('https://demo.palova.fr/tournois/t1?s=abc123def456');
    expect(eventShareUrl('https://demo.palova.fr', event)).toBe('https://demo.palova.fr/events/e1?s=evt123456789');
  });

  it('sans cardVersion → URL nue (jamais un « ?s= » vide)', () => {
    expect(tournamentShareUrl('https://demo.palova.fr', { ...tournament, cardVersion: '' })).toBe('https://demo.palova.fr/tournois/t1');
    expect(eventShareUrl('https://demo.palova.fr', { id: 'e1' })).toBe('https://demo.palova.fr/events/e1');
  });
});

describe('tournamentShareText', () => {
  it('résumé + ligne de clôture quand les inscriptions sont ouvertes', () => {
    const text = tournamentShareText(tournament, 'Padel Arena', TZ, new Date('2026-09-01T10:00:00.000Z'));
    const [summary, deadline] = text.split('\n');
    expect(summary).toContain('P100');
    expect(summary).toContain('Mixte');
    expect(summary).toContain('Plus que 4 places');
    expect(summary).toContain('Padel Arena');
    expect(deadline).toContain('Inscriptions jusqu');
  });

  it('inscriptions closes → pas de 2e ligne (ne jamais annoncer une clôture passée)', () => {
    const text = tournamentShareText(tournament, 'Padel Arena', TZ, new Date('2026-09-11T10:00:00.000Z'));
    expect(text).not.toContain('\n');
    expect(text).not.toContain('Inscriptions');
  });

  it('capacité illimitée → aucune mention de places', () => {
    const text = tournamentShareText({ ...tournament, maxTeams: null }, 'Padel Arena', TZ, new Date('2026-09-01T10:00:00.000Z'));
    expect(text).not.toContain('place');
  });
});

describe('eventShareText', () => {
  it("porte le type de l'event, pas une catégorie", () => {
    const text = eventShareText(event, 'Padel Arena', TZ, new Date('2026-09-01T10:00:00.000Z'));
    expect(text).toContain('Mêlée');
    expect(text).toContain('Plus que 4 places');
    expect(text).toContain('Padel Arena');
  });
});

// Les libellés de la carte OG sont rendus par le BACKEND (agendaCardState.ts) et ceux du texte
// de partage par le FRONT : deux tables séparées qui doivent dire la même chose, sinon la
// vignette et le texte du même message se contredisent. Même garde que scoreFormat.test.ts.
describe('alignement des libellés avec le backend', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'cards', 'agendaCardState.ts'),
    'utf8',
  );
  const parseMap = (constName: string): Record<string, string> => {
    const block = src.match(new RegExp(`export const ${constName}[^=]*=\\s*\\{([\\s\\S]*?)\\};`));
    expect(block).not.toBeNull();
    return Object.fromEntries([...block![1].matchAll(/(\w+):\s*'([^']*)'/g)].map((m) => [m[1], m[2]]));
  };

  it('KIND_CARD_LABEL (backend) == KIND_LABEL (front)', () => {
    expect(parseMap('KIND_CARD_LABEL')).toEqual(KIND_LABEL);
  });

  it('GENDER_CARD_LABEL (backend) == GENDER_LABEL (front)', () => {
    expect(parseMap('GENDER_CARD_LABEL')).toEqual(GENDER_LABEL);
  });
});
