'use client';
import { useState, FormEvent } from 'react';
import { api } from '@/lib/api';
import { useFormTimer } from '@/lib/contact/useFormTimer';
import { CONTACT_EMAIL } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { ContentShell } from '@/components/content/ContentShell';
import { Btn, Field } from '@/components/ui/atoms';
import { AttachmentPicker } from '@/components/support/AttachmentPicker';

/**
 * Porte d'entrée des prospects : un gérant qui hésite n'a pas de compte, donc ni /aide (joueur)
 * ni /admin/support (client authentifié) ne lui sont ouverts. Il n'avait aucun canal.
 */
export default function ContactPage() {
  const { th } = useTheme();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [club, setClub] = useState('');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [website, setWebsite] = useState(''); // pot de miel
  const elapsed = useFormTimer();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (message.trim().length < 10) { setError('Votre message est un peu court.'); return; }
    setBusy(true);
    try {
      await api.sendContactMessage({ name, email, club: club || undefined, message, website, elapsedMs: elapsed(), files });
      setSent(true);
    } catch {
      // On nomme l'adresse de repli : un envoi qui échoue ne doit pas laisser le prospect sans
      // aucun moyen de nous joindre — c'est exactement le trou que cette page vient boucher.
      setError(`L’envoi a échoué. Réessayez, ou écrivez directement à ${CONTACT_EMAIL}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ContentShell>
      <h1 style={{ fontFamily: th.fontDisplay, fontSize: 30, fontWeight: 600, letterSpacing: -0.5, color: th.text, margin: '0 0 8px' }}>
        Parlons de votre club.
      </h1>
      <p style={{ fontFamily: th.fontUI, fontSize: 14.5, color: th.textMute, lineHeight: 1.55, margin: '0 0 24px', maxWidth: 520 }}>
        Une question avant de vous lancer, une démo, un club déjà équipé à migrer : écrivez-nous,
        on répond nous-mêmes.
      </p>

      {sent ? (
        <div role="status" style={{ background: th.surface2, borderRadius: 14, padding: '18px 20px', maxWidth: 520 }}>
          <div style={{ fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 600, color: th.text }}>Message envoyé 🎾</div>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.55, margin: '8px 0 0' }}>
            Nous vous répondons à <strong style={{ color: th.text }}>{email}</strong>, sous 48 heures ouvrées.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 520 }}>
          {error && <div style={dangerBanner(th)} role="alert">{error}</div>}
          <Field label="Votre nom" value={name} onChange={setName} required autoComplete="name" />
          <Field label="Votre e-mail" icon="mail" type="email" value={email} onChange={setEmail} required autoComplete="email" />
          <Field label="Votre club (facultatif)" value={club} onChange={setClub} />

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute }}>Message</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} required rows={6}
              style={{
                fontFamily: th.fontUI, fontSize: 14.5, color: th.text, background: th.surface,
                border: `1px solid ${th.line}`, borderRadius: 12, padding: '11px 13px', resize: 'vertical',
              }} />
          </label>

          <AttachmentPicker files={files} onChange={setFiles} disabled={busy} />

          {/* Pot de miel : présent dans le HTML (les robots le lisent) mais hors du parcours
              clavier et de l'arbre d'accessibilité — sinon il piégerait aussi les humains.
              ⚠️ Pas de `display:none` : beaucoup de robots détectent ce cas et sautent le champ. */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1} autoComplete="off" aria-hidden="true"
            style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />

          <Btn type="submit" full icon="mail" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer'}</Btn>
        </form>
      )}
    </ContentShell>
  );
}
