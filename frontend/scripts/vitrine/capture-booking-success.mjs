// Réserve un vrai créneau (comme un joueur), et capture l'écran de succès avec le panneau
// « Limiter le niveau des joueurs » ouvert — pour la section « niveau » de la vitrine.
// Usage : SCRATCH=… PLAYER_EMAIL=… DEMO_PASSWORD=… node scripts/vitrine/capture-booking-success.mjs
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

const token = await login(E.PLAYER_EMAIL);
const { proc, wsUrl } = await launchChrome({ port: 9358, profile: `${E.SCRATCH}/chrome-booksuccess` });
const cdp = connect(wsUrl); await cdp.ready;
let loaded = null; cdp.on('Page.loadEventFired', () => loaded && loaded());
try {
  await cdp.send('Page.enable'); await cdp.send('Network.enable');
  await cdp.send('Network.setCookie', { name: 'token', value: token, url: CLUB });
  await cdp.send('Network.setCookie', { name: 'palova_theme', value: 'daylight', url: CLUB });
  await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url: CLUB });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  const wait = new Promise((r) => { loaded = r; setTimeout(r, 20000); });
  await cdp.send('Page.navigate', { url: `${CLUB}/reserver` });
  await wait; await sleep(4000);
  await evaluate(cdp, `document.querySelectorAll('[role="status"]').forEach((n) => { if (!n.closest('[role="dialog"]')) n.remove(); }); true`);

  // Un jour un peu plus loin : les jours proches peuvent être déjà complets (essais précédents).
  let slotOk = false;
  for (const day of ['Lun28', 'Mar29', 'Mer30', 'Jeu01', 'Ven02', 'Sam03', 'Dim04']) {
    await evaluate(cdp, clickBy(byText(new RegExp(`^${day}$`), 'button')));
    await sleep(1500);
    slotOk = await evaluate(cdp, clickBy(`document.querySelector('.rv-slot')`));
    if (slotOk) break;
  }
  if (!slotOk) throw new Error('aucun créneau .rv-slot cliquable trouvé');
  await sleep(2000);

  // « Régler au club » si l'avenue est proposée (best-effort, elle peut déjà être présélectionnée).
  await evaluate(cdp, clickBy(byText(/Régler au club/, 'button,div')));
  await sleep(600);

  const confirmOk = await evaluate(cdp, clickBy(byText(/^Confirmer la réservation$/)));
  if (!confirmOk) {
    const dbg = await evaluate(cdp, `[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean)`);
    throw new Error('bouton « Confirmer la réservation » introuvable — boutons visibles : ' + JSON.stringify(dbg));
  }

  // Attend « Réservation confirmée ! » (jusqu'à 15 s).
  let confirmed = false;
  for (let i = 0; i < 30; i++) {
    confirmed = await evaluate(cdp, `document.body.textContent.includes('Réservation confirmée')`);
    if (confirmed) break;
    await sleep(500);
  }
  if (!confirmed) throw new Error('« Réservation confirmée ! » jamais apparu');
  await sleep(1500);

  // « Ouverte » d'abord : la fourchette de niveau ne s'affiche que sur une partie ouverte.
  const openOk = await evaluate(cdp, clickBy(byText(/^Ouverte$/, 'button,div')));
  if (!openOk) console.warn('  ⚠ tuile « Ouverte » introuvable');
  let switchOk = false;
  for (let i = 0; i < 10 && !switchOk; i++) {
    await sleep(500);
    switchOk = await evaluate(cdp, clickBy(`document.querySelector('[aria-label="Limiter le niveau"]')`));
  }
  if (!switchOk) console.warn('  ⚠ interrupteur « Limiter le niveau » introuvable après 5 s');
  await sleep(1200);
  await evaluate(cdp, `document.querySelectorAll('[role="status"]').forEach((n) => { if (!n.closest('[role="dialog"]')) n.remove(); }); true`);
  // Centre le cadrage sur le panneau « Limiter le niveau », pas en bas de page : c'est lui
  // qu'on veut voir, avec la confirmation juste au-dessus. `block:'center'` cible le haut du
  // panneau ; la fourchette (dépliée par le clic) pousse le bas hors champ, d'où le décalage.
  await evaluate(cdp, `document.querySelector('[aria-label="Limiter le niveau"]')?.scrollIntoView({ block: 'center' }); true`);
  await sleep(800);
  // Cadrage mesuré : le haut de la confirmation juste sous le bandeau, pour que la fourchette
  // de niveau (dépliée par le clic) tienne dans les 844 px de la capture.
  // Ancré sur le HAUT de la confirmation : la hauteur du contenu varie d'une réservation à
  // l'autre (date, prix), un cadrage précis à 844 px dérivait d'un essai à l'autre. On capture
  // large (1500 px) et on découpe soi-même la fenêtre finale ensuite (voir crop-niveau.mjs).
  await evaluate(cdp, `(() => { const b = [...document.querySelectorAll('*')].find((e) => e.textContent === 'Réservation confirmée !' && e.children.length === 0); const top = b ? b.getBoundingClientRect().top + window.scrollY : window.scrollY; window.scrollTo(0, Math.max(0, top - 16)); return true; })()`);
  await sleep(500);

  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 390, height: 1500, scale: 1 } });
  writeFileSync(`${OUT}niveau-tall.png`, Buffer.from(data, 'base64'));
  console.log('✓ niveau-tall.png (à découper avec crop-niveau.mjs)');
} finally { cdp.close(); proc.kill(); }
