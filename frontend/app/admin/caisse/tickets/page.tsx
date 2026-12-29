'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useEffect, useRef, useState } from 'react';
import { api, CaissePayment } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { humanError } from '@/lib/errors';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { CashNavigation } from '@/components/admin/caisse/CashNavigation';
import { CaisseWorkspace } from '@/components/admin/ventes/CaisseWorkspace';

export default function AdminVouchersPage() {
  const { club } = useClub();
  if (!club?.cashUi?.day && !club?.cashUi?.sales) return <CaisseWorkspace requestedView="day" />;
  return <VoucherList key={club.id} />;
}
function VoucherList() {
  const { club } = useClub();
  const { token } = useAuth();
  const { th } = useTheme();
  const clubId = club?.id;
  const [cursor, setCursor] = useState<string>();
  const [trail, setTrail] = useState<(string | undefined)[]>([]);
  const [page, setPage] = useState<{ items: CaissePayment[]; nextCursor: string | null } | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  useEffect(() => {
    if (!clubId || !token) return;
    let active = true;
    api.adminVoucherPage(clubId, token, cursor).then(p => { if (active) setPage(p); })
      .catch(e => { if (active) setError(humanError(e)); });
    return () => { active = false; };
  }, [clubId, token, cursor, revision]);
  const reimburse = async (payment: CaissePayment) => {
    if (!clubId || !token || writing.current) return;
    writing.current = true; setBusy(true); setError('');
    try {
      await api.adminSetVoucherStatus(clubId, payment.id, 'REIMBURSED', token);
      setPage(null); setCursor(undefined); setTrail([]); setRevision(n => n + 1);
    } catch (e) { setError(humanError(e)); }
    finally { writing.current = false; setBusy(false); }
  };
  const button = { minHeight: 44, borderRadius: 10, padding: '8px 16px', border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer' };
  return <div style={{ color: th.text, fontFamily: th.fontUI }}>
    <CashNavigation active="vouchers" />
    <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay }}>Tickets CE à rembourser</h1></AdminPageHeader>
    <p style={{ color: th.textMute }}>Suivi des remboursements de l’émetteur · 20 tickets par page.</p>
    {error && <div role="alert">{error} <button style={button} disabled={busy} onClick={() => { setPage(null); setError(''); setRevision(n => n + 1); }}>Réessayer</button></div>}
    {!page && !error && <p role="status">Chargement des tickets…</p>}
    {page?.items.map(p => <article key={p.id} style={{ padding: 16, marginBottom: 10, background: th.surface, borderRadius: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
      <div style={{ flex: '1 1 200px' }}>
        <strong>{p.payerName ?? (p.memberPackage ? p.memberPackage.user.firstName + ' ' + p.memberPackage.user.lastName : 'Ticket CE')}</strong>
        <div>{p.voucherRef ?? 'Sans référence'} · {p.voucherIssuer ?? 'Émetteur non renseigné'}</div>
        <div>{new Date(p.createdAt).toLocaleString('fr-FR', { timeZone: club?.timezone ?? 'Europe/Paris' })}</div>
      </div>
      <strong>{fmtEuros(toCents(p.amount))}</strong>
      <button style={button} disabled={busy} onClick={() => reimburse(p)}>Marquer remboursé</button>
    </article>)}
    {page?.items.length === 0 && <p>Aucun ticket en attente.</p>}
    <div style={{ display: 'flex', gap: 12 }}>
      {trail.length > 0 && <button style={button} disabled={!page || busy} onClick={() => { setPage(null); setError(''); setCursor(trail[trail.length - 1]); setTrail(t => t.slice(0, -1)); }}>Précédent</button>}
      {page?.nextCursor && <button style={button} disabled={busy} onClick={() => { setPage(null); setError(''); setTrail(t => [...t, cursor]); setCursor(page.nextCursor!); }}>Suivant</button>}
    </div>
  </div>;
}
