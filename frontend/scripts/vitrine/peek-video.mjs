// Contrôle d'une vidéo produite : ouvre le MP4 dans Chrome, et enregistre une image à chaque
// instant demandé, pour la regarder sans lecteur. Donne aussi sa durée et sa taille réelles.
// Usage : SCRATCH=… VIDEO=parties AT=0.5,4,8 node scripts/vitrine/peek-video.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const file = fileURLToPath(new URL(`../../public/vitrine/${E.VIDEO}.mp4`, import.meta.url));
const b64 = readFileSync(file).toString('base64');
const { proc, wsUrl } = await launchChrome({ port: 9346, profile: `${E.SCRATCH}/chrome-peek` });
const cdp = connect(wsUrl); await cdp.ready;
try {
  await cdp.send('Page.enable');
  const info = await evaluate(cdp, `(async () => {
    const v = document.createElement('video'); v.muted = true; v.src = 'data:video/mp4;base64,${b64}';
    document.body.style.margin = '0'; document.body.appendChild(v); window.__v = v;
    await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('illisible')); });
    return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  })()`);
  console.log(JSON.stringify(info));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: info.w, height: info.h, deviceScaleFactor: 1, mobile: false });
  for (const t of (E.AT || '1').split(',').map(Number)) {
    await evaluate(cdp, `(async () => { const v = window.__v; v.currentTime = ${t}; await new Promise((r) => (v.onseeked = r)); return true; })()`);
    await sleep(200);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    writeFileSync(`${E.SCRATCH}/peek-${E.VIDEO}-${t}.jpg`, Buffer.from(data, 'base64'));
  }
} finally { cdp.close(); proc.kill(); }
