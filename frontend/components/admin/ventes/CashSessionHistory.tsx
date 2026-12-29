'use client';
import { useEffect, useState } from 'react';
import { api, CashSessionEvent } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { humanError } from '@/lib/errors';
import { fmtEuros } from '@/lib/caisse/caisse';

export function CashSessionHistory({ date }: { date: string }) {
  const { club } = useClub();
  const clubId = club?.id;
  const { token } = useAuth();
  const { th } = useTheme();
  const [cursor, setCursor] = useState<string>();
  const [trail, setTrail] = useState<(string | undefined)[]>([]);
  const [data, setData] = useState<{ items: CashSessionEvent[]; nextCursor: string | null } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!clubId || !token) return;
    let active = true;
    api.adminCashHistory(clubId, date, token, cursor).then(d => { if (active) setData(d); })
      .catch(e => { if (active) setError(humanError(e)); });
    return () => { active = false; };
  }, [clubId, token, date, cursor, retry]);
  const amount = (n: number | null) => n == null ? 'Indisponible' : fmtEuros(n);
  return <section aria-label="Historique des signatures" style={{ color: th.text, fontFamily: th.fontUI }}>
    {error && <div role="alert">{error} <button style={{ minHeight: 44 }} onClick={() => { setError(''); setData(null); setRetry(x => x + 1); }}>Réessayer</button></div>}
    {!data && !error && <p role="status">Chargement de l’historique…</p>}
    {data?.items.map(e => <article key={e.id} style={{ padding: '12px 0', borderTop: `1px solid ${th.line}` }}>
      <strong>{e.kind === 'CLOSE' ? 'Clôture' : 'Réouverture'}</strong>
      <div>{new Date(e.occurredAt).toLocaleString('fr-FR', { timeZone: club?.timezone ?? 'Europe/Paris' })} · {e.operatorName ?? e.operatorId ?? 'Opérateur non renseigné'}</div>
      <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 5, fontSize: 13 }}>
        {([['Fond', e.openingFloatCents], ['Espèces reçues', e.cashInCents], ['Remboursements', e.cashOutCents], ['Attendu', e.expectedCents], ['Compté', e.countedCents], ['Écart', e.varianceCents]] as const).map(([label, n]) =>
          <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd style={{ margin: 0 }}>{amount(n)}</dd></div>)}
      </dl>
      {!e.snapshotComplete && <p>Ancienne clôture : détails indisponibles.</p>}
      {e.note && <p>{e.note}</p>}
    </article>)}
    {data?.items.length === 0 && <p>Aucune clôture enregistrée.</p>}
    <div style={{ display: 'flex', gap: 10 }}>
      {trail.length > 0 && <button disabled={!data} style={{ minHeight: 44 }} onClick={() => { setData(null); setError(''); setCursor(trail[trail.length - 1]); setTrail(t => t.slice(0, -1)); }}>Précédent</button>}
      {data?.nextCursor && <button style={{ minHeight: 44 }} onClick={() => { setData(null); setError(''); setTrail(t => [...t, cursor]); setCursor(data.nextCursor!); }}>Suivant</button>}
    </div>
  </section>;
}
