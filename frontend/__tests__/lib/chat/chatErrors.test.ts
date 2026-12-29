import { chatErrorLabel } from '@/lib/chat/chatErrors';

describe('chatErrorLabel', () => {
  it('traduit les codes des trois chats', () => {
    expect(chatErrorLabel(new Error('RATE_LIMITED'))).toMatch(/trop de messages/i);
    expect(chatErrorLabel(new Error('MATCH_CHAT_CLOSED'))).toMatch(/lecture seule/i);
    expect(chatErrorLabel(new Error('GROUP_CHAT_CLOSED'))).toMatch(/fermé/i);
    expect(chatErrorLabel(new Error('NOT_CO_MEMBERS'))).toMatch(/club en commun/i);
  });

  // Le défaut d'origine : le chat de partie n'affichait QUE RATE_LIMITED (échec muet sur tout
  // le reste), et le groupe affichait le code brut. Un code inconnu doit rendre une phrase.
  it('rend une phrase, jamais le code brut, pour un code inconnu', () => {
    const label = chatErrorLabel(new Error('WAT_UNKNOWN_CODE'));
    expect(label).not.toContain('WAT_UNKNOWN_CODE');
    expect(label).toMatch(/échoué/i);
  });

  it('encaisse une erreur réseau ou une valeur nulle sans laisser passer de jargon', () => {
    expect(chatErrorLabel(new Error('Failed to fetch'))).toMatch(/échoué/i);
    expect(chatErrorLabel(null)).toMatch(/échoué/i);
    expect(chatErrorLabel(undefined)).toMatch(/échoué/i);
  });

  it('le repli nomme le geste quand ce n’est pas un envoi, sans changer les codes connus', () => {
    expect(chatErrorLabel(new Error('BOOM'), 'Échec de la modification, réessayez.')).toMatch(/modification/i);
    expect(chatErrorLabel(new Error('RATE_LIMITED'), 'Échec de la modification, réessayez.')).toMatch(/trop de messages/i);
  });
});
