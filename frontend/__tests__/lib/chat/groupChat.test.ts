import { groupChatErrorLabel } from '@/lib/chat/groupChat';

describe('groupChat helpers', () => {
  it('mappe les erreurs serveur en français', () => {
    expect(groupChatErrorLabel(new Error('GROUP_CHAT_CLOSED'))).toMatch(/fermé/i);
    expect(groupChatErrorLabel(new Error('GROUP_CHAT_NOT_A_MEMBER'))).toMatch(/inscrit/i);
    // ⚠️ Un code inconnu ne s'affiche PLUS tel quel (l'ancienne règle mettait « AUTRE », et
    // en vrai « Failed to fetch », sous les yeux du lecteur) : cf. lib/chatErrors.
    expect(groupChatErrorLabel(new Error('AUTRE'))).toMatch(/échoué/i);
  });
});
