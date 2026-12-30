'use client';
import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, AuthResponse, MyProfile, Sport } from '@/lib/api';
import { siretIsValidFormat } from '@/lib/platform/siret';
import { SELF_HOSTED } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { setClubContext } from '@/lib/session/session';
import { useAuth, logout } from '@/lib/hooks/useAuth';
import { clubHref } from '@/lib/session/postAuth';
import { AuthShell } from '@/components/auth/AuthShell';
import { PlanProof } from '@/components/platform/PlanProof';
import { Btn, Field, SelectField } from '@/components/ui/atoms';
import { VerifyCodeForm } from '@/components/auth/VerifyCodeForm';

/** Sous-titre de la page. Ne promet plus « votre club est en ligne » : les trois pas numérotés
 *  posés au-dessus du bouton le disent désormais, et le répéter ici le diluait. */
const SUBTITLE = 'Vous gérez ensuite tout vous-même : sports, terrains, tarifs, réservations.';

/** Messages d'erreur de `createClub`, partagés par les deux chemins (inscription et connecté). */
function clubErrorFr(msg: string): string {
  return msg === 'SIRET_INVALID' ? 'Le numéro SIRET est invalide (14 chiffres).'
    : msg === 'SIRET_NOT_FOUND' ? "Ce SIRET n'existe pas dans le répertoire des entreprises."
    : msg === 'SIRET_INACTIVE' ? 'Cet établissement est fermé administrativement.'
    : msg === 'SLUG_TAKEN' ? 'Un club porte déjà ce nom. Essayez une variante.'
    : msg === 'SLUG_RESERVED' ? 'Ce nom est réservé. Choisissez-en un autre.'
    : msg === 'CGV_NOT_ACCEPTED' ? 'Merci d’accepter les CGV Palova pour créer votre club.'
    // La création peut être fermée entre-temps (phase pilote, cf. lib/club/clubSignup.ts) : le
    // serveur reste seul juge, et l'écran doit savoir le dire au lieu d'un code technique.
    : msg === 'CLUB_SIGNUP_CLOSED' ? 'La création de club se fait sur demande pour le moment. Rechargez la page : vous pourrez nous envoyer votre demande.'
    : msg === 'VALIDATION_ERROR' ? 'Champs du club invalides.'
    : msg;
}

export function NewClubForm() {
  const router = useRouter();
  const { th } = useTheme();
  // Un utilisateur DÉJÀ connecté peut créer un club : le backend le permet depuis toujours
  // (`POST /api/clubs` est derrière authMiddleware et prend `req.user.id` comme OWNER), c'est
  // cette page qui imposait un `register`. Sans ce mode, un joueur Palova devait se refaire un
  // compte avec une autre adresse — et un club refusé après vérification de l'e-mail n'avait
  // aucune porte de sortie. Dette n°1 et n°2 de la spec du 2026-08-03.
  const { token: sessionToken, ready: authReady } = useAuth();
  const connected = authReady && !!sessionToken;
  const [me, setMe] = useState<MyProfile | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName]   = useState('');
  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [clubName, setClubName]   = useState('');
  const [city, setCity]           = useState('');
  const [siret, setSiret]         = useState('');
  const [phone, setPhone]         = useState('');
  const [sports, setSports]       = useState<Sport[]>([]);
  const [sportId, setSportId]     = useState('');
  const [error, setError]         = useState<string | null>(null);
  const [loading, setLoading]     = useState(false);
  const [step, setStep]           = useState<'form' | 'verify'>('form');
  const [pending, setPending]     = useState<{ email: string; devCode?: string } | null>(null);
  const [accepted, setAccepted]   = useState(false);

  useEffect(() => {
    api.getSports().then((s) => { setSports(s); if (s[0]) setSportId(s[0].id); }).catch(() => setSports([]));
  }, []);

  // Identité du compte connecté : sert à nommer le futur gérant et à pré-remplir son téléphone.
  useEffect(() => {
    if (!connected || !sessionToken) return;
    api.getMyProfile(sessionToken)
      .then((p) => { setMe(p); setPhone((v) => v || (p.phone ?? '')); })
      .catch(() => setMe(null)); // profil illisible : on retombe sur la saisie manuelle
  }, [connected, sessionToken]);

  /**
   * Crée le club avec un jeton déjà valide, puis bascule sur l'onboarding.
   *
   * ⚠️ La session est posée AVANT `createClub`. Elle l'était après, et c'était l'impasse : si la
   * création échouait (SIRET introuvable, établissement fermé, nom pris), le compte venait
   * pourtant d'être créé et vérifié — mais aucune session n'était écrite, et re-soumettre le
   * formulaire butait sur « Cet email a déjà un compte ». L'utilisateur était enfermé dehors.
   */
  const createWithToken = async (authToken: string) => {
    setClubContext(null);
    const club = await api.createClub(
      { name: clubName, city: city || undefined, siret: siret.trim(), ownerPhone: phone.trim(), acceptSaasTerms: true },
      authToken,
    );
    if (sportId) {
      try { await api.adminAddSport(club.id, sportId, authToken); } catch { /* sport activable plus tard */ }
    }
    setClubContext(club.id);
    window.location.assign(clubHref(club.slug, '/admin/onboarding'));
  };

  // Après validation du code : le compte gérant est actif → on crée son club.
  const finishClub = async (auth: AuthResponse) => {
    try {
      await createWithToken(auth.token);
    } catch (err) {
      // ⚠️ On ne relance PAS vers VerifyCodeForm : le code a bien été validé, le compte est actif
      // et la session est posée. Rester sur l'écran du code afficherait une erreur de club sous
      // un titre « Vérifiez votre email » — et surtout empêcherait de corriger le champ fautif.
      // On revient au formulaire, qui se rend désormais en mode connecté.
      setError(clubErrorFr((err as Error).message));
      setStep('form');
    }
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!connected && password.length < 8) { setError('Mot de passe : 8 caractères minimum.'); return; }
    if (!siretIsValidFormat(siret.trim())) { setError('Le numéro SIRET est invalide (14 chiffres).'); return; }
    if (!phone.trim()) { setError('Le téléphone du gérant est requis.'); return; }
    if (!accepted) { setError('Merci d\'accepter les CGV Palova pour créer votre club.'); return; }
    setLoading(true);
    try {
      if (connected) {
        await createWithToken(sessionToken!);
        return; // navigation en cours — ne pas relâcher le bouton
      }
      const r = await api.register({ email, password, firstName, lastName, acceptTerms: true });
      setPending({ email: r.email, devCode: r.devCode });
      setStep('verify');
    } catch (err) {
      const msg = (err as Error).message;
      setError(
        connected ? clubErrorFr(msg)
        // Désormais vrai : revenir ici connecté permet bien de créer son club.
        : msg.includes('déjà utilisé') ? 'Cet email a déjà un compte. Connectez-vous, puis revenez sur cette page : vous pourrez créer votre club sans ressaisir vos identifiants.'
        : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  const onVerify = step === 'verify' && pending;
  const sectionLabel = { fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' as const, color: th.textFaint };

  return (
    <AuthShell
      audience="club"
      title={onVerify ? undefined : "Créez l'espace de votre club."}
      subtitle={onVerify ? undefined : SUBTITLE}
    >
      {onVerify ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <VerifyCodeForm email={pending.email} devCode={pending.devCode} onVerified={finishClub} />
          <button type="button" onClick={() => { setStep('form'); setError(null); }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, padding: '2px 0' }}>
            Modifier les informations
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!SELF_HOSTED && <PlanProof />}
          {error && (
            <div style={dangerBanner(th)}>{error}</div>
          )}

          <div style={{ ...sectionLabel, marginTop: 4 }}>Gérant</div>
          {connected ? (
            // Déjà connecté : on ne redemande ni identité ni mot de passe, on nomme le compte
            // qui deviendra OWNER — et on laisse en sortir, sinon changer de compte serait
            // impossible depuis cette page.
            <div style={{ background: th.surface2, borderRadius: 12, padding: '12px 14px' }}>
              <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text }}>
                {me ? `${me.firstName} ${me.lastName}`.trim() : 'Votre compte Palova'}
              </div>
              {me?.email && (
                <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, marginTop: 2 }}>{me.email}</div>
              )}
              <button type="button" onClick={logout}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: '6px 0 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, textDecoration: 'underline', textUnderlineOffset: 3 }}>
                Ce n’est pas vous ? Se déconnecter
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 12 }}>
                {/* minWidth 0 : sans lui, min-width:auto clampe chaque colonne à la largeur
                    intrinsèque de l'input (size=20) → débordement horizontal en mobile. */}
                <div style={{ flex: 1, minWidth: 0 }}><Field label="Prénom" value={firstName} onChange={setFirstName} required autoComplete="given-name" /></div>
                <div style={{ flex: 1, minWidth: 0 }}><Field label="Nom" value={lastName} onChange={setLastName} required autoComplete="family-name" /></div>
              </div>
              <Field label="Adresse e-mail" icon="mail" type="email" value={email} onChange={setEmail} required autoComplete="email" />
              <Field label="Mot de passe (8+ caractères)" icon="lock" type="password" value={password} onChange={setPassword} required autoComplete="new-password" />
            </>
          )}

          {/* Réduit de cinq lignes à une : c'était de la documentation posée au milieu d'un
              formulaire, à l'endroit où il faut de l'élan. Le détail (ce que voit le staff, ce
              qu'il ne voit pas) est déjà dit par l'écran final du wizard, où il sert vraiment. */}
          {!connected && (
            <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.55, color: th.textMute }}>
              Ce compte sera le <strong style={{ color: th.text, fontWeight: 700 }}>compte gérant</strong> de
              votre club. Vous pourrez nommer des admins et du staff ensuite.
            </p>
          )}

          <div style={{ ...sectionLabel, marginTop: 8 }}>Club</div>
          <Field label="Nom du club" icon="pin" value={clubName} onChange={setClubName} required />
          <Field label="Ville" value={city} onChange={setCity} />
          <div>
            <Field label="SIRET du club" value={siret} onChange={setSiret} required
              placeholder="14 chiffres — visible sur votre Kbis ou annuaire-entreprises.data.gouv.fr" />
            {/* Le champ le plus intrusif de la page : dire à quoi il sert, pas seulement où le
                trouver. Les trois usages sont réels — vérification contre l'API d'État,
                pré-remplissage du socle légal dans le wizard, obligation pour encaisser. */}
            <p style={{ margin: '6px 0 0', fontFamily: th.fontUI, fontSize: 12, lineHeight: 1.5, color: th.textFaint }}>
              Il vérifie que votre club existe au <strong style={{ color: th.textMute, fontWeight: 600 }}>répertoire des entreprises</strong>,
              il <strong style={{ color: th.textMute, fontWeight: 600 }}>pré-remplit vos mentions légales</strong>,
              et il est de toute façon obligatoire pour encaisser.
            </p>
          </div>
          <Field label="Téléphone du gérant" type="tel" value={phone} onChange={setPhone} required />
          <SelectField label="Sport principal" value={sportId} onChange={setSportId}>
            {sports.map((s) => <option key={s.id} value={s.id}>{s.icon ? `${s.icon} ` : ''}{s.name}</option>)}
          </SelectField>

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer' }}>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)}
              aria-label="J'accepte les conditions générales d'utilisation, les CGV Palova et l'annexe de sous-traitance des données"
              style={{ width: 15, height: 15, marginTop: 2, accentColor: th.accent, flex: '0 0 auto', cursor: 'pointer' }} />
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
              J&apos;accepte les{' '}
              <a href="/cgu" target="_blank" rel="noopener noreferrer" style={{ color: th.text, textDecoration: 'underline' }}>CGU</a>,{' '}
              les <a href="/cgv" target="_blank" rel="noopener noreferrer" style={{ color: th.text, textDecoration: 'underline' }}>CGV Palova</a>{' '}
              et leur annexe de sous-traitance des données (RGPD).
            </span>
          </label>
          {/* Enlève le flou du « je clique et il se passe quoi ? » à l'endroit exact où il se
              pose. Le 1er pas diffère selon qu'on vient de s'inscrire ou qu'on est déjà connecté. */}
          <ol style={{ listStyle: 'none', margin: '2px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {[
              connected ? 'On crée votre club' : 'On vérifie votre e-mail',
              'Vous configurez votre club (5 min)',
              'Votre club est en ligne',
            ].map((label, i) => (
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
          <Btn type="submit" full icon="arrowR" disabled={loading}>
            {loading ? 'Envoi du code…' : 'Créer mon club'}
          </Btn>
          <p style={{ margin: '2px 0 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, textAlign: 'center' }}>
            Une question avant de vous lancer ?{' '}
            <a href="/contact" style={{ color: th.textMute, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>écrivez-nous</a>
          </p>
          {!connected && (
            <button type="button" onClick={() => router.push('/login')}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, color: th.textMute, padding: '6px 0' }}>
              Vous avez déjà un compte ? <span style={{ color: th.text, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Se connecter</span>
            </button>
          )}
        </form>
      )}
    </AuthShell>
  );
}
