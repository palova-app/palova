// Capture le fil de discussion d'une partie ouverte (feuille OpenMatchChatSheet, ouverte via
// « Discuter »), pour la section « chat » de la vitrine.
// Usage : SCRATCH=… PLAYER_EMAIL=… DEMO_PASSWORD=… MATCH_ID=… node scripts/vitrine/capture-chat.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const API = E.API || 'http://localhost:3011';
const CLUB = E.CLUB || 'http://demo.localhost:3006';
const OUT = fileURLToPath(new URL('../../public/vitrine/', import.meta.url));

async function login(email) {
  const r = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: E.DEMO_PASSWORD }) });
  const j = await r.json(); if (!j.token) throw new Error(email); return j.token;
}
const clickBy = (js) => `(() => { const el = ${js}; if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
const byText = (re, sel = 'button') => `[...document.querySelectorAll('${sel}')].find((b) => ${re}.test(b.textContent || ''))`;

const PHONE = { width: 390, height: 844, mobile: true };
const token = await login(E.PLAYER_EMAIL);
const { proc, wsUrl } = await launchChrome({ port: 9352, profile: `${E.SCRATCH}/chrome-chat` });
const cdp = connect(wsUrl); await cdp.ready;
let loaded = null; cdp.on('Page.loadEventFired', () => loaded && loaded());
try {
  await cdp.send('Page.enable'); await cdp.send('Network.enable');
  await cdp.send('Network.setCookie', { name: 'token', value: token, url: CLUB });
  await cdp.send('Network.setCookie', { name: 'palova_theme', value: 'daylight', url: CLUB });
  await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url: CLUB });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
  const wait = new Promise((r) => { loaded = r; setTimeout(r, 20000); });
  await cdp.send('Page.navigate', { url: `${CLUB}/parties/${E.MATCH_ID}` });
  await wait; await sleep(3500);
  const ok = await evaluate(cdp, clickBy(byText(/^Discuter$/)));
  if (!ok) throw new Error('bouton Discuter introuvable');
  await sleep(2500);
  await evaluate(cdp, `document.querySelectorAll('[role="status"]').forEach((n) => { if (!n.closest('[role="dialog"]')) n.remove(); }); true`);
  await sleep(300);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 82, clip: { x: 0, y: 0, width: PHONE.width, height: PHONE.height, scale: 1 } });
  writeFileSync(`${OUT}chat@2x.webp`, Buffer.from(data, 'base64'));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 1, mobile: true });
  const { data: d1 } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 82, clip: { x: 0, y: 0, width: PHONE.width, height: PHONE.height, scale: 1 } });
  writeFileSync(`${OUT}chat.webp`, Buffer.from(d1, 'base64'));
  console.log('✓ chat.webp / chat@2x.webp');
} finally { cdp.close(); proc.kill(); }
