/**
 * Faux Neop : imite l'API d'une serrure connectée ET son clavier, pour essayer le code de porte
 * sans matériel. Tout vit en mémoire, rien ne sort du poste.
 *
 * ⚠️ Il imite ce que la doc v3.1 (2022) DIT, pas ce que le vrai service fait : les noms des champs
 *    des réponses (`token`, `code`, `id`) restent à confirmer sur un vrai compte.
 */
import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { randomBytes, randomInt } from 'crypto';

export const FAKE_LOGIN = 'club-test';
export const FAKE_PASSWORD = 'porte-test';

/** Pannes déclenchables : lente, en erreur, code jamais prêt, session coupée (une fois). */
export type Failure = 'none' | 'slow' | 'error' | 'code_not_ready';
interface FakeAccess { id: number; area: number; name: string; start: number; end: number; code: string; createdAt: number }

export function createFakeNeop({ codeDelayMs = 5000, slowMs = 20_000 } = {}) {
  const areas = [
    { id: 101, name: 'Entrée principale', timeZone: 'Europe/Paris' },
    { id: 102, name: 'Bâtiment B', timeZone: 'Europe/Paris' },
  ];
  const state = {
    failure: 'none' as Failure,
    clockOffsetMin: 0,
    accesses: new Map<number, FakeAccess>(),
    tokens: new Set<string>(),
    journal: [] as string[],
    nextId: 5001,
  };
  const now = () => Date.now() + state.clockOffsetMin * 60_000;
  const log = (line: string) => { state.journal.unshift(`${new Date().toLocaleTimeString('fr-FR')}  ${line}`); state.journal.length = Math.min(state.journal.length, 40); };

  /** Ce que ferait la serrure : ce code ouvre-t-il cette porte, maintenant ? */
  function tryCode(area: number, code: string): { open: boolean; message: string } {
    const matches = [...state.accesses.values()].filter((a) => a.area === area && a.code === code);
    if (matches.length === 0) return { open: false, message: 'Code inconnu sur cette porte' };
    if (matches.some((a) => now() >= a.start && now() <= a.end)) return { open: true, message: 'Porte ouverte' };
    return { open: false, message: matches.every((a) => now() < a.start) ? 'Trop tôt' : 'Trop tard' };
  }

  const app = express();
  app.use(express.json());
  const api = express.Router();

  api.use((_req, res, next) => {
    if (state.failure === 'error') return void res.status(500).json({ error: 'panne simulée' });
    if (state.failure === 'slow') return void setTimeout(() => next(), slowMs);
    next();
  });
  api.post('/login', multer().none(), (req, res) => {
    if (req.body?.pseudo !== FAKE_LOGIN || req.body?.password !== FAKE_PASSWORD) return void res.status(401).json({ error: 'identifiants refusés' });
    const token = randomBytes(12).toString('hex');
    state.tokens.add(token);
    log('Connexion de Palova');
    res.json({ token });
  });
  api.use((req: Request, res: Response, next: NextFunction) => {
    if (!state.tokens.has(String(req.headers['x-auth-token'] ?? ''))) return void res.status(401).json({ error: 'session expirée' });
    next();
  });
  api.get('/list_espaces', (_req, res) => { res.json(areas); });

  api.param('area', (req, res, next, value) => {
    if (!areas.some((a) => a.id === Number(value))) return void res.status(404).json({ error: 'espace inconnu' });
    next();
  });
  /** Format exact de la doc : décalage horaire SANS deux-points. */
  const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d{4}$/;
  const parse = (v: unknown) => (typeof v === 'string' && DATE.test(v) ? Date.parse(v.replace(/(\d\d)$/, ':$1')) : NaN);

  api.post('/:area/new_reservation', (req, res) => {
    const start = parse(req.body?.start); const end = parse(req.body?.end);
    if (!req.body?.name || !(end > start)) return void res.status(400).json({ error: 'demande invalide' });
    const used = new Set([...state.accesses.values()].map((a) => a.code));
    let code: string;
    do { code = String(randomInt(0, 10_000)).padStart(4, '0'); } while (used.has(code));
    const access: FakeAccess = { id: state.nextId++, area: Number(req.params.area), name: String(req.body.name), start, end, code, createdAt: Date.now() };
    state.accesses.set(access.id, access);
    log(`Accès ${access.id} créé (${access.name})`);
    res.json({ id: access.id });
  });
  const find = (req: Request, res: Response): FakeAccess | null => {
    const a = state.accesses.get(Number(req.params.id));
    if (!a || a.area !== Number(req.params.area)) { res.status(404).json({ error: 'accès inconnu' }); return null; }
    return a;
  };
  api.put('/:area/edit_reservation/:id', (req, res) => {
    const a = find(req, res); if (!a) return;
    const start = parse(req.body?.start); const end = parse(req.body?.end);
    if (!(end > start)) return void res.status(400).json({ error: 'demande invalide' });
    Object.assign(a, { start, end });
    log(`Accès ${a.id} déplacé`);
    res.json({ id: a.id });
  });
  api.delete('/:area/delete_reservation/:id', (req, res) => {
    const a = find(req, res); if (!a) return;
    state.accesses.delete(a.id);
    log(`Accès ${a.id} supprimé`);
    res.json({ ok: true });
  });
  api.get('/:area/code_reservation/:id', (req, res) => {
    const a = find(req, res); if (!a) return;
    if (state.failure === 'code_not_ready' || Date.now() - a.createdAt < codeDelayMs) return void res.status(404).json({ error: 'code pas encore prêt' });
    res.json({ code: a.code });
  });
  api.get('/:area/materials_state', (_req, res) => { res.json([{ name: 'Clavier (faux)', state: 'online' }]); });
  app.use('/api/ext', api);

  // --- Le clavier et les réglages de l'essai ---
  app.get('/', (_req, res) => { res.type('html').send(PAGE); });
  app.get('/essai/etat', (_req, res) => {
    res.json({
      now: now(), clockOffsetMin: state.clockOffsetMin, failure: state.failure, areas, journal: state.journal,
      accesses: [...state.accesses.values()].map(({ createdAt: _c, ...a }) => a).sort((a, b) => a.start - b.start),
    });
  });
  app.post('/essai/code', (req, res) => {
    const r = tryCode(Number(req.body?.area), String(req.body?.code ?? ''));
    log(`Clavier : ${r.message}`);
    res.json(r);
  });
  app.post('/essai/reglages', (req, res) => {
    const { failure, clockOffsetMin, expireSessions } = req.body ?? {};
    if (['none', 'slow', 'error', 'code_not_ready'].includes(failure)) state.failure = failure;
    if (Number.isFinite(clockOffsetMin)) state.clockOffsetMin = clockOffsetMin;
    if (expireSessions === true) { state.tokens.clear(); log('Session de Palova coupée'); }
    res.json({ ok: true });
  });

  return { app, state, tryCode };
}

const PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Fausse serrure</title>
<style>
body{font:16px system-ui;margin:0;background:#f3f4f1;color:#1c241f}
main{max-width:980px;margin:auto;padding:24px;display:grid;grid-template-columns:300px 1fr;gap:28px}
h1{font-size:22px;grid-column:1/-1;margin:0}h2{font-size:15px;margin:22px 0 8px}
select,button{font:inherit;padding:9px 12px;border:1px solid #bcc4bd;border-radius:8px;background:#fff}
button{cursor:pointer}#code{font:600 34px ui-monospace,monospace;letter-spacing:12px;height:46px}
#keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#keys button{font-size:22px;padding:14px}
#out{margin-top:14px;padding:14px;border-radius:8px;font-weight:600;min-height:22px}
.ok{background:#cfead6}.ko{background:#f6d3cd}table{border-collapse:collapse;width:100%}
td,th{text-align:left;padding:7px 8px;border-bottom:1px solid #d9ded9}pre{white-space:pre-wrap;font-size:13px}
@media(max-width:760px){main{grid-template-columns:1fr}}
</style><main><h1>Fausse serrure (essai sur ce poste)</h1>
<section><label>Porte <select id="area"></select></label><div id="code"></div><div id="keys"></div><div id="out" role="status"></div></section>
<section><div>Heure de la serrure : <b id="clock"></b></div>
<h2>Avancer ou reculer l'heure</h2><div id="shift"></div>
<h2>Panne</h2><select id="failure"><option value="none">Aucune</option><option value="error">En panne</option><option value="slow">Ne répond pas</option><option value="code_not_ready">Code jamais prêt</option></select>
<button id="expire">Couper la session</button>
<h2>Accès enregistrés</h2><table><thead><tr><th>Porte</th><th>Nom</th><th>De</th><th>À</th><th>Code</th></tr></thead><tbody id="rows"></tbody></table>
<h2>Journal</h2><pre id="log"></pre></section></main>
<script>
const $=id=>document.getElementById(id);let typed='',offset=0;
const send=(u,b)=>fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
const f=t=>new Date(t).toLocaleString('fr-FR',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const show=()=>{$('code').textContent=typed.padEnd(4,'·')};
for(const k of ['1','2','3','4','5','6','7','8','9','C','0','OK']){const b=document.createElement('button');b.textContent=k;b.onclick=async()=>{
 if(k==='C')typed='';else if(k==='OK'){const r=await send('/essai/code',{area:+$('area').value,code:typed});$('out').textContent=r.message;$('out').className=r.open?'ok':'ko';typed='';load()}
 else if(typed.length<4)typed+=k;show()};$('keys').append(b)}
for(const [l,m] of [['− 1 jour',-1440],['− 1 h',-60],['− 5 min',-5],['+ 5 min',5],['+ 1 h',60],['+ 1 jour',1440],['Heure réelle',null]]){const b=document.createElement('button');b.textContent=l;b.style.margin='0 6px 6px 0';b.onclick=async()=>{await send('/essai/reglages',{clockOffsetMin:m===null?0:offset+m});load()};$('shift').append(b)}
$('failure').onchange=e=>send('/essai/reglages',{failure:e.target.value});
$('expire').onclick=()=>send('/essai/reglages',{expireSessions:true}).then(load);
async function load(){const s=await fetch('/essai/etat').then(r=>r.json());offset=s.clockOffsetMin;$('clock').textContent=f(s.now);$('failure').value=s.failure;
 if(!$('area').options.length)for(const a of s.areas)$('area').add(new Option(a.name,a.id));
 $('rows').replaceChildren(...s.accesses.map(a=>{const tr=document.createElement('tr');for(const v of [s.areas.find(x=>x.id===a.area).name,a.name,f(a.start),f(a.end),a.code]){const td=document.createElement('td');td.textContent=v;tr.append(td)}return tr}));
 $('log').textContent=s.journal.join('\\n')}
show();load();setInterval(load,2000);
</script></html>`;
