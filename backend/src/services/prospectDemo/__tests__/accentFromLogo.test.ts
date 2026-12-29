import sharp from 'sharp';
import { accentFromLogo, nearestCatalogAccent } from '../accentFromLogo';

/** Fabrique un PNG uni de 64×64 à la couleur demandée. */
async function aplat(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 64, channels: 3, background: { r, g, b } } })
    .png().toBuffer();
}

describe('nearestCatalogAccent', () => {
  it('rend la teinte exacte quand elle est au catalogue', () => {
    expect(nearestCatalogAccent(9, 106, 202)).toBe('#096aca');
  });

  it('rapproche une couleur voisine de la teinte la plus proche', () => {
    expect(nearestCatalogAccent(12, 110, 198)).toBe('#096aca');
  });

  it('rapproche un vert franc vers la famille verte', () => {
    expect(nearestCatalogAccent(0, 150, 75)).toMatch(/^#(007a3d|009c4f|2fbd68)$/);
  });

  it('rapproche un gris vers la famille ardoise', () => {
    expect(nearestCatalogAccent(120, 135, 150)).toMatch(/^#(5c6c7e|78899c|96a8bb)$/);
  });
});

describe('accentFromLogo', () => {
  it('rend une teinte du catalogue pour un logo uni coloré', async () => {
    expect(await accentFromLogo(await aplat(9, 106, 202))).toBe('#096aca');
  });

  it('rend null pour un logo entièrement blanc', async () => {
    // ⚠️ Cas le plus fréquent en vrai : un logo sur fond blanc. Rendre « blanc » comme accent
    // donnerait un club illisible ; l'appelant retombe alors sur le bleu de marque.
    expect(await accentFromLogo(await aplat(255, 255, 255))).toBeNull();
  });

  it('rend null pour un logo entièrement noir', async () => {
    expect(await accentFromLogo(await aplat(0, 0, 0))).toBeNull();
  });

  it('rend null pour un logo en niveaux de gris', async () => {
    expect(await accentFromLogo(await aplat(128, 128, 128))).toBeNull();
  });

  it('ignore le fond blanc et retient la couleur du dessin', async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 255, b: 255 } } })
      .composite([{
        input: await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 190, g: 62, b: 30 } } }).png().toBuffer(),
        top: 22, left: 22,
      }])
      .png().toBuffer();
    expect(await accentFromLogo(png)).toMatch(/^#(be3e1e|e15e3f)$/);
  });

  it('rend null sur un fichier illisible plutôt que de lever', async () => {
    expect(await accentFromLogo(Buffer.from('pas une image'))).toBeNull();
  });
});
