import { tokenQuery } from '@/lib/api';
import { SESSION_MARKER } from '@/lib/session/sessionMarker';

describe('tokenQuery', () => {
  it('encodes a server token without recursion', () => {
    expect(tokenQuery('a+b/c=')).toBe('?token=a%2Bb%2Fc%3D');
  });
  it('omits browser markers and missing tokens', () => {
    for (const token of [SESSION_MARKER, null, undefined, '']) expect(tokenQuery(token)).toBe('');
  });
});
