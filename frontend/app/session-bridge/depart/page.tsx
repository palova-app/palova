'use client';
import { useEffect } from 'react';
import { hardReplace } from '@/lib/nav';
import { safeNext } from '@/lib/session/postAuth';
import { rootForHost } from '@/lib/access/roots';

// Pont de session du DEV, côté DÉPART (spec 2026-09-30) : l'hôte courant — où la session
// existe — obtient du serveur un code à usage unique, puis file vers l'hôte cible qui
// l'échangera contre son propre cookie (`/session-bridge`). Le jeton ne voyage jamais dans une
// URL. En prod ce chemin n'est pas emprunté (cookie partagé sur la racine).
// ⚠️ La cible doit être chez nous : un pont ne doit pas pouvoir envoyer un code ailleurs.
export default function SessionBridgeOut() {
  useEffect(() => {
    const p = new URLSearchParams(window.location.hash.slice(1));
    const to = safeNext(p.get('to') || undefined) || '/';
    let origin: string;
    try {
      const target = new URL(p.get('target') || '');
      if (!rootForHost(target.host)) throw new Error('hors racine');
      origin = target.origin;
    } catch { hardReplace('/'); return; }
    fetch('/api/auth/bridge-code', { method: 'POST' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('pas de session'))))
      .then(({ code }: { code: string }) => {
        const frag = new URLSearchParams({ code, to });
        const clubId = p.get('clubId');
        if (clubId) frag.set('clubId', clubId);
        hardReplace(`${origin}/session-bridge#${frag.toString()}`);
      })
      .catch(() => hardReplace(`${origin}${to}`));
  }, []);
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', color: '#888', fontSize: 14 }}>
      Connexion…
    </div>
  );
}
