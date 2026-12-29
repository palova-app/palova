// Enregistre les trois scènes animées de la vitrine, sans rien installer : Chrome filme la page
// (Page.startScreencast), puis une page vierge rejoue les images à leur cadence réelle dans un
// <canvas> que MediaRecorder encode en MP4 H.264 (lisible sur iPhone).
// Usage : SCRATCH=… DEMO_PASSWORD=… PLAYER_EMAIL=… MATCH_ID=… TOURNAMENT_ID=… SCORE_MATCH_ID=…
//         STAFF_EMAIL=… ONLY=parties|ouverture|tournois [API=…] [CLUB=…]
//         node scripts/vitrine/record-videos.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const API = E.API || 'http://localhost:3011';
const CLUB = E.CLUB || 'http://demo.localhost:3006';
const OUT = fileURLToPath(new URL('../../public/vitrine/', import.meta.url));

async function login(email) {
  const r = await fetch(`${API}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: E.DEMO_PASSWORD }),
  });
  const j = await r.json();
  if (!j.token) throw new Error(`login ${email}`);
  return j.token;
}

// Le rond qui montre où l'on tape : injecté, puis déplacé avant chaque geste.
const CURSOR = `(() => { if (document.getElementById('__tap')) return true; const d = document.createElement('div'); d.id = '__tap';
  Object.assign(d.style, { position: 'fixed', zIndex: 2147483647, width: '38px', height: '38px', borderRadius: '50%',
    background: 'rgba(9,106,202,0.22)', border: '2px solid rgba(9,106,202,0.85)', left: '70%', top: '110%',
    transform: 'translate(-50%,-50%)', transition: 'left .6s ease, top .6s ease, transform .15s', pointerEvents: 'none' });
  document.body.appendChild(d); return true; })()`;

async function tap(cdp, selectorJs) {
  const box = await evaluate(cdp, `(() => { const el = ${selectorJs}; if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error(`introuvable : ${selectorJs}`);
  await evaluate(cdp, CURSOR);
  await evaluate(cdp, `(() => { const d = document.getElementById('__tap'); d.style.left = '${box.x}px'; d.style.top = '${box.y}px'; return true; })()`);
  await sleep(800);
  await evaluate(cdp, `(() => { document.getElementById('__tap').style.transform = 'translate(-50%,-50%) scale(.75)'; return true; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  }
  await sleep(180);
  await evaluate(cdp, `(() => { const d = document.getElementById('__tap'); if (d) d.style.transform = 'translate(-50%,-50%)'; return true; })()`);
}

const byText = (re, sel = 'button') => `[...document.querySelectorAll('${sel}')].find((b) => ${re}.test(b.textContent || ''))`;
const PHONE = { width: 390, height: 844, mobile: true };

const SCENES = [
  {
    name: 'parties', vp: PHONE, who: 'player', url: () => `${CLUB}/parties/${E.MATCH_ID}`, bitrate: 1_400_000,
    // Un joueur prend la dernière place : on le voit taper, confirmer, puis apparaître.
    async play(cdp) {
      await sleep(1500);
      await tap(cdp, byText(/Rejoindre/));
      await sleep(2600); // la feuille finit de monter avant qu'on vise son bouton
      await tap(cdp, byText(/Rejoindre la partie/));
      await sleep(5000);
    },
  },
  {
    name: 'ouverture', vp: PHONE, who: 'player', url: () => `${CLUB}/reserver`, bitrate: 1_400_000,
    // La mise en vente du club est réglée pour tomber pendant la prise (cf. le mode d'emploi).
    async play(cdp) {
      await sleep(1000);
      await tap(cdp, `document.querySelector('button[aria-label*="ouvre bientôt"]')`);
      await evaluate(cdp, 'window.scrollTo({ top: 0 }); true');
      await sleep(Number(E.OPEN_WAIT_MS || 16000));
    },
  },
  {
    name: 'tournois', vp: { width: 1920, height: 1080, mobile: false }, who: null, bitrate: 1_500_000,
    url: () => `${CLUB}/tournois/${E.TOURNAMENT_ID}/ecran`, maxWidth: 1600,
    // Un score tombe pendant qu'on filme : l'écran le reprend à son prochain rafraîchissement.
    async play(cdp) {
      await sleep(1500);
      await evaluate(cdp, `(() => { const b = ${byText(/^Tour 1$/)}; if (b) b.click(); return true; })()`);
      await sleep(3000);
      const staff = await login(E.STAFF_EMAIL);
      const club = await (await fetch(`${API}/api/clubs/demo`)).json();
      const base = `${API}/api/clubs/${club.id}/admin/tournaments/${E.TOURNAMENT_ID}/draw/matches/${E.SCORE_MATCH_ID}/score`;
      const r = await fetch(base, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff}` },
        body: JSON.stringify({ sets: [[6, 3], [6, 2]], winner: 1 }),
      });
      if (!r.ok) console.warn('score non saisi', r.status, await r.text());
      await sleep(17000);
    },
  },
];

const tokens = { player: await login(E.PLAYER_EMAIL) };

const { proc, wsUrl } = await launchChrome({ profile: `${E.SCRATCH}/chrome-rec` });
const cdp = connect(wsUrl); await cdp.ready;
try {
  await cdp.send('Page.enable'); await cdp.send('Network.enable');
  for (const s of SCENES.filter((x) => !E.ONLY || E.ONLY.split(',').includes(x.name))) {
    await cdp.send('Network.clearBrowserCookies');
    if (s.who) await cdp.send('Network.setCookie', { name: 'token', value: tokens[s.who], url: CLUB });
    await cdp.send('Network.setCookie', { name: 'palova_theme', value: 'daylight', url: CLUB });
    await cdp.send('Network.setCookie', { name: 'palova_consent', value: 'denied', url: CLUB });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: s.vp.width, height: s.vp.height, deviceScaleFactor: 1, mobile: s.vp.mobile });
    await cdp.send('Page.navigate', { url: s.url() });
    await sleep(8000);
    await evaluate(cdp, `document.querySelectorAll('nextjs-portal').forEach((n) => n.remove()); document.querySelectorAll('[role="status"]').forEach((n) => { if (!n.closest('[role="dialog"]')) n.remove(); }); true`);
    await evaluate(cdp, CURSOR);

    const frames = [];
    const off = cdp.on('Page.screencastFrame', (p) => {
      frames.push({ data: p.data, t: p.metadata.timestamp });
      cdp.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', {
      format: 'jpeg', quality: 88, maxWidth: s.maxWidth ?? s.vp.width, maxHeight: s.vp.height, everyNthFrame: 1,
    });
    await s.play(cdp);
    await cdp.send('Page.stopScreencast');
    off();
    console.log(s.name, frames.length, 'images');
    if (frames.length < 2) throw new Error('aucune image filmée');

    // Encodage : on rejoue les images à leur cadence réelle dans un canvas, filmé par MediaRecorder.
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(600);
    await evaluate(cdp, 'window.__frames = []; true');
    for (let i = 0; i < frames.length; i += 15) {
      await evaluate(cdp, `window.__frames.push(...${JSON.stringify(frames.slice(i, i + 15))}); true`);
    }
    const b64 = await evaluate(cdp, `(async () => {
      const F = window.__frames;
      const imgs = await Promise.all(F.map((f) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/jpeg;base64,' + f.data; })));
      const W = imgs[0].naturalWidth - (imgs[0].naturalWidth % 2), H = imgs[0].naturalHeight - (imgs[0].naturalHeight % 2);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      const mime = ['video/mp4;codecs=avc1.4D401F', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: ${s.bitrate} });
      const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
      g.drawImage(imgs[0], 0, 0, W, H); rec.start();
      await new Promise((r) => setTimeout(r, 400));
      for (let i = 1; i < imgs.length; i++) {
        await new Promise((r) => setTimeout(r, Math.max(0, (F[i].t - F[i - 1].t) * 1000)));
        g.drawImage(imgs[i], 0, 0, W, H);
      }
      await new Promise((r) => setTimeout(r, 1200));
      rec.stop(); await new Promise((r) => (rec.onstop = r));
      const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let str = ''; for (let i = 0; i < buf.length; i += 8192) str += String.fromCharCode(...buf.subarray(i, i + 8192));
      return btoa(str);
    })()`);
    const buf = Buffer.from(b64, 'base64');
    writeFileSync(`${OUT}${s.name}.mp4`, buf);
    console.log('✓', s.name, Math.round(buf.length / 1024), 'Ko');
  }
} finally { cdp.close(); proc.kill(); }
