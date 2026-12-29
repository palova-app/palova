// Sonde de démarrage : fonts.googleapis.com est-il joignable ?
//
// Pourquoi : `next/font/google` télécharge les polices AU MOMENT où il compile son module.
// Injoignable (proxy/FortiGate du poste, coupure), il n'échoue PAS — il émet seulement les
// @font-face de REPLI (`src: local(Arial)`) et le site s'affiche en Arial pour toute la vie
// du serveur, sans que rien à l'écran ne le dise. Le 2026-09-01, ça a fait croire à un
// changement de police entre la prod et le local ; le log portait 326 898 avertissements
// (le loader retente à chaque compilation) que personne ne lit.
//
// Cette sonde ne répare rien et ne bloque JAMAIS le démarrage : elle rend le silence audible.
// Signature à reconnaître : tout le site en Arial en local ⇒ relancer `npm run dev` quand le
// réseau est revenu (vérif : le CSS servi doit porter des `src: url(...)`, pas seulement des
// `src: local(...)`).
//
// ⚠ Pas de `AbortSignal.timeout` ni de `process.exit()` : sur Windows, sortir pendant que le
// timer interne se ferme fait planter libuv (« Assertion failed: !(handle->flags & …) »).
// Un `setTimeout().unref()` laisse Node s'arrêter tout seul dès la réponse reçue.

const URL = 'https://fonts.googleapis.com/css2?family=Geist:wght@100..900&display=swap';

const ac = new AbortController();
setTimeout(() => ac.abort(), 2500).unref();

try {
  const r = await fetch(URL, { signal: ac.signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
} catch (e) {
  const c = e?.cause;
  const why = c?.code || c?.errors?.[0]?.code || c?.message || e?.name;
  console.warn(`
[check-google-fonts] ⚠ fonts.googleapis.com injoignable (${why}).
  next/font va se rabattre sur Arial : TOUT le site s'affichera dans la mauvaise police,
  en silence, jusqu'au prochain redémarrage. Relance \`npm run dev\` quand le réseau revient.
`);
}
