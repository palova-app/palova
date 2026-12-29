import { wantedSlot, placeBySide } from '../sidePlacement';

describe('wantedSlot', () => {
  it('traduit le côté déclaré en place (double : half = 2)', () => {
    expect(wantedSlot('LEFT', 2)).toBe(0);
    expect(wantedSlot('RIGHT', 2)).toBe(1);
  });

  it('rend null pour « peu importe » et pour l\'absence de déclaration', () => {
    expect(wantedSlot('BOTH', 2)).toBeNull();
    expect(wantedSlot(null, 2)).toBeNull();
    expect(wantedSlot(undefined, 2)).toBeNull();
  });
});

describe('placeBySide', () => {
  it('sert chacun de son côté quand les deux sont libres', () => {
    const out = placeBySide([{ userId: 'a', side: 'RIGHT' }, { userId: 'b', side: 'LEFT' }], 2);
    expect(out).toEqual({ a: 1, b: 0 });
  });

  it('premier arrivé servi : le second « gauche » prend ce qui reste', () => {
    const out = placeBySide([{ userId: 'a', side: 'LEFT' }, { userId: 'b', side: 'LEFT' }], 2);
    expect(out).toEqual({ a: 0, b: 1 });
  });

  it('« peu importe » est servi EN DERNIER, même arrivé en premier', () => {
    // b déclare la gauche : il doit l'obtenir bien que a soit devant lui dans la liste.
    const out = placeBySide([{ userId: 'a', side: 'BOTH' }, { userId: 'b', side: 'LEFT' }], 2);
    expect(out).toEqual({ b: 0, a: 1 });
  });

  it('respecte les places déjà occupées de l\'équipe', () => {
    const out = placeBySide([{ userId: 'a', side: 'LEFT' }], 2, [0]);
    expect(out).toEqual({ a: 1 });
  });

  it('n\'assigne RIEN quand l\'équipe est pleine (l\'appelant laisse null, la lecture dérivera)', () => {
    const out = placeBySide([{ userId: 'a', side: 'LEFT' }], 2, [0, 1]);
    expect(out).toEqual({});
  });

  it('un côté déclaré mais pris passe avant un « peu importe » dans le remplissage', () => {
    // half = 3 : c veut la gauche (prise par le taken), a et b s'en moquent.
    const out = placeBySide(
      [{ userId: 'a', side: 'BOTH' }, { userId: 'b', side: 'BOTH' }, { userId: 'c', side: 'LEFT' }],
      3,
      [0],
    );
    expect(out).toEqual({ c: 1, a: 2 });
  });
});
