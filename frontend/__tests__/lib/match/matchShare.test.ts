import { matchShareText, matchShareUrl, matchPeopleLine } from '../../../lib/match/matchShare';
import type { OpenMatch, OpenMatchPlayer } from '../../../lib/api';

// ⚠️ Date dans un futur LOINTAIN : le texte dit « partie jouée » quand la partie est passée.
const match = (over: Partial<OpenMatch> = {}): OpenMatch => ({
  id: 'm1', resourceName: 'Court 2',
  startTime: '2099-12-19T19:00:00.000Z', endTime: '2099-12-19T20:30:00.000Z',
  maxPlayers: 4, pricePerPlayer: '6.25', spotsLeft: 2, full: false,
  viewerIsParticipant: false, viewerIsOrganizer: false,
  players: [], targetLevelMin: 6, targetLevelMax: 7,
  lastMessageAt: null, unreadCount: 0, messageCount: 0, cardVersion: 'abc123def456',
  ...over,
});

const player = (over: Partial<OpenMatchPlayer> = {}): OpenMatchPlayer => ({
  userId: 'u', firstName: 'Adam', lastName: 'Bernard', avatarUrl: null, isOrganizer: false,
  team: 1, slot: 0,
  ...over,
});

describe('matchShareUrl', () => {
  it("versionne l'URL par l'état (?s=cardVersion)", () => {
    expect(matchShareUrl('https://demo.palova.fr', match()))
      .toBe('https://demo.palova.fr/parties/m1?s=abc123def456');
  });
  it('sans cardVersion (vieux backend) → URL nue', () => {
    expect(matchShareUrl('https://demo.palova.fr', match({ cardVersion: undefined })))
      .toBe('https://demo.palova.fr/parties/m1');
  });
});

// ⚠️ Remplace `matchRosterLine`, qui écrivait la nomenclature interne des places
// (« G Adam B. · D Libre vs G Libre · D Libre ») : illisible pour un destinataire, et le premier
// reproche fait à l'aperçu partagé le 2026-08-18.
describe('matchPeopleLine', () => {
  it('personne : null', () => {
    expect(matchPeopleLine([])).toBeNull();
  });

  it('un joueur, au singulier', () => {
    expect(matchPeopleLine([player({ userId: 'a', firstName: 'Adam', lastName: 'Bernard' })]))
      .toBe('Adam B. joue');
  });

  it('deux joueurs : « et »', () => {
    expect(matchPeopleLine([
      player({ userId: 'a', firstName: 'Adam', lastName: 'Bernard' }),
      player({ userId: 'b', firstName: 'Ines', lastName: 'Caron' }),
    ])).toBe('Adam B. et Ines C. jouent');
  });

  it('trois joueurs : virgules puis « et »', () => {
    expect(matchPeopleLine([
      player({ userId: 'a', firstName: 'Adam', lastName: 'Bernard' }),
      player({ userId: 'b', firstName: 'Ines', lastName: 'Caron' }),
      player({ userId: 'c', firstName: 'Marc', lastName: 'Dupuis' }),
    ])).toBe('Adam B., Ines C. et Marc D. jouent');
  });

  // ⚠️ Au-delà de trois on compte : un message de partage n'est pas une liste d'appel.
  it('quatre joueurs : « et 2 autres »', () => {
    expect(matchPeopleLine([
      player({ userId: 'a', firstName: 'Adam', lastName: 'Bernard' }),
      player({ userId: 'b', firstName: 'Ines', lastName: 'Caron' }),
      player({ userId: 'c', firstName: 'Marc', lastName: 'Dupuis' }),
      player({ userId: 'd', firstName: 'Lea', lastName: 'Faure' }),
    ])).toBe('Adam B., Ines C. et 2 autres jouent');
  });

  it('collision de prénoms → initiales allongées', () => {
    expect(matchPeopleLine([
      player({ userId: 'a', firstName: 'Marie', lastName: 'Delacroix' }),
      player({ userId: 'b', firstName: 'Marie', lastName: 'Dubois' }),
    ])).toBe('Marie De. et Marie Du. jouent');
  });
});

describe('matchShareText', () => {
  it('une phrase : qui joue, quand, où, ce qui manque', () => {
    const players = [
      player({ userId: 'a', firstName: 'Adam', lastName: 'Bernard', team: 1, slot: 0 }),
      player({ userId: 'b', firstName: 'Ines', lastName: 'Caron', team: 2, slot: 0 }),
    ];
    const text = matchShareText(match({ players }), 'Padel Arena', 'Europe/Paris');
    expect(text).toBe('Adam B. et Ines C. jouent sam. 19 déc. à 20h00 au Padel Arena — il reste 2 places.');
    // Plus une ligne de plus, plus de jargon de places.
    expect(text.split('\n')).toHaveLength(1);
    expect(text).not.toContain(' vs ');
    expect(text).not.toContain('Libre');
  });

  it('sans joueur : la partie parle d’elle-même', () => {
    expect(matchShareText(match(), 'Padel Arena', 'Europe/Paris'))
      .toBe('Partie ouverte sam. 19 déc. à 20h00 au Padel Arena — il reste 2 places.');
  });

  it('sans nom de club : la phrase reste correcte', () => {
    expect(matchShareText(match(), null, 'Europe/Paris'))
      .toBe('Partie ouverte sam. 19 déc. à 20h00 — il reste 2 places.');
  });

  it('dernière place, au singulier', () => {
    expect(matchShareText(match({ spotsLeft: 1 }), null, 'Europe/Paris')).toContain('il reste 1 place.');
  });

  it('partie complète', () => {
    expect(matchShareText(match({ full: true, spotsLeft: 0 }), null, 'Europe/Paris')).toContain('— complet.');
  });

  it('partie déjà jouée', () => {
    const passe = match({ startTime: '2020-01-04T16:00:00.000Z', endTime: '2020-01-04T17:30:00.000Z' });
    expect(matchShareText(passe, null, 'Europe/Paris')).toContain('— partie jouée.');
  });

  it('le fuseau du club décide de l’heure affichée', () => {
    expect(matchShareText(match(), null, 'Europe/Paris')).toContain('20h00');
    expect(matchShareText(match(), null, 'UTC')).toContain('19h00');
  });
});
