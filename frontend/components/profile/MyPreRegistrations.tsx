'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, PreRegistration } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { CardKicker } from '@/components/profile/CardKicker';
import { useProfileStyles } from '@/components/profile/shared';
import { preRegistrationErrorLabel, preRegistrationOffer, preRegistrationStatusLabel } from '@/lib/caisse/preRegistration';

/**
 * « Mes demandes » (Profil › Portefeuille) : les pré-inscriptions du joueur dans ce club.
 * Invisible s'il n'en a aucune. Seule une demande EN ATTENTE s'annule — une demande acceptée
 * attend son paiement au comptoir, c'est au club d'en faire quelque chose.
 */
export function MyPreRegistrations({ slug, token }: { slug: string; token: string }) {
  const { th } = useTheme();
  const { card } = useProfileStyles();
  const [rows, setRows] = useState<PreRegistration[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.resolve().then(() => api.getMyPreRegistrations(slug, token))
      .then((r) => setRows(Array.isArray(r) ? r.filter((x) => x.status !== 'CANCELLED') : []))
      .catch(() => setRows([]));
  }, [slug, token]);
  useEffect(() => { load(); }, [load]);

  if (rows.length === 0) return null;

  const cancel = async (id: string) => {
    setBusy(id); setError(null);
    try { await api.cancelMyPreRegistration(slug, id, token); load(); }
    catch (e) { setError(preRegistrationErrorLabel(e)); }
    finally { setBusy(null); }
  };

  return (
    <section style={card} aria-label="Mes demandes">
      <CardKicker>Mes demandes</CardKicker>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map((r, i) => {
          const offer = preRegistrationOffer(r);
          return (
            <li key={r.id} style={{ padding: '10px 0', borderTop: i === 0 ? 'none' : `1px solid ${th.line}`, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontFamily: th.fontUI }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: th.text }}>{offer.name}</div>
                <div style={{ fontSize: 13, color: th.textMute }}>{preRegistrationStatusLabel(r.status)}</div>
                {r.status === 'REFUSED' && r.decisionNote && (
                  <div style={{ fontSize: 13, color: th.text, fontStyle: 'italic', marginTop: 2 }}>« {r.decisionNote} »</div>
                )}
              </div>
              {r.status === 'PENDING' && (
                <button type="button" disabled={busy === r.id} onClick={() => cancel(r.id)}
                  style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.text, borderRadius: 10, padding: '7px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 }}>
                  Annuler la demande
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <div role="alert" style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.danger, marginTop: 6 }}>{error}</div>}
    </section>
  );
}
