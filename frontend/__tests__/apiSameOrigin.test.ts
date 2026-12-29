import {
  api, authHeader, assetUrl, notificationsStreamUrl, chatStreamUrl, conversationStreamUrl, dmImageUrl, openMatchChatImageUrl,
} from '@/lib/api';
import { groupChatImageUrl } from '@/lib/chat/groupChat';
import { SESSION_MARKER } from '@/lib/session/sessionMarker';

describe('api — même origine (étape 2 : plus de jeton côté navigateur)', () => {
  it('appelle /api/... en relatif, sans Authorization pour le marqueur', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => [] });
    (global as any).fetch = fetchMock;
    await api.getMyReservations(SESSION_MARKER);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^\/api\//);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('authHeader : Bearer pour un vrai jeton (rendu serveur), rien pour le marqueur ou null', () => {
    expect(authHeader('abc')).toEqual({ Authorization: 'Bearer abc' });
    expect(authHeader(SESSION_MARKER)).toEqual({});
    expect(authHeader(null)).toEqual({});
    expect(authHeader(undefined)).toEqual({});
  });

  it('flux et images privées : plus de ?token= pour le marqueur', () => {
    expect(notificationsStreamUrl(SESSION_MARKER)).toBe('/api/me/notifications/stream');
    expect(chatStreamUrl('demo', 'm1', SESSION_MARKER)).toBe('/api/clubs/demo/open-matches/m1/chat/stream');
    expect(conversationStreamUrl('c1', SESSION_MARKER)).toBe('/api/conversations/c1/stream');
    expect(dmImageUrl('c1', 'x', SESSION_MARKER)).toBe('/api/conversations/c1/messages/x/image?v=2');
    expect(groupChatImageUrl('event', 'demo', 'e1', 'x', SESSION_MARKER)).toBe('/api/clubs/demo/events/e1/group-chat/messages/x/image?v=2');
  });

  it('private photos bypass the old immutable URL while preserving transitional token auth', () => {
    expect(openMatchChatImageUrl('demo', 'm1', 'x', SESSION_MARKER)).toBe('/api/clubs/demo/open-matches/m1/chat/messages/x/image?v=2');
    for (const url of [dmImageUrl('c1', 'x', 'legacy'), groupChatImageUrl('tournament', 'demo', 't1', 'x', 'legacy')]) {
      const query = new URL(url, 'https://palova.test').searchParams;
      expect(query.get('v')).toBe('2'); expect(query.get('token')).toBe('legacy');
    }
  });

  it('les fichiers publics restent servis par le backend (absolu)', () => {
    expect(assetUrl('/uploads/a.png')).toMatch(/^https?:\/\/.+\/uploads\/a\.png$/);
  });
});
