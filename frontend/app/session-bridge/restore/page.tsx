'use client';
import { useEffect } from 'react';
import { hardReplace } from '@/lib/nav';
import { setClubContext } from '@/lib/session/session';

// Fin d'emprunt d'identité, sur l'hôte PLATEFORME (spec 2026-09-30) : le serveur remet la
// session super-admin gardée dans `pv_restore` (HttpOnly). Sans elle (expirée, absente), il
// déconnecte : on arrive alors sur /login plutôt que dans une session à moitié empruntée.
export default function SessionRestore() {
  useEffect(() => {
    fetch('/api/auth/restore', { method: 'POST' })
      .then((r) => r.json())
      .then((b: { restored?: boolean }) => {
        setClubContext(null);
        hardReplace(b.restored ? '/superadmin/clubs' : '/login');
      })
      .catch(() => hardReplace('/login'));
  }, []);
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', color: '#888', fontSize: 14 }}>
      Retour…
    </div>
  );
}
