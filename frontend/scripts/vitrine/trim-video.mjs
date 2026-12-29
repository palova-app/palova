// Recompose un extrait court à partir d'une vidéo déjà enregistrée : deux fenêtres (« avant »,
// « après ») jouées à la suite, sans attendre un nouvel événement réel. Rejoue la source dans un
// <video> caché et réencode en MP4 via MediaRecorder, comme record-videos.mjs.
// Usage : SCRATCH=… SRC=ouverture WINDOWS="0-1.6,17.5-22" node scripts/vitrine/trim-video.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChrome, connect, evaluate, sleep } from './cdp.mjs';

const E = process.env;
const dir = fileURLToPath(new URL('../../public/vitrine/', import.meta.url));
const b64 = readFileSync(`${dir}${E.SRC}.mp4`).toString('base64');
const windows = (E.WINDOWS || '0-2,-4').split(',').map((w) => w.split('-').map(Number));

const { proc, wsUrl } = await launchChrome({ port: 9350, profile: `${E.SCRATCH}/chrome-trim` });
const cdp = connect(wsUrl); await cdp.ready;
try {
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: Number(E.W || 390), height: Number(E.H || 844), deviceScaleFactor: 1, mobile: true });
  const info = await evaluate(cdp, `(async () => {
    const v = document.createElement('video'); v.muted = true; v.src = 'data:video/mp4;base64,${b64}';
    document.body.style.margin = '0'; document.body.appendChild(v); window.__v = v;
    await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('illisible')); });
    return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  })()`);
  console.log('source', JSON.stringify(info));
  const resolved = windows.map(([a, b]) => [a < 0 ? info.duration + a : a, b < 0 ? info.duration + b : (b ?? info.duration)]);
  console.log('fenêtres', JSON.stringify(resolved));

  const b64out = await evaluate(cdp, `(async () => {
    const v = window.__v;
    const c = document.createElement('canvas'); c.width = ${info.w} - (${info.w} % 2); c.height = ${info.h} - (${info.h} % 2);
    const g = c.getContext('2d');
    const mime = ['video/mp4;codecs=avc1.4D401F', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: ${Number(E.BITRATE || 1_200_000)} });
    const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
    const seek = (t) => new Promise((r) => { v.currentTime = t; v.onseeked = r; });
    const draw = () => g.drawImage(v, 0, 0, c.width, c.height);

    const windows = ${JSON.stringify(resolved)};
    await seek(windows[0][0]); draw(); rec.start();
    await new Promise((r) => setTimeout(r, 300));
    for (const [a, b] of windows) {
      await seek(a); draw();
      await v.play();
      const start = performance.now();
      while (v.currentTime < b && performance.now() - start < (b - a + 1) * 1000) {
        draw(); await new Promise((r) => requestAnimationFrame(r));
      }
      v.pause();
    }
    draw();
    await new Promise((r) => setTimeout(r, 500));
    rec.stop(); await new Promise((r) => (rec.onstop = r));
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
    return btoa(s);
  })()`);
  const buf = Buffer.from(b64out, 'base64');
  writeFileSync(`${dir}${E.SRC}.mp4`, buf);
  console.log('✓', `${E.SRC}.mp4`, Math.round(buf.length / 1024), 'Ko');
} finally { cdp.close(); proc.kill(); }
