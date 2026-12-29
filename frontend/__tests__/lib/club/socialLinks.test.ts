import fs from 'fs';
import path from 'path';
import { SOCIAL_KINDS, socialDraftToLinks, socialLinksToDraft } from '../../../lib/club/socialLinks';

describe('socialLinks', () => {
  it('les clés sont celles du backend, dans le même ordre', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', '../../backend/src/services/club/presentation.service.ts'), 'utf8');
    const m = src.match(/export const SOCIAL_KINDS = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    const backend = m![1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    expect([...SOCIAL_KINDS]).toEqual(backend);
  });

  it('le brouillon ne garde que les champs remplis, dans l\'ordre du registre', () => {
    expect(socialDraftToLinks({ tenup: ' tenup.fft.fr/club/1 ', facebook: 'fb.com/a', instagram: '  ' }))
      .toEqual([{ kind: 'facebook', url: 'fb.com/a' }, { kind: 'tenup', url: 'tenup.fft.fr/club/1' }]);
  });

  it('aller-retour liste → brouillon', () => {
    expect(socialLinksToDraft([{ kind: 'x', url: 'https://x.com/a' }])).toEqual({ x: 'https://x.com/a' });
    expect(socialLinksToDraft(undefined)).toEqual({});
  });
});
