/**
 * Essai des mails SUR UN POSTE (chargé par `node -r`, cf. scripts/essai-mails.ps1).
 *  - fausse boîte : tout mail est gardé ici, AUCUN ne sort (le transport est remplacé, pas réglé) ;
 *  - « rappels à une autre heure » : lance le vrai job de rappels comme si on était à cette date.
 * Page : http://localhost:4020
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.ESSAI_BOITE_PORT || 4020);
const FICHIER = process.env.ESSAI_BOITE_FICHIER || path.join(__dirname, 'boite.json');

// --- Horloge : décalée seulement le temps d'un passage des rappels.
const Vraie = Date;
let decalage = 0;
const maintenant = () => Vraie.now() + decalage;
globalThis.Date = new Proxy(Vraie, {
  construct: (T, args) => (args.length ? new T(...args) : new T(maintenant())),
  apply: () => new Vraie(maintenant()).toString(),
  get: (T, cle) => (cle === 'now' ? maintenant : Reflect.get(T, cle)),
});

// --- Boîte
const mails = fs.existsSync(FICHIER) ? JSON.parse(fs.readFileSync(FICHIER, 'utf8')) : [];
require('nodemailer').createTransport = () => ({
  sendMail: async ({ to, subject, html, text }) => {
    mails.push({ a: [].concat(to).join(', '), sujet: subject, html, text, le: new Vraie(maintenant()).toISOString() });
    fs.writeFileSync(FICHIER, JSON.stringify(mails));
    return { messageId: `essai-${mails.length}` };
  },
});

const net = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (corps) => `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Fausse boîte mail</title><body style="font:15px/1.5 system-ui;max-width:900px;margin:24px auto;padding:0 16px">${corps}`;
const heure = (iso) => new Vraie(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });

const accueil = (note) => page(`<h1>Fausse boîte mail (${mails.length})</h1>${note ? `<p><b>${net(note)}</b></p>` : ''}
<form method="post" action="/rappels">Lancer les rappels comme si on était le <input type="datetime-local" name="le" required> <button>Lancer</button></form>
<table cellpadding="6">${mails.map((m, i) => `<tr><td>${i + 1}</td><td>${heure(m.le)}</td><td>${net(m.a)}</td><td><a href="/mail/${i + 1}">${net(m.sujet)}</a></td></tr>`).reverse().join('')}</table>`);

async function rappels(date) {
  const { runReminders } = require('../../src/jobs/reminders.job');
  const avant = mails.length;
  decalage = date.getTime() - Vraie.now();
  try { await runReminders(date); } finally { decalage = 0; }
  return mails.length - avant;
}

http.createServer((req, res) => {
  const rendre = (html, code = 200) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); };
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'POST' && url.pathname === '/rappels') {
    let corps = '';
    req.on('data', (d) => { corps += d; });
    req.on('end', () => {
      const date = new Vraie(new URLSearchParams(corps).get('le') || '');
      if (Number.isNaN(date.getTime())) return rendre(accueil('Date illisible.'), 400);
      rappels(date).then((n) => rendre(accueil(`Rappels du ${heure(date.toISOString())} : ${n} mail(s).`)))
        .catch((e) => rendre(accueil(`Échec : ${e.message}`), 500));
    });
    return;
  }
  const m = /^\/mail\/(\d+)$/.exec(url.pathname);
  if (m) { const mail = mails[m[1] - 1]; return mail ? rendre(mail.html || page(`<pre>${net(mail.text)}</pre>`)) : rendre(page('Introuvable'), 404); }
  if (url.pathname === '/mails.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(mails.map(({ html, ...r }) => r))); }
  return rendre(accueil());
}).listen(PORT, '127.0.0.1', () => console.log(`Fausse boîte mail : http://localhost:${PORT}`));
