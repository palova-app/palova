import { lockScroll, unlockScroll } from '../../lib/scrollLock';

afterEach(() => {
  document.body.style.overflow = '';
});

it('verrouille puis rétablit la valeur d’origine', () => {
  document.body.style.overflow = 'visible';
  lockScroll();
  expect(document.body.style.overflow).toBe('hidden');
  unlockScroll();
  expect(document.body.style.overflow).toBe('visible');
});

it('deux verrous imbriqués : le premier déverrouillage ne rétablit rien', () => {
  lockScroll();
  lockScroll();
  unlockScroll();
  expect(document.body.style.overflow).toBe('hidden');
  unlockScroll();
  expect(document.body.style.overflow).toBe('');
});

it('un déverrouillage de trop ne descend pas sous zéro', () => {
  unlockScroll();
  lockScroll();
  expect(document.body.style.overflow).toBe('hidden');
  unlockScroll();
  expect(document.body.style.overflow).toBe('');
});
