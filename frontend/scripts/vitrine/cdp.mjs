// Client CDP minimal, sans dépendance (WebSocket natif de Node ≥ 22). Partagé par les scripts
// de la vitrine. ⚠️ Timeout par commande : un Chrome figé bloquerait sinon tout le script.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

export const CHROME = 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe';

export async function launchChrome({ port = 9345, profile }) {
  mkdirSync(profile, { recursive: true });
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${port}`, '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return { proc, wsUrl: page.webSocketDebuggerUrl, port };
    } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  proc.kill();
  throw new Error('Chrome ne répond pas');
}

export function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer); pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method) {
      (listeners.get(msg.method) || []).forEach((fn) => fn(msg.params));
    }
  });
  const ready = new Promise((r) => ws.addEventListener('open', r));
  return {
    ready,
    send(method, params = {}, timeoutMs = 30000) {
      const n = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(n); reject(new Error(`timeout ${method}`)); }, timeoutMs);
        pending.set(n, { resolve, reject, timer });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    },
    /** Abonne `fn` ; rend la fonction de désabonnement. */
    on(method, fn) {
      listeners.set(method, [...(listeners.get(method) || []), fn]);
      return () => listeners.set(method, (listeners.get(method) || []).filter((f) => f !== fn));
    },
    close() { ws.close(); },
  };
}

export async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 180000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate');
  return r.result.value;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
