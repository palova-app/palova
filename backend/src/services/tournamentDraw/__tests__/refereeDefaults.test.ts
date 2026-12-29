import { defaultsToApply, mergeRefereeDefaults, normalizeRefereeDefaults } from '../refereeDefaults';

const blank = { pairsVisibility: null, drawVisibility: null, palette: null, showRankPoints: null, groupChatAnnounceOnly: null };

describe('réglages par défaut du J/A', () => {
  it('ne garde que les clés lisibles', () => {
    expect(normalizeRefereeDefaults({
      pairsVisibility: 'NEVER', drawVisibility: 'BOF', scoreFormat: 'D2', drawMode: 'RANDOM',
      seedCount: 3, palette: 'VIOLET', showRankPoints: 'oui', groupChat: false,
    })).toEqual({ pairsVisibility: 'NEVER', scoreFormat: 'D2', drawMode: 'RANDOM', palette: 'VIOLET', groupChat: false });
    expect(normalizeRefereeDefaults(null)).toEqual({});
    expect(normalizeRefereeDefaults({ seedCount: null })).toEqual({ seedCount: null });
  });

  it('un PATCH illisible est REFUSÉ, jamais ignoré en silence', () => {
    expect(() => mergeRefereeDefaults({}, { scoreFormat: 'Z9' })).toThrow('VALIDATION_ERROR');
    expect(mergeRefereeDefaults({ palette: 'BLEU' }, { drawMode: 'SEEDED' })).toEqual({ palette: 'BLEU', drawMode: 'SEEDED' });
  });

  it('désignation tardive : ne remplit que ce que personne n’a tranché', () => {
    const d = { pairsVisibility: 'NEVER' as const, palette: 'VIOLET' as const, scoreFormat: 'F' as const, groupChat: false };
    expect(defaultsToApply(d, { ...blank, palette: 'BLEU' })).toEqual({ pairsVisibility: 'NEVER' });
  });

  it('création : format et groupe se remplissent, sauf s’ils sont dans la saisie', () => {
    const d = { scoreFormat: 'F' as const, groupChat: false, groupChatAnnounceOnly: true };
    expect(defaultsToApply(d, 'creating')).toEqual({ scoreFormat: 'F', groupChatEnabled: false, groupChatAnnounceOnly: true });
    expect(defaultsToApply(d, 'creating', new Set(['scoreFormat']))).toEqual({ groupChatEnabled: false, groupChatAnnounceOnly: true });
  });
});
