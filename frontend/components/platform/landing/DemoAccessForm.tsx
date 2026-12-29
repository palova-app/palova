'use client';
import { useState, FormEvent } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Btn, Field } from '@/components/ui/atoms';
import { goToUrl } from '@/lib/access/inviteNavigate';
import { demoUrlFor, readVia } from '@/lib/club/vitrineDemo';
import { DEMO } from '@/lib/club/landingContent';

const UNAVAILABLE = 'La démo ne répond pas pour l’instant. Réessayez dans un moment.';

/**
 * « Voir la démo » : l'email contre l'entrée immédiate dans le club de démonstration. La route
 * Next `api/vitrine/demo` enregistre le visiteur (prospect INBOUND) et pose le cookie d'invitation.
 */
export function DemoAccessForm() {
  const { th } = useTheme();
  const [email, setEmail] = useState('');
  const [club, setClub] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/vitrine/demo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, club, website, via: readVia(window.location.search) }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error === 'INVALID_EMAIL' ? 'Cette adresse ne semble pas valide.' : UNAVAILABLE);
        return;
      }
      goToUrl(data.url);
    } catch {
      setError(UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="Voir la démo" onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
      <Field label="Email" type="email" value={email} onChange={setEmail} required autoComplete="email" />
      <Field label="Club (facultatif)" value={club} onChange={setClub} />
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1} autoComplete="off" aria-hidden="true"
        style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />
      {error && <div role="alert" style={dangerBanner(th)}>{error}</div>}
      <Btn type="submit" variant="ghost" full disabled={busy}>{busy ? 'Ouverture…' : 'Entrer dans la démo'}</Btn>
      <button type="button" onClick={() => goToUrl(demoUrlFor(window.location.host, window.location.protocol))}
        style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', color: th.text, textDecoration: 'underline', fontFamily: th.fontUI, fontSize: 14 }}>
        {DEMO.direct}
      </button>
      <p style={{ fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.5, color: th.textMute, margin: 0 }}>{DEMO.privacy}</p>
    </form>
  );
}
