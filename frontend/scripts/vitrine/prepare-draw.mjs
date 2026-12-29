// Prépare, sur la base de DEV, un tournoi du club `demo` en cours de jeu pour filmer l'écran de
// salle : tirage composé et lancé, quelques matchs lancés sur un terrain, quelques scores saisis.
// Usage : API=http://localhost:3011 STAFF_EMAIL=… STAFF_PASSWORD=… TOURNAMENT_ID=… node prepare-draw.mjs
// ⚠️ DEV uniquement : le script écrit dans la base.
const E = process.env;
const API = E.API || 'http://localhost:3011';

async function call(method, path, token, body) {
  const r = await fetch(`${API}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await r.text();
  let data; try { data = JSON.parse(txt); } catch { data = txt; }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${txt.slice(0, 200)}`);
  return data;
}

const { token } = await call('POST', '/api/auth/login', null, { email: E.STAFF_EMAIL, password: E.STAFF_PASSWORD });
const club = await call('GET', '/api/clubs/demo');
const base = `/api/clubs/${club.id}/admin/tournaments/${E.TOURNAMENT_ID}/draw`;

const view = () => call('GET', base, token);
let draw = await view();
if (!draw || draw.drawStatus === 'NONE' || !draw.matches?.length) {
  await call('POST', `${base}/compose`, token, { mode: 'SEEDED' });
}
draw = await view();
if (draw.drawStatus !== 'RUNNING' && draw.drawStatus !== 'COMPLETED') await call('POST', `${base}/start`, token);
draw = await view();

const ready = (draw.matches || []).filter((m) => m.teamA && m.teamB && m.winner == null && !m.startedAt);
console.log('matchs jouables :', ready.length);
// Deux matchs joués, trois lancés sur un terrain : un tableau « en plein jeu ».
const SETS = [[[6, 4], [6, 3]], [[4, 6], [5, 7]], [[7, 5], [6, 4]], [[3, 6], [4, 6]], [[6, 2], [6, 4]]];
const SCORED = Number(E.SCORED || 2), LIVE = Number(E.LIVE || 3);
for (const [i, m] of ready.slice(0, SCORED).entries()) {
  await call('PUT', `${base}/matches/${m.id}/score`, token, { sets: SETS[i % SETS.length], winner: SETS[i % SETS.length][0][0] > SETS[i % SETS.length][0][1] ? 1 : 2 });
}
for (const [i, m] of ready.slice(SCORED, SCORED + LIVE).entries()) {
  await call('POST', `${base}/matches/${m.id}/start`, token, { courtLabel: `Terrain ${i + 1}` });
}
draw = await view();
const next = (draw.matches || []).filter((m) => m.teamA && m.teamB && m.winner == null && !m.startedAt);
console.log(JSON.stringify({ clubId: club.id, status: draw.drawStatus, nextScoreMatchId: next[0]?.id }, null, 1));
