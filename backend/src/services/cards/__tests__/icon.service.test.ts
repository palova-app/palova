import dns from 'dns/promises';
import sharp from 'sharp';
import { fetchLogo, renderBadge } from '../icon.service';

jest.mock('dns/promises');
const dnsLookup = dns.lookup as jest.Mock;

describe('fetchLogo — garde SSRF', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('rejette un protocole non http(s)', async () => {
    await expect(fetchLogo('file:///etc/passwd')).rejects.toThrow('LOGO_URL_INVALID');
  });

  it('rejette une IP littérale privée/loopback/link-local (metadata cloud)', async () => {
    await expect(fetchLogo('http://127.0.0.1/x')).rejects.toThrow('LOGO_URL_INVALID');
    await expect(fetchLogo('http://169.254.169.254/latest/meta-data/')).rejects.toThrow('LOGO_URL_INVALID');
    await expect(fetchLogo('http://10.0.0.5/x')).rejects.toThrow('LOGO_URL_INVALID');
    await expect(fetchLogo('http://192.168.1.1/x')).rejects.toThrow('LOGO_URL_INVALID');
    await expect(fetchLogo('http://[::1]/x')).rejects.toThrow('LOGO_URL_INVALID');
  });

  it('rejette localhost et un host qui résout vers une IP privée', async () => {
    await expect(fetchLogo('http://localhost/x')).rejects.toThrow('LOGO_URL_INVALID');
    dnsLookup.mockResolvedValue([{ address: '10.1.2.3', family: 4 }]);
    await expect(fetchLogo('http://internal.evil.example/x')).rejects.toThrow('LOGO_URL_INVALID');
  });

  it('accepte un host public et suit les redirections avec revalidation, refuse un rebond vers l interne', async () => {
    dnsLookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    global.fetch = jest.fn().mockResolvedValue({
      status: 302,
      headers: new Map([['location', 'http://169.254.169.254/latest/meta-data/']]),
    }) as any;
    await expect(fetchLogo('http://cdn.example.com/logo.png')).rejects.toThrow('LOGO_URL_INVALID');
  });

  it('télécharge normalement une image publique', async () => {
    dnsLookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Map(),
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }) as any;
    const buf = await fetchLogo('http://cdn.example.com/logo.png');
    expect(buf.byteLength).toBe(3);
  });
});

// --- Badge Android : silhouette, jamais un pavé ------------------------------
// Le badge est la petite icône de la barre d'état : Android n'en garde QUE l'alpha et la
// peint en aplat. Un logo « forme pleine » (le carré arrondi d'une icône d'app) y devient
// un carré blanc — d'où le repli sur la silhouette Palova au-delà d'un certain remplissage.

/** Logo de test : carré `size`, opacité posée pixel par pixel. */
async function logoWithAlpha(size: number, alphaAt: (x: number, y: number) => number): Promise<Buffer> {
  const alpha = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) alpha[y * size + x] = alphaAt(x, y);
  }
  return sharp({ create: { width: size, height: size, channels: 3, background: '#5e93da' } })
    .joinChannel(alpha, { raw: { width: size, height: size, channels: 1 } })
    .png().toBuffer();
}

/** Part de la surface réellement peinte dans le PNG rendu. */
async function fillRatio(png: Buffer): Promise<number> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3)
    .raw().toBuffer({ resolveWithObject: true });
  let opaque = 0;
  for (const a of data) if (a > 200) opaque++;
  return opaque / (info.width * info.height);
}

describe('renderBadge — le badge Android doit rester une SILHOUETTE', () => {
  it('rend la silhouette blanche d un logo creux', async () => {
    const r = 22; // disque de ~15 % de la surface
    const logo = await logoWithAlpha(100, (x, y) => ((x - 50) ** 2 + (y - 50) ** 2 <= r * r ? 255 : 0));
    const png = await renderBadge(logo, 96, 0.9);
    expect(png).not.toBeNull();
    expect(await fillRatio(png as Buffer)).toBeLessThan(0.3);
  });

  it('refuse un logo TOTALEMENT opaque (repli Palova)', async () => {
    const logo = await logoWithAlpha(100, () => 255);
    expect(await renderBadge(logo, 96, 0.9)).toBeNull();
  });

  it('refuse un carré arrondi : opaque partout SAUF les coins, il rendrait un pavé blanc', async () => {
    // Le cas réel observé en prod : le logo du club est un carré arrondi, donc il porte
    // juste assez de transparence (les coins) pour passer le garde « totalement opaque ».
    const coin = (x: number, y: number) => {
      const cx = x < 12 ? 12 : x > 87 ? 87 : x;
      const cy = y < 12 ? 12 : y > 87 ? 87 : y;
      return (x - cx) ** 2 + (y - cy) ** 2 > 144;
    };
    const logo = await logoWithAlpha(100, (x, y) => (coin(x, y) ? 0 : 255));
    expect(await renderBadge(logo, 96, 0.9)).toBeNull();
  });
});
