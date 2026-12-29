'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, CounterSearchResults } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { humanError } from '@/lib/errors';
import { DialogShell } from '@/components/ui/DialogShell';
import { Icon } from '@/components/ui/Icon';

export function CounterSearch({ clubId, token, compact = false }: { clubId: string; token: string; compact?: boolean }) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('[role="dialog"]')) {
        event.preventDefault(); setOpen(true);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Rechercher au comptoir (Ctrl / ⌘ K)" style={{
      display: 'flex', alignItems: 'center', gap: 10, width: '100%', maxWidth: compact ? 360 : 560, minWidth: compact ? 'min(220px, 100%)' : undefined, flex: compact ? '1 1 220px' : undefined, padding: compact ? '9px 12px' : '11px 14px', marginBottom: compact ? 0 : 20,
      borderRadius: 12, border: `1px solid ${th.line}`, background: th.surface, color: th.textMute, fontFamily: th.fontUI, fontSize: 14, cursor: 'pointer', textAlign: 'left',
    }}><Icon name="search" size={18} /><span style={{ flex: 1 }}>Rechercher au comptoir</span>{!compact && <kbd style={{ fontSize: 11 }}>Ctrl / ⌘ K</kbd>}</button>
    {open && <CounterSearchDialog key={clubId} clubId={clubId} token={token} onClose={() => setOpen(false)} />}
  </>;
}

export function CounterSearchDialog({ clubId, token, onClose }: { clubId: string; token: string; onClose: () => void }) {
  const { th } = useTheme();
  const [query, setQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: CounterSearchResults; error?: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const q = query.trim();
  const key = `${clubId}:${q}:${retry}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => {
      api.adminCounterSearch(clubId, q, token, controller.signal)
        .then((data) => { if (active) setResult({ key, data }); })
        .catch((error) => { if (active) setResult({ key, error: humanError(error) }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [clubId, q, token, key]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const row = { display: 'block', padding: '12px 0', borderBottom: `1px solid ${th.line}`, color: th.text, textDecoration: 'none' };
  return <DialogShell title="Recherche au comptoir" width={760} onClose={onClose}>
    <label htmlFor="counter-query" style={{ display: 'block', color: th.textMute, marginBottom: 8 }}>Nom, téléphone, n° d’adhérent ou réservation</label>
    <input ref={input} id="counter-query" type="search" autoComplete="off" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)}
      placeholder="Ex. Émil Martin ou 06 12…" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 10, border: `1px solid ${th.line}`, color: th.text, background: th.bgElev, font: 'inherit' }} />
    <div aria-live="polite" aria-busy={q.length >= 2 && !current} style={{ marginTop: 16 }}>
      {q.length < 2 ? <p>Saisissez au moins 2 caractères.</p> : !current ? <p>Recherche en cours…</p> : current.error ?
        <p role="alert">{current.error} <button type="button" onClick={() => setRetry((n) => n + 1)}>Réessayer</button></p> : null}
      {data && <>
        {!data.members.length && !data.reservations.length && <p>Aucun résultat dans ce club. Essayez un autre nom ou numéro.</p>}
        {!!data.members.length && <section aria-label="Membres trouvés">
          <h3 style={{ fontSize: 14, color: th.accentInk }}>Membres</h3>
          {data.members.map((member) => <Link key={member.userId} href={`/admin/members/${encodeURIComponent(member.userId)}`} onClick={onClose} style={row}>
            <strong>{member.firstName} {member.lastName}</strong>
            <span style={{ display: 'block', marginTop: 3, color: th.textMute, fontSize: 13 }}>{[member.phone, member.membershipNo ? `Adhérent ${member.membershipNo}` : null, member.status === 'BLOCKED' ? 'Compte bloqué' : null].filter(Boolean).join(' · ') || 'Ouvrir la fiche membre'} →</span>
          </Link>)}
          {data.moreMembers && <p style={{ color: th.textMute }}>D’autres membres correspondent : précisez la recherche.</p>}
        </section>}
        {!!data.reservations.length && <section aria-label="Réservations trouvées">
          <h3 style={{ fontSize: 14, color: th.accentInk }}>Réservations</h3>
          {data.reservations.map((reservation) => <a key={reservation.id} href={`/admin/encaissement?periode=jour&date=${reservation.date}&reservation=${encodeURIComponent(reservation.id)}`} style={row}>
            <strong>{reservation.title || [reservation.firstName, reservation.lastName].filter(Boolean).join(' ') || 'Réservation'}</strong>
            <span style={{ display: 'block', marginTop: 3, color: th.textMute, fontSize: 13 }}>
              {new Date(reservation.startTime).toLocaleString('fr-FR', { timeZone: data.timezone, dateStyle: 'short', timeStyle: 'short' })} · {reservation.resourceName}
              {reservation.status === 'CANCELLED' ? ' · Annulée' : reservation.status === 'PENDING' ? ' · En attente' : ''} · Ouvrir →
            </span>
          </a>)}
          {data.moreReservations && <p style={{ color: th.textMute }}>Les 12 premières réservations sont affichées. Précisez votre recherche.</p>}
        </section>}
      </>}
    </div>
  </DialogShell>;
}
