import { formatFileSize } from '@/lib/supportAttachments';

describe('formatFileSize', () => {
  it('affiche les octets sous 1 Ko', () => {
    expect(formatFileSize(512)).toBe('512 o');
  });

  it('affiche les kilo-octets arrondis sous 1 Mo', () => {
    expect(formatFileSize(2048)).toBe('2 Ko');
  });

  it('affiche les méga-octets avec une décimale', () => {
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 Mo');
  });
});
