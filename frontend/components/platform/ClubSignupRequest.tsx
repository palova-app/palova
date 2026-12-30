'use client';
import { useState, FormEvent } from 'react';
import { api } from '@/lib/api';
import { useFormTimer } from '@/lib/contact/useFormTimer';
import { CONTACT_EMAIL } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { AuthShell } from '@/components/auth/AuthShell';
import { Btn, Field } from '@/components/ui/atoms';

/**
 * `/clubs/new` quand la création en libre-service est fermée (phase pilote, cf.
 * `lib/club/clubSignup.ts`) : la demande d'ouverture, pas un mur.
 *
 * Pourquoi une demande et non une redirection vers `/contact` : les boutons « Créer mon club »
 * (hero de l'accueil, `/tarifs`, `/login`) continuent de mener ici et de tenir leur promesse —
 * le club se crée, simplement avec nous. C'est aussi ce qui garde l'interrupteur ENTIER :
 * rouvrir, c'est `CLUB_SELF_SIGNUP=on`, aucun lien à remettre en place.
 *
 * ⚠️ Ni SIRET ni CGV ici : ce n'est pas une création. Le SIRET est vérifié à l'INSEE et les CGV
 * SaaS sont tracées (`LegalAcceptance`) au moment où le club est VRAIMENT créé — par le
 * super-admin (`POST /api/platform/clubs`), qui écrit les trois acceptations.
 */
/**
 * Le corps du message de contact. `/api/contact` ne transporte que name/email/club/message :
 * ville et téléphone se perdraient s'ils n'étaient pas repris ici. La première ligne garantit au
 * passage les 10 caractères minimum qu'exige `assertValidInquiry` même quand le texte libre est
 * vide. Partagé avec la page vitrine (`landing/PilotForm`) : deux copies dériveraient.
 */
export function composeSignupMessage(lead: string, fields: { city?: string; phone?: string; equipment?: string; note?: string }): string {
  return [
    lead,
    fields.city?.trim() ? `Ville : ${fields.city.trim()}` : null,
    fields.phone?.trim() ? `Téléphone : ${fields.phone.trim()}` : null,
    fields.equipment?.trim() ? `Matériel d’accès et d’éclairage : ${fields.equipment.trim()}` : null,
    fields.note?.trim() ? `\n${fields.note.trim()}` : null,
  ].filter(Boolean).join('\n');
}

export function ClubSignupRequest() {
  const { th } = useTheme();
  const [name, setName]       = useState('');
  const [email, setEmail]     = useState('');
  const [club, setClub]       = useState('');
  const [city, setCity]       = useState('');
  const [phone, setPhone]     = useState('');
  const [note, setNote]       = useState('');
  const [website, setWebsite] = useState(''); // pot de miel, cf. /contact
  const elapsed = useFormTimer();
  const [sent, setSent]       = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [busy, setBusy]       = useState(false);

  const composeMessage = () =>
    composeSignupMessage(`Demande d'ouverture d'un espace club Palova.`, { city, phone, note });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.sendContactMessage({ name, email, club: club || undefined, message: composeMessage(), website, elapsedMs: elapsed() });
      setSent(true);
    } catch {
      // Même repli que /contact : un envoi qui échoue ne doit pas laisser le prospect sans
      // aucun moyen de nous joindre.
      setError(`L’envoi a échoué. Réessayez, ou écrivez directement à ${CONTACT_EMAIL}.`);
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    'Vous nous dites qui vous êtes',
    'On ouvre votre espace et on vous appelle',
    'On configure votre club ensemble (30 min)',
  ];

  return (
    <AuthShell
      audience="club"
      title={sent ? undefined : 'Palova ouvre club par club.'}
      subtitle={sent ? undefined : 'On accompagne chaque nouveau club à l’ouverture — dites-nous qui vous êtes, on s’occupe du reste.'}
    >
      {sent ? (
        <div role="status" style={{ background: th.surface2, borderRadius: 14, padding: '18px 20px' }}>
          <div style={{ fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 600, color: th.text }}>Demande envoyée 🎾</div>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.55, margin: '8px 0 0' }}>
            Nous vous répondons à <strong style={{ color: th.text }}>{email}</strong>, sous 48 heures ouvrées,
            pour convenir d’un moment et ouvrir l’espace de <strong style={{ color: th.text }}>{club || 'votre club'}</strong>.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && <div style={dangerBanner(th)} role="alert">{error}</div>}

          <Field label="Votre nom" value={name} onChange={setName} required autoComplete="name" />
          <Field label="Votre e-mail" icon="mail" type="email" value={email} onChange={setEmail} required autoComplete="email" />
          <Field label="Nom du club" icon="pin" value={club} onChange={setClub} required />
          <Field label="Ville" value={city} onChange={setCity} />
          <Field label="Téléphone" type="tel" value={phone} onChange={setPhone} autoComplete="tel" />

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
              Un mot sur votre club (facultatif)
            </span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4}
              placeholder="Nombre de terrains, logiciel actuel, échéance…"
              style={{
                fontFamily: th.fontUI, fontSize: 14.5, color: th.text, background: th.surface,
                border: 'none', boxShadow: `inset 0 0 0 1.5px ${th.line}`, borderRadius: 14,
                padding: '11px 16px', resize: 'vertical',
              }} />
          </label>

          {/* Pot de miel : présent dans le HTML (les robots le lisent) mais hors du parcours
              clavier et de l'arbre d'accessibilité. ⚠️ Pas de `display:none` : beaucoup de
              robots détectent ce cas et sautent le champ. */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1} autoComplete="off" aria-hidden="true"
            style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />

          <ol style={{ listStyle: 'none', margin: '2px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {steps.map((label, i) => (
              <li key={label} style={{ display: 'flex', alignItems: 'center', gap: 9, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                <span aria-hidden style={{
                  width: 18, height: 18, borderRadius: 9, flexShrink: 0,
                  background: th.surface2, color: th.textMute,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 700,
                }}>{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <Btn type="submit" full icon="arrowR" disabled={busy}>
            {busy ? 'Envoi…' : 'Envoyer ma demande'}
          </Btn>

          <p style={{ margin: '2px 0 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, textAlign: 'center' }}>
            Vous gérez déjà un club sur Palova ?{' '}
            <a href="/login" style={{ color: th.textMute, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Se connecter</a>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
