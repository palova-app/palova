'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { setClubContext } from '@/lib/session/session';
import { safeNext } from '@/lib/session/postAuth';
import { hardReplace } from '@/lib/nav';

// Pont de session du DEV, côté ARRIVÉE (spec 2026-09-30).
//
// Chrome refuse de partager un cookie entre sous-domaines `*.localhost` : la navigation
// plateforme → club perdrait la session. L'hôte de départ (`/session-bridge/depart`) a obtenu du
// serveur un code à usage unique (60 s) ; on l'échange ici contre le cookie HttpOnly de CET
// hôte, puis on file vers la destination en navigation plein écran (le proxy voit le cookie).
//
// Aucune fixation de session possible : le code est émis par le serveur pour la session de
// celui qui a cliqué, et ne sert qu'une fois. Le jeton ne voyage jamais dans une URL. En prod,
// `/api/auth/bridge` n'existe pas : la page renvoie alors vers /login.
export default function SessionBridge() {
  const router = useRouter();
  useEffect(() => {
    const p = new URLSearchParams(window.location.hash.slice(1));
    const code = p.get('code');
    const to = safeNext(p.get('to') || undefined) || '/admin';
    if (!code) { router.replace('/login'); return; }
    fetch('/api/auth/bridge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
    })
      .then((r) => {
        if (!r.ok) { router.replace('/login'); return; }
        setClubContext(p.get('clubId') || null);
        hardReplace(to);
      })
      .catch(() => router.replace('/login'));
  }, [router]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', color: '#888', fontSize: 14 }}>
      Connexion…
    </div>
  );
}
