import { AGENDA_SCOPE_KEY, DEFAULT_AGENDA_SCOPE, effectiveScope, parseScope, readScope, writeScope } from '@/lib/agenda/agendaScope';

describe('agendaScope', () => {
  beforeEach(() => window.localStorage.clear());

  it('scope la clé au club (deux clubs = deux préférences)', () => {
    expect(AGENDA_SCOPE_KEY('club-demo')).toBe('palova:agenda-scope:club-demo');
    expect(AGENDA_SCOPE_KEY('club-2')).not.toBe(AGENDA_SCOPE_KEY('club-demo'));
  });

  it('vaut « tous mes clubs » par défaut — l agenda appartient au joueur', () => {
    expect(DEFAULT_AGENDA_SCOPE).toBe('all');
    expect(readScope('club-demo')).toBe('all');
  });

  it.each([null, undefined, '', 'CLUB', 'nimporte-quoi'])('retombe sur le défaut pour « %s »', (raw) => {
    expect(parseScope(raw as string | null)).toBe('all');
  });

  it('relit ce qui a été écrit, par club', () => {
    writeScope('club-demo', 'club');
    expect(readScope('club-demo')).toBe('club');
    expect(readScope('club-2')).toBe('all'); // l'autre club garde son défaut
  });

  it('ne plante pas quand localStorage est indisponible (Safari privé)', () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });

    expect(() => writeScope('club-demo', 'club')).not.toThrow();
    expect(readScope('club-demo')).toBe('all');

    getItem.mockRestore();
    setItem.mockRestore();
  });
});

describe('effectiveScope — le mur du club cloisonne l\u2019agenda', () => {
  it('mur ouvert : la preference du joueur fait foi', () => {
    expect(effectiveScope('all', { showPlatformLinks: true })).toBe('all');
    expect(effectiveScope('club', { showPlatformLinks: true })).toBe('club');
  });

  it('mur ferme : force sur « ce club », quelle que soit la preference', () => {
    expect(effectiveScope('all', { showPlatformLinks: false })).toBe('club');
    expect(effectiveScope('club', { showPlatformLinks: false })).toBe('club');
  });

  // Meme regle que showsPlatformDoors : le defaut est OUVERT. Sur l'hote plateforme il n'y a
  // pas de club du tout, et un payload partiel ne doit jamais cloisonner un agenda en silence.
  it('defaut ouvert : club null, undefined ou champ absent', () => {
    expect(effectiveScope('all', null)).toBe('all');
    expect(effectiveScope('all', undefined)).toBe('all');
    expect(effectiveScope('all', {})).toBe('all');
  });
});
