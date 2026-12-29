import { inboundSource } from '../inboundSource';

describe('inboundSource', () => {
  it('linkedin / instagram, casse indifférente', () => {
    expect(inboundSource('linkedin')).toBe('reseaux-linkedin');
    expect(inboundSource('Instagram')).toBe('reseaux-instagram');
  });
  it('absent ou inconnu → reseaux', () => {
    expect(inboundSource(null)).toBe('reseaux');
    expect(inboundSource('facebook')).toBe('reseaux');
    expect(inboundSource('<script>')).toBe('reseaux');
  });
});
