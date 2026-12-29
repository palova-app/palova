// Captures de la vitrine, sur le club de démonstration LOCAL. WebP natif de Chrome (aucune
// conversion), deux densités par capture pour le srcset.
// Usage : SCRATCH=… PLAYER_EMAIL=… STAFF_EMAIL=… DEMO_PASSWORD=… MATCH_ID=… TOURNAMENT_ID=…
//         PLAYER_ID=… [API=http://localhost:3011] [CLUB=http://demo.localhost:3006] [ONLY=nom]
//         node scripts/vitrine/capture-shots.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const API = E.API || 'http://localhost:3011';
const CLUB = E.CLUB || 'http://demo.localhost:3006';
const OUT = fileURLToPath(new URL('../../public/vitrine/', import.meta.url));
mkdirSync(OUT, { recursive: true });

async function login(email, password) {
  const r = await fetch(`${API}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const j = await r.json();
  if (!j.token) throw new Error(`login ${email} : ${JSON.stringify(j)}`);
  return j.token;
}

const PHONE = { width: 390, height: 844, mobile: true };
const SCREEN = { width: 1440, height: 900, mobile: false };
const TV = { width: 1920, height: 1080, mobile: false };

const clickBy = (js) => `(() => { const el = ${js}; if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
const byText = (re, sel = 'button,a') => `[...document.querySelectorAll('${sel}')].find((b) => ${re}.test(b.textContent || ''))`;

export const SHOTS = [
  { name: 'parties', who: 'player', vp: PHONE, url: () => `${CLUB}/parties/${E.MATCH_ID}` },
  // ⚠️ « niveau » n'est PAS ici : sa capture vient de capture-booking-success.mjs (l'écran de
  // succès d'une vraie réservation, panneau « Limiter le niveau » ouvert) — la remettre dans
  // cette liste écraserait ce montage au prochain `ONLY=` sans niveau ou run complet.
  {
    name: 'ouverture', who: 'player', vp: PHONE, url: () => `${CLUB}/reserver`,
    before: clickBy(`document.querySelector('button[aria-label*="ouvre bientôt"]')`),
  },
  {
    // L'écran de salle (`DrawTv`, `/ecran`), sur son bandeau d'entête bleu — capturé SANS
    // cliquer dans un tour (un clic scrolle sous le bandeau, sur fond blanc).
    name: 'tournois', who: 'none', vp: TV, url: () => `${CLUB}/tournois/${E.TOURNAMENT_ID}/ecran`, wait: 6000,
  },
  { name: 'fiche', who: 'player', vp: PHONE, url: () => `${CLUB}/joueurs/${E.PLAYER_ID}` },
  { name: 'site', who: 'none', vp: SCREEN, url: () => `${CLUB}/`, before: clickBy(byText(/^›$/, 'button')) },
  { name: 'caisse', who: 'desk', vp: SCREEN, url: () => `${CLUB}/admin/encaissement` },
  {
    name: 'paiement', who: 'player', vp: PHONE, url: () => `${CLUB}/parties/${E.MATCH_ID}`,
    before: clickBy(byText(/Rejoindre/, 'button')),
  },
];

const tokens = {
  player: await login(E.PLAYER_EMAIL, E.DEMO_PASSWORD),
  desk: await login(E.DESK_EMAIL || 'accueil@demo.palova.fr', E.DEMO_PASSWORD),
};

const { proc, wsUrl } = await launchChrome({ profile: `${E.SCRATCH}/chrome-shots` });
const cdp = connect(wsUrl); await cdp.ready;
let loaded = null; cdp.on('Page.loadEventFired', () => loaded && loaded());
try {
  await cdp.send('Page.enable'); await cdp.send('Network.enable');
  for (const s of SHOTS.filter((x) => !E.ONLY || E.ONLY.split(',').includes(x.name))) {
    await cdp.send('Network.clearBrowserCookies');
    if (s.who !== 'none') await cdp.send('Network.setCookie', { name: 'token', value: tokens[s.who], url: CLUB });
    // Mode jour forcé (les captures sont des objets fixes, cf. DeviceFrame), consentement tranché.
    await cdp.send('Network.setCookie', { name: 'palova_theme', value: 'daylight', url: CLUB });
    await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url: CLUB });
    for (const scale of [2, 3]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: s.vp.width, height: s.vp.height, deviceScaleFactor: scale, mobile: s.vp.mobile });
      const wait = new Promise((r) => { loaded = r; setTimeout(r, 30000); });
      await cdp.send('Page.navigate', { url: s.url() });
      await wait; await sleep(s.wait ?? 4000);
      if (s.before) {
        const ok = await evaluate(cdp, s.before);
        if (!ok) console.warn('  ⚠ geste préalable introuvable :', s.name);
        await sleep(2500);
      }
      // Rien de passager dans l'image : bandeau de démo, bannière de consentement, toasts.
      await evaluate(cdp, `document.querySelectorAll('nextjs-portal').forEach((n) => n.remove()); document.querySelectorAll('[role="status"]').forEach((n) => { if (!n.closest('[role="dialog"]')) n.remove(); }); window.scrollTo(0, 0); true`);
      await sleep(300);
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'webp', quality: 96, clip: { x: 0, y: 0, width: s.vp.width, height: s.vp.height, scale: 1 },
      });
      // ⚠️ scale 2 = fichier « 1x » du srcset, scale 3 = « 2x » : les deux sont capturés à une
      // densité SUPÉRIEURE à leur usage CSS nominal, pour rester nets sur un écran très HiDPI.
      writeFileSync(`${OUT}${s.name}${scale === 3 ? '@2x' : ''}.webp`, Buffer.from(data, 'base64'));
      console.log('✓', s.name, scale);
    }
  }
} finally { cdp.close(); proc.kill(); }
