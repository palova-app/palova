'use client';
import { useEffect, useState } from 'react';
import { api, Member } from '@/lib/api';
import { BroadcastRecipient } from '@/lib/admin/broadcast';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { humanError } from '@/lib/errors';

export function RecipientPicker({ clubId, token, value, onChange }: {
  clubId: string; token: string; value: BroadcastRecipient[] | null;
  onChange: (recipients: BroadcastRecipient[] | null) => void;
}) {
  const { th } = useTheme();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  useEffect(() => {
    let live = true;
    api.adminGetMembers(clubId, token).then((rows) => {
      if (live) { setMembers(rows.filter((m) => m.status === 'ACTIVE')); setError(''); }
    }).catch((e) => { if (live) setError(humanError(e)); });
    return () => { live = false; };
  }, [clubId, token, attempt]);
  const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const results = (members ?? []).filter((m) =>
    (group === 'all' || (group === 'subscribed') === !!m.hasActiveSubscription)
    && normalize(`${m.firstName} ${m.lastName} ${m.email}`).includes(normalize(query.trim())));
  const asRecipient = (m: Member) => ({ userId: m.userId, name: `${m.firstName} ${m.lastName}`.trim() });
  const addResults = () => {
    const selected = new Map((value ?? []).map((r) => [r.userId, r]));
    results.forEach((m) => selected.set(m.userId, asRecipient(m)));
    onChange([...selected.values()]);
  };
  const control = { font: 'inherit', background: th.bg, color: th.text, border: `1px solid ${th.line}`, borderRadius: 8, padding: 10, minWidth: 0 };
  return <div style={{ fontSize: 13, display: 'grid', gap: 10 }}>
    <label style={{ display: 'grid', gap: 5 }}>Rechercher un membre
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom ou email" style={control} />
    </label>
    <label style={{ display: 'grid', gap: 5 }}>Groupe
      <select aria-label="Groupe" value={group} onChange={(e) => setGroup(e.target.value)} style={control}>
        <option value="all">Tous les membres actifs</option>
        <option value="subscribed">Avec abonnement actif</option>
        <option value="unsubscribed">Sans abonnement actif</option>
      </select>
    </label>
    {error ? <p role="alert">{error} <button type="button" onClick={() => setAttempt((n) => n + 1)}>Réessayer</button></p>
      : members === null ? <p role="status">Chargement des membres…</p> : <>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" style={control} disabled={!results.length} onClick={addResults}>Ajouter les {results.length} résultats</button>
          <button type="button" style={control} onClick={() => onChange([])}>Vider la sélection</button>
        </div>
        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
          {results.slice(0, 100).map((m) => <label key={m.userId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: `1px solid ${th.line}` }}>
            <input type="checkbox" checked={value === null || value.some((r) => r.userId === m.userId)}
              onChange={(e) => {
                const current = value ?? (members ?? []).map(asRecipient);
                onChange(e.target.checked ? [...current.filter((r) => r.userId !== m.userId), asRecipient(m)] : current.filter((r) => r.userId !== m.userId));
              }} />
            <span style={{ overflowWrap: 'anywhere' }}>{m.firstName} {m.lastName}</span>
          </label>)}
        </div>
        {!results.length && <p>Aucun membre ne correspond.</p>}
        {results.length > 100 && <p>100 premiers résultats affichés. Affinez la recherche ou ajoutez tous les résultats.</p>}
      </>}
  </div>;
}
