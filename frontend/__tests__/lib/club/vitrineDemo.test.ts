import { readVia, demoUrlFor } from '@/lib/club/vitrineDemo';

describe('readVia', () => {
  it('lit ?via=linkedin / instagram', () => {
    expect(readVia('?via=linkedin')).toBe('linkedin');
    expect(readVia('?x=1&via=Instagram')).toBe('instagram');
  });
  it('autre chose → null', () => {
    expect(readVia('')).toBeNull();
    expect(readVia('?via=tiktok')).toBeNull();
  });
});

describe('demoUrlFor', () => {
  it('prod : demo.<racine>', () => {
    expect(demoUrlFor('palova.fr', 'https:')).toBe('https://demo.palova.fr/');
  });
  it('garde le port en local', () => {
    expect(demoUrlFor('localhost:3000', 'http:')).toBe('http://demo.localhost:3000/');
  });
  it('depuis www, pas de www.demo', () => {
    expect(demoUrlFor('www.palova.fr', 'https:')).toBe('https://demo.palova.fr/');
  });
});
