// Test préalable : ce Chrome sait-il encoder du MP4 H.264 avec MediaRecorder ? Sans ça, pas de
// vidéo lisible sur iPhone, et la vitrine passe aux captures animées.
import { writeFileSync } from 'node:fs';
import { launchChrome, connect, evaluate } from './cdp.mjs';

const SCRATCH = process.env.SCRATCH || './.vitrine-tmp';
const { proc, wsUrl } = await launchChrome({ profile: `${SCRATCH}/chrome-spike` });
const cdp = connect(wsUrl); await cdp.ready;
try {
  const out = await evaluate(cdp, `(async () => {
    const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9'];
    const supported = types.filter((t) => MediaRecorder.isTypeSupported(t));
    const mime = supported.find((t) => t.startsWith('video/mp4'));
    if (!mime) return { supported, b64: null };
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: mime, videoBitsPerSecond: 2000000 });
    const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    const t0 = performance.now();
    await new Promise((done) => {
      const tick = () => {
        const t = (performance.now() - t0) / 2000;
        g.fillStyle = '#eef3fb'; g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#096aca'; g.fillRect(40 + t * 500, 140, 80, 80);
        t < 1 ? setTimeout(tick, 33) : done();
      };
      tick();
    });
    rec.stop(); await new Promise((r) => (rec.onstop = r));
    const buf = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
    return { supported, mime, b64: btoa(s) };
  })()`);
  console.log('Types acceptés :', out.supported);
  if (!out.b64) { console.log('ÉCHEC : aucun MP4. Repli = captures animées.'); process.exitCode = 2; }
  else {
    const buf = Buffer.from(out.b64, 'base64');
    writeFileSync(`${SCRATCH}/spike.mp4`, buf);
    console.log(`OK : ${out.mime} → ${SCRATCH}/spike.mp4 (${buf.length} octets)`);
  }
} finally { cdp.close(); proc.kill(); }
