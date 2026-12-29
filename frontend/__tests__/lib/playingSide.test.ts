import { playingSideAndHandLabel } from '@/lib/playingSide';

describe('playingSideAndHandLabel', () => {
  it('les deux renseignés', () => {
    expect(playingSideAndHandLabel('LEFT', 'RIGHT')).toBe('joue à gauche · droitier');
  });

  it('BOTH se dit « les deux côtés »', () => {
    expect(playingSideAndHandLabel('BOTH', null)).toBe('joue aux deux côtés');
  });

  it('seulement la main', () => {
    expect(playingSideAndHandLabel(null, 'LEFT')).toBe('gaucher');
  });

  it('rien de renseigné → null (rien ne s’affiche, jamais de valeur devinée)', () => {
    expect(playingSideAndHandLabel(null, null)).toBeNull();
  });
});
