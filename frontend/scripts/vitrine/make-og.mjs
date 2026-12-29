// Rend la carte d'aperçu de /pour-les-clubs (og-card.html) en JPEG 1200×630.
// Usage : SCRATCH=… node scripts/vitrine/make-og.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome, connect, sleep } from './cdp.mjs';

const E = process.env;
const html = pathToFileURL(fileURLToPath(new URL('./og-card.html', import.meta.url))).href;
const out = fileURLToPath(new URL('../../public/vitrine/og.jpg', import.meta.url));

const { proc, wsUrl } = await launchChrome({ port: 9347, profile: `${E.SCRATCH}/chrome-og` });
const cdp = connect(wsUrl); await cdp.ready;
try {
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: html });
  await sleep(4000); // la police Geist, puis l'image
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('✓ og.jpg', Math.round(Buffer.from(data, 'base64').length / 1024), 'Ko');
} finally { cdp.close(); proc.kill(); }
