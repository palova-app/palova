// Vérifie qu'une image « loading=lazy » apparaît sous un défilement RÉEL (par petits pas, avec
// attente), pour distinguer un vrai bug d'un artefact de captureBeyondViewport (capture pleine
// page en une passe). Usage : SCRATCH=… node scripts/vitrine/peek-scroll.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const OUT = fileURLToPath(new URL('../../../peek/', import.meta.url));
mkdirSync(OUT, { recursive: true });

const { proc, wsUrl } = await launchChrome({ port: 9349, profile: `${E.SCRATCH}/chrome-scroll` });
const cdp = connect(wsUrl); await cdp.ready;
let loaded = null; cdp.on('Page.loadEventFired', () => loaded && loaded());
try {
  await cdp.send('Page.enable');
  const url = 'http://localhost:3006/pour-les-clubs';
  await cdp.send('Network.setCookie', { name: 'palova_theme', value: 'daylight', url });
  await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const wait = new Promise((r) => { loaded = r; setTimeout(r, 20000); });
  await cdp.send('Page.navigate', { url });
  await wait; await sleep(2000);

  const h = await evaluate(cdp, 'document.body.scrollHeight');
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    await evaluate(cdp, `window.scrollTo(0, ${Math.floor((h * i) / steps)}); true`);
    await sleep(400);
  }
  await sleep(1000);
  // Combien d'images `<img loading=lazy>` sont VIDES (naturalWidth 0) après ce parcours ?
  const broken = await evaluate(cdp, `[...document.querySelectorAll('img[loading="lazy"]')].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src)`);
  const total = await evaluate(cdp, `document.querySelectorAll('img[loading="lazy"]').length`);
  console.log(JSON.stringify({ total, broken }));
  await evaluate(cdp, 'window.scrollTo(0, 0); true');
  await sleep(400);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: h, scale: 1 } });
  writeFileSync(`${OUT}page-scrolled.png`, Buffer.from(data, 'base64'));
} finally { cdp.close(); proc.kill(); }
