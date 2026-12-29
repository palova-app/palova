// Capture rapide de la page entière (scroll complet), sans authentification, pour un coup d'œil
// avant la vérification finale (Task 17). Usage : SCRATCH=… W=390 node scripts/vitrine/peek-page.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const PAGE_URL = E.URL || 'http://localhost:3006/pour-les-clubs';
const W = Number(E.W || 1440);
const OUT = fileURLToPath(new URL('../../../peek/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const { proc, wsUrl } = await launchChrome({ port: 9348, profile: `${E.SCRATCH}/chrome-peekpage` });
const cdp = connect(wsUrl); await cdp.ready;
let loaded = null; cdp.on('Page.loadEventFired', () => loaded && loaded());
try {
  await cdp.send('Page.enable');
  await cdp.send('Network.setCookie', { name: 'palova_theme', value: E.THEME || 'daylight', url: PAGE_URL });
  await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url: PAGE_URL });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: W < 700 });
  const wait = new Promise((r) => { loaded = r; setTimeout(r, 20000); });
  await cdp.send('Page.navigate', { url: PAGE_URL });
  await wait; await sleep(3000);
  // Fait défiler jusqu'en bas pour déclencher le chargement des médias, puis revient en haut.
  const h = await evaluate(cdp, 'window.scrollTo(0, document.body.scrollHeight); document.body.scrollHeight');
  await sleep(3500);
  await evaluate(cdp, 'window.scrollTo(0, 0); true');
  await sleep(500);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: W, height: h, scale: 1 } });
  const name = `${OUT}page-${W}-${E.THEME || 'daylight'}.png`;
  writeFileSync(name, Buffer.from(data, 'base64'));
  console.log('✓', name, 'hauteur', h);
} finally { cdp.close(); proc.kill(); }
