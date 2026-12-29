'use client';
import { useState, FormEvent } from 'react';
import { api } from '@/lib/api';
import { useFormTimer } from '@/lib/contact/useFormTimer';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Btn, Field } from '@/components/ui/atoms';
import { composeSignupMessage } from '@/components/platform/ClubSignupRequest';
import { PILOT } from '@/lib/club/landingContent';

/** « Ouvrir mon club » : la demande part par `/api/contact`, comme toute demande de club. */
export function PilotForm() {
  const { th } = useTheme();
  const [f, setF] = useState({ name: '', email: '', club: '', city: '', phone: '', equipment: '', website: '' });
  const elapsed = useFormTimer();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.sendContactMessage({
        name: f.name, email: f.email, club: f.club || undefined, website: f.website, elapsedMs: elapsed(),
        message: composeSignupMessage('Demande d\'ouverture de club (page vitrine).', { city: f.city, phone: f.phone, equipment: f.equipment }),
      });
      setSent(true);
    } catch {
      setError('L’envoi a échoué. Réessayez, ou écrivez à contact@palova.fr.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <p role="status" style={{ fontFamily: th.fontUI, fontSize: 16, lineHeight: 1.55, color: th.text, margin: 0 }}>
        {PILOT.sent}
      </p>
    );
  }
  return (
    <form aria-label="Ouvrir mon club" onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
      <Field label="Votre nom" value={f.name} onChange={set('name')} required autoComplete="name" />
      <Field label="Email" type="email" value={f.email} onChange={set('email')} required autoComplete="email" />
      <Field label="Club" value={f.club} onChange={set('club')} />
      <Field label="Ville" value={f.city} onChange={set('city')} />
      <Field label="Téléphone (facultatif)" type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" />
      <Field label="Portes, badges, éclairage : votre matériel (facultatif)" value={f.equipment} onChange={set('equipment')} />
      {/* Pot de miel : hors du parcours clavier et de l'arbre d'accessibilité, jamais display:none. */}
      <input type="text" name="website" value={f.website} onChange={(e) => set('website')(e.target.value)}
        tabIndex={-1} autoComplete="off" aria-hidden="true"
        style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />
      {error && <div role="alert" style={dangerBanner(th)}>{error}</div>}
      <Btn type="submit" full disabled={busy}>{busy ? 'Envoi…' : 'Envoyer ma candidature'}</Btn>
    </form>
  );
}
