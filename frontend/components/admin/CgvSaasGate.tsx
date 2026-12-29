'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Z } from '@/lib/theme/theme';
import type { ClubStaffRole } from '@/lib/admin/adminRole';

/**
 * Blocage plein écran : un OWNER qui n'a JAMAIS accepté les CGV Palova (accepted === null)
 * ne peut pas utiliser le back-office tant qu'il n'a pas coché la case. Une acceptation
 * PÉRIMÉE (accepted non-null mais < current) reste sur le bandeau non bloquant existant
 * (LegalUpdateBanner) — seule l'absence totale d'acceptation bloque ici. Best-effort : un
 * échec réseau au chargement ne bloque jamais (dégrade en accès normal).
 */
export function CgvSaasGate({ role, clubId, token, children }: {
  role: ClubStaffRole | null; clubId: string; token: string; children: React.ReactNode;
}) {
  const { th } = useTheme();
  const [neverAccepted, setNeverAccepted] = useState(false);
  const [checked, setChecked] = useState(false);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    if (role !== 'OWNER') { setNeverAccepted(false); return; }
    let cancelled = false;
    api.getMyProfile(token)
      .then((p) => { if (!cancelled) setNeverAccepted((p.legal?.cgvSaas?.accepted ?? null) === null); })
      .catch(() => { if (!cancelled) setNeverAccepted(false); });
    return () => { cancelled = true; };
  }, [role, token]);

  if (!neverAccepted) return <>{children}</>;

  const accept = async () => {
    setAccepting(true);
    try { await api.acceptLegal('CGV_SAAS', token, clubId); setNeverAccepted(false); }
    finally { setAccepting(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: Z.gate, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: th.surface, borderRadius: 18, padding: 28, maxWidth: 460, boxShadow: th.shadow, fontFamily: th.fontUI }}>
        <h2 style={{ margin: '0 0 10px', fontSize: 19, color: th.text }}>Conditions générales de vente Palova</h2>
        <p style={{ color: th.textMute, fontSize: 14, lineHeight: 1.5, margin: '0 0 16px' }}>
          Avant de continuer à administrer ce club, acceptez les{' '}
          <a href="/cgv" target="_blank" rel="noopener noreferrer" style={{ color: th.accentInk }}>
            CGV Palova (incluant l&apos;annexe de sous-traitance des données)
          </a>.
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, color: th.text, cursor: 'pointer', marginBottom: 18 }}>
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          J&apos;accepte les CGV Palova
        </label>
        <button onClick={accept} disabled={!checked || accepting} style={{
          width: '100%', border: 'none', cursor: checked ? 'pointer' : 'not-allowed', borderRadius: 10, padding: '11px 0',
          background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5,
          opacity: checked ? 1 : 0.55,
        }}>{accepting ? 'Enregistrement…' : "J'accepte"}</button>
      </div>
    </div>
  );
}
