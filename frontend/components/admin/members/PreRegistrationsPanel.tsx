'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, AdminPreRegistration } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { preRegistrationErrorLabel, preRegistrationOffer, sellKeyFor } from '@/lib/caisse/preRegistration';

const euros = (v: string | null) => (v == null ? '' : `${Number(v).toFixed(2).replace('.', ',')} €`);
const dateFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/**
 * La file des pré-inscriptions du club, en TÊTE de la page Membres (ancre `#pre-inscriptions`,
 * visée par la ligne « À traiter » du tableau de bord).
 *
 * ⚠️ Invisible quand elle est vide — ni titre, ni « 0 » : la plupart des clubs n'utilisent pas
 * la pré-inscription, et un bloc vide en haut de leur liste de membres serait du bruit.
 * ⚠️ Accepter ne vend RIEN : « Encaisser » emmène à Ventes & journée, où la vente habituelle
 * (vendabilité, prorata, reçu) solde la demande.
 */
export function PreRegistrationsPanel({ clubId, token }: { clubId: string; token: string }) {
  const { th } = useTheme();
  const [rows, setRows] = useState<AdminPreRegistration[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refusing, setRefusing] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    Promise.resolve().then(() => api.adminListPreRegistrations(clubId, token))
      .then((r) => setRows(Array.isArray(r) ? r : []))
      .catch(() => setRows([]));
  }, [clubId, token]);
  useEffect(() => { load(); }, [load]);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setErrors((e) => ({ ...e, [id]: '' }));
    try { await fn(); setRefusing(null); setNote(''); load(); }
    catch (e) { setErrors((m) => ({ ...m, [id]: preRegistrationErrorLabel(e) })); }
    finally { setBusyId(null); }
  };

  if (rows.length === 0) return null;
  const pending = rows.filter((r) => r.status === 'PENDING');
  const accepted = rows.filter((r) => r.status === 'ACCEPTED');

  const btn = (primary: boolean): React.CSSProperties => ({
    border: primary ? 'none' : `1px solid ${th.line}`, background: primary ? th.accent : 'transparent',
    color: primary ? th.onAccent : th.text, borderRadius: 10, padding: '7px 14px', cursor: 'pointer',
    fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap',
  });
  const groupTitle: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute, margin: '14px 0 6px' };

  const line = (r: AdminPreRegistration) => {
    const offer = preRegistrationOffer(r);
    const name = `${r.user.firstName} ${r.user.lastName}`.trim();
    const sellKey = sellKeyFor(r);
    return (
      <li key={r.id} style={{ padding: '10px 0', borderTop: `1px solid ${th.line}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', minWidth: 0, fontFamily: th.fontUI }}>
            <Link href={`/admin/members/${r.user.id}`} style={{ fontSize: 14.5, fontWeight: 700, color: th.text, textDecoration: 'none' }}>{name}</Link>
            <div style={{ fontSize: 13, color: th.textMute }}>
              {offer.name}{offer.price ? ` · ${euros(offer.price)}` : ''} · {dateFr(r.createdAt)}
            </div>
            {r.comment && <div style={{ fontSize: 13, color: th.text, fontStyle: 'italic', marginTop: 3 }}>« {r.comment} »</div>}
          </div>
          {r.status === 'PENDING' ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={busyId === r.id} onClick={() => act(r.id, () => api.adminAcceptPreRegistration(clubId, r.id, token))} style={btn(true)}
                aria-label={`Accepter la demande de ${name}`}>Accepter</button>
              <button type="button" disabled={busyId === r.id} onClick={() => { setRefusing(refusing === r.id ? null : r.id); setNote(''); }} style={btn(false)}
                aria-label={`Refuser la demande de ${name}`}>Refuser</button>
            </div>
          ) : sellKey && (
            <Link href={`/admin/caisse?buyer=${encodeURIComponent(r.user.id)}&offer=${encodeURIComponent(sellKey)}`} style={btn(true)}
              aria-label={`Encaisser ${offer.name} pour ${name}`}>Encaisser</Link>
          )}
        </div>
        {refusing === r.id && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input id={`refuse-${r.id}`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)}
              aria-label="Un mot pour le joueur (facultatif)" placeholder="Un mot pour le joueur (facultatif)"
              style={{ flex: '1 1 240px', height: 38, padding: '0 12px', borderRadius: 10, border: `1px solid ${th.line}`, background: th.bg, color: th.text, fontFamily: th.fontUI, fontSize: 14 }} />
            <button type="button" disabled={busyId === r.id}
              onClick={() => act(r.id, () => api.adminRefusePreRegistration(clubId, r.id, note.trim() || null, token))} style={btn(true)}>
              Confirmer le refus
            </button>
          </div>
        )}
        {errors[r.id] && <div role="alert" style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.danger }}>{errors[r.id]}</div>}
      </li>
    );
  };

  return (
    <section id="pre-inscriptions" aria-label="Pré-inscriptions"
      style={{ background: th.surface, borderRadius: 18, padding: '16px 18px 8px', boxShadow: `inset 0 0 0 1px ${th.line}`, marginBottom: 16, scrollMarginTop: 16 }}>
      <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: 0 }}>
        Pré-inscriptions · {rows.length}
      </h2>
      {pending.length > 0 && (
        <>
          <p style={groupTitle}>En attente de votre décision</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{pending.map(line)}</ul>
        </>
      )}
      {accepted.length > 0 && (
        <>
          <p style={groupTitle}>Acceptées — à encaisser</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{accepted.map(line)}</ul>
        </>
      )}
    </section>
  );
}
