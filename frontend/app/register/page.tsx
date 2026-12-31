'use client';
import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, AuthResponse, PlayingSide, Sport } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { setClubContext } from '@/lib/session/session';
import { useClub } from '@/lib/club/ClubProvider';
import { safeNext } from '@/lib/session/postAuth';
import { AuthShell } from '@/components/auth/AuthShell';
import { Btn, Field, SelectField } from '@/components/ui/atoms';
import { PlayingSidePicker } from '@/components/ui/PlayingSidePicker';
import { MyFftRanking } from '@/components/fftRanking/MyFftRanking';
import { VerifyCodeForm } from '@/components/auth/VerifyCodeForm';

export default function RegisterPage() {
  const router = useRouter();
  const { th } = useTheme();
  const { slug, club } = useClub();
  const nextPath = () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('next') || undefined : undefined);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName]   = useState('');
  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [error, setError]         = useState<string | null>(null);
  const [loading, setLoading]     = useState(false);
  const [step, setStep]           = useState<'form' | 'verify' | 'ranking'>('form');
  const [token, setToken]         = useState<string | null>(null);
  const [pending, setPending]     = useState<{ email: string; devCode?: string } | null>(null);
  const [sports, setSports]       = useState<Sport[]>([]);
  const [preferredSportId, setPreferredSportId] = useState('');
  const [accepted, setAccepted]   = useState(false);
  const [playingSide, setPlayingSide] = useState<PlayingSide | null>(null);

  // Contexte padel : le club de l'hôte propose le padel, OU le sport préféré choisi est le padel
  // (hôte plateforme, où il n'y a pas de club). Ailleurs la question n'a pas lieu d'être — un
  // club de tennis ne demande pas de quel côté on joue au padel.
  const padelContext =
    (club?.clubSports ?? []).some((cs) => cs.sport.key === 'padel')
    || sports.find((s) => s.id === preferredSportId)?.key === 'padel';

  useEffect(() => {
    api.getSports().then(setSports).catch(() => {});
  }, []);

  // Compte activé après validation du code → ouvre la session et redirige.
  const finish = async (auth: AuthResponse) => {
    setClubContext(null);
    if (slug) await api.joinClub(slug, auth.token).catch(() => {}); // adhésion auto au club du host
    // Padel : on montre tout de suite le classement trouvé, ou les fiches possibles.
    // ⚠️ Jamais bloquant : pas de liste chargée ou une erreur, et l'inscription se termine.
    if (padelContext) {
      const found = await api.getMyFftRanking(auth.token).catch(() => null);
      if (found && found.state.kind !== 'NO_IMPORT') { setToken(auth.token); setStep('ranking'); return; }
    }
    leave();
  };
  const leave = () => router.push(slug ? (safeNext(nextPath()) || '/') : '/clubs');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) { setError('Mot de passe : 8 caractères minimum.'); return; }
    if (!accepted) { setError('Merci d\'accepter les conditions générales d\'utilisation et la politique de confidentialité.'); return; }
    // ⚠️ Obligatoire, mais jamais bloquant : « Peu importe » est une vraie réponse.
    if (padelContext && !playingSide) { setError('Indiquez de quel côté vous jouez.'); return; }
    setLoading(true);
    try {
      const r = await api.register({
        email, password, firstName, lastName, acceptTerms: true,
        ...(preferredSportId ? { preferredSportId } : {}),
        ...(playingSide ? { playingSide } : {}),
      });
      setPending({ email: r.email, devCode: r.devCode });
      setStep('verify');
    } catch (err) {
      const msg = (err as Error).message;
      setError(
        msg === 'RATE_LIMITED' ? 'Trop de tentatives. Patientez une minute avant de réessayer.'
        : msg.includes('déjà utilisé') ? 'Cet email a déjà un compte. Connectez-vous.'
        : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  const onVerify = step === 'verify' && pending;

  if (step === 'ranking' && token) {
    return (
      <AuthShell title="Votre classement." subtitle="Il se met à jour chaque mois et sert à vos inscriptions en tournoi.">
        <MyFftRanking token={token} />
        <Btn full icon="arrowR" onClick={leave}>Continuer</Btn>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={onVerify ? undefined : 'Créez votre compte joueur.'}
      subtitle={onVerify ? undefined : 'Un seul compte pour réserver dans tous les clubs de la plateforme.'}
    >
      {onVerify ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <VerifyCodeForm email={pending.email} devCode={pending.devCode} onVerified={finish} />
          <button type="button" onClick={() => { setStep('form'); setError(null); }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, padding: '2px 0' }}>
            Modifier l&apos;adresse e-mail
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && (
            <div style={dangerBanner(th)}>{error}</div>
          )}
          <div style={{ display: 'flex', gap: 12 }}>
            {/* minWidth 0 : sans lui, min-width:auto clampe chaque colonne à la largeur
                intrinsèque de l'input (size=20) → débordement horizontal en mobile. */}
            <div style={{ flex: 1, minWidth: 0 }}><Field label="Prénom" value={firstName} onChange={setFirstName} required autoComplete="given-name" /></div>
            <div style={{ flex: 1, minWidth: 0 }}><Field label="Nom" value={lastName} onChange={setLastName} required autoComplete="family-name" /></div>
          </div>
          <Field label="Adresse e-mail" icon="mail" type="email" value={email} onChange={setEmail} required autoComplete="email" />
          <Field label="Mot de passe (8+ caractères)" icon="lock" type="password" value={password} onChange={setPassword} required autoComplete="new-password" />
          {sports.length > 0 && (
            <SelectField label="Sport préféré (facultatif)" value={preferredSportId} onChange={setPreferredSportId}>
              <option value="">— Aucun —</option>
              {sports.map((s) => <option key={s.id} value={s.id}>{s.icon ? `${s.icon} ` : ''}{s.name}</option>)}
            </SelectField>
          )}
          {padelContext && (
            <PlayingSidePicker value={playingSide} onChange={setPlayingSide}
              hint="Sert à vous placer automatiquement sur le terrain. Vous pourrez changer de côté à tout moment." />
          )}
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer' }}>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)}
              aria-label="J'accepte les conditions générales d'utilisation et la politique de confidentialité"
              style={{ width: 15, height: 15, marginTop: 2, accentColor: th.accent, flex: '0 0 auto', cursor: 'pointer' }} />
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
              J&apos;accepte les{' '}
              <a href="/cgu" target="_blank" rel="noopener noreferrer" style={{ color: th.text, textDecoration: 'underline' }}>conditions générales d&apos;utilisation</a>
              {' '}et la{' '}
              <a href="/confidentialite" target="_blank" rel="noopener noreferrer" style={{ color: th.text, textDecoration: 'underline' }}>politique de confidentialité</a>.
            </span>
          </label>
          <div style={{ height: 4 }} />
          <Btn type="submit" full icon="arrowR" disabled={loading}>{loading ? 'Envoi du code…' : 'Créer mon compte'}</Btn>
          <button type="button" onClick={() => router.push('/login')}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, color: th.textMute, padding: '6px 0' }}>
            Déjà un compte ? <span style={{ color: th.text, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Se connecter</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
