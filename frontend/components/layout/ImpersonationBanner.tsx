'use client';
import { useEffect, useState, useCallback } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { getCookie } from '@/lib/session/session';
import { api } from '@/lib/api';
import { hardNavigate } from '@/lib/nav';
import { platformUrl } from '@/lib/access/clubUrl';
import type { ImpersonationClaim } from '@/lib/session/impersonation';
import { AUTH_HINT_COOKIE } from '@/lib/access/roots';
import { SESSION_MARKER } from '@/lib/session/sessionMarker';

function formatCountdown(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Bandeau global, monté à la racine (comme LegalUpdateBanner) : visible sur TOUTE page
 *  tant que le jeton actif porte un claim `impersonation` — pour qu'une action réelle ne
 *  soit jamais faite par erreur en pensant être encore en session superadmin normale. */
export function ImpersonationBanner() {
  const { th } = useTheme();
  const [claim, setClaim] = useState<ImpersonationClaim | null>(null);
  // null = pas encore calculé (distinct d'un 0 réel) — sans cette distinction, l'effet de
  // sortie automatique voit le 0 initial de useState AVANT que l'effet de calcul du compte
  // à rebours n'ait eu le temps de poser la vraie valeur, et sort immédiatement au montage.
  const [remaining, setRemaining] = useState<number | null>(null);

  // La page ne lit plus le jeton (cookie HttpOnly) : c'est le serveur qui dit si la session en
  // cours est un emprunt. Seulement quand une session existe — un visiteur n'a rien à demander.
  useEffect(() => {
    if (getCookie(AUTH_HINT_COOKIE) !== '1') return;
    let cancelled = false;
    api.getSession(SESSION_MARKER)
      .then((s) => {
        if (cancelled || !s.impersonation) return;
        setClaim({
          sessionId: s.impersonation.sessionId,
          exp: s.impersonation.exp,
          targetName: s.impersonation.targetName ?? undefined,
          clubSlug: s.impersonation.clubSlug ?? undefined,
        });
      })
      .catch(() => { /* pas de session lisible : pas de bandeau */ });
    return () => { cancelled = true; };
  }, []);

  // Clore l'emprunt, puis laisser l'hôte PLATEFORME remettre la session super-admin gardée
  // dans `pv_restore` (HttpOnly) — cf. app/session-bridge/restore.
  const exit = useCallback(() => {
    if (!claim) return;
    api.endImpersonation(claim.sessionId, SESSION_MARKER)
      .catch(() => { /* best-effort : l'emprunt expire de lui-même */ })
      .finally(() => hardNavigate(platformUrl('/session-bridge/restore')));
  }, [claim]);

  useEffect(() => {
    if (!claim) return;
    const tick = () => setRemaining(Math.max(0, claim.exp - Math.floor(Date.now() / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [claim]);

  useEffect(() => {
    if (claim && remaining === 0) exit();
  }, [claim, remaining, exit]);

  if (!claim || remaining === null) return null;

  return (
    <div role="alert" style={{
      display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      background: th.danger, color: '#fff', padding: '10px 16px',
      fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600,
    }}>
      <span style={{ flex: 1, minWidth: 220 }}>
        Vous agissez en tant que {claim.targetName ?? 'ce membre'}
        {claim.clubSlug ? ` sur ${claim.clubSlug}` : ''} — expire dans {formatCountdown(remaining)}
      </span>
      <button onClick={exit} style={{
        border: 'none', cursor: 'pointer', borderRadius: 9, padding: '7px 14px',
        background: '#fff', color: th.danger, fontFamily: th.fontUI, fontWeight: 700, fontSize: 13,
      }}>Quitter</button>
    </div>
  );
}
