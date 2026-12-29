'use client';
import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, OwnerCandidate, Sport } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Field, SelectField, Btn } from '@/components/ui/atoms';

export default function NewClubByPlatform() {
  const router = useRouter();
  const { th } = useTheme();
  const { token } = useAuth();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [sportKey, setSportKey] = useState('padel');
  const [siret, setSiret] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Compte existant derrière l'adresse saisie. C'est LE cas courant depuis que la création en
  // libre-service est fermée : le gérant qu'on installe est souvent déjà joueur sur Palova, et
  // son adresse butait alors sur EMAIL_TAKEN — plus aucune surface ne pouvait lui donner son club.
  const [existing, setExisting] = useState<Extract<OwnerCandidate, { found: true }> | null>(null);
  // Le sport se CHOISIT dans le catalogue, il ne se tape pas. Le champ était libre (« key »),
  // et le serveur ignorait en silence une clé inconnue : « Tennis » ou une faute de frappe
  // créait un club SANS aucun sport, donc une page Réserver vide que rien n'expliquait.
  const [sports, setSports] = useState<Sport[] | null>(null);
  useEffect(() => {
    if (!token) return;
    api.platformListSports(token)
      .then((rows) => setSports(rows.filter((s) => s.published)))
      .catch(() => setSports([]));
  }, [token]);

  /**
   * Sonde l'adresse à la sortie du champ. Confort, jamais une garantie : le serveur reste seul
   * juge (EMAIL_TAKEN / OWNER_NOT_FOUND), donc une sonde en échec laisse le formulaire tel quel
   * plutôt que de bloquer la création.
   */
  async function lookup() {
    if (!token || !email.trim()) { setExisting(null); return; }
    try {
      const r = await api.platformLookupOwner(email.trim(), token);
      setExisting(r.found ? r : null);
    } catch { setExisting(null); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    // Miroir de createClubWithOwner (platform.service.ts) : un NOUVEAU gérant (pas de compte
    // existant rattaché) exige prénom, nom et un mot de passe d'au moins 8 caractères — sans ce
    // contrôle, un mot de passe court passait ici et retombait sur le message combiné
    // « Champs manquants ou mot de passe trop court », qui ne dit pas lequel des deux corriger.
    if (!existing) {
      if (!firstName.trim() || !lastName.trim()) { setError('Prénom et nom du gérant sont requis.'); return; }
      if (password.length < 8) { setError('Le mot de passe du gérant doit faire au moins 8 caractères.'); return; }
    }
    setLoading(true);
    try {
      await api.platformCreateClub({
        club: { name, city: city || undefined, sportKey, siret: siret.trim() || undefined },
        // Rattachement : on n'envoie NI identité NI mot de passe — le compte les porte déjà, et
        // les transmettre laisserait croire qu'ils seront écrits (le serveur les ignore).
        owner: existing ? { email, attachExisting: true } : { firstName, lastName, email, password },
      }, token);
      router.push('/superadmin/clubs');
    } catch (err) {
      const m = (err as Error).message;
      setError(m === 'EMAIL_TAKEN' ? 'Cet email gérant est déjà utilisé'
        : m === 'OWNER_NOT_FOUND' ? 'Aucun compte ne porte cette adresse : corrigez-la, ou créez le compte gérant.'
        : m === 'SLUG_TAKEN' ? 'Un club avec ce nom existe déjà'
        : m === 'VALIDATION_ERROR' ? 'Champs manquants ou mot de passe trop court (8 min)'
        : m === 'SIRET_INVALID' ? 'SIRET invalide (14 chiffres)'
        : m === 'SPORT_NOT_FOUND' ? "Ce sport n'existe pas au catalogue de la plateforme"
        : 'Création impossible');
    } finally { setLoading(false); }
  }

  return (
    <div style={{ maxWidth: 520 }}>
      <h1 style={{ fontFamily: th.fontDisplay, fontSize: 28, fontWeight: 700, color: th.text, marginBottom: 20 }}>Créer un club</h1>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && <div style={dangerBanner(th)}>{error}</div>}
        <div style={{ fontSize: 12.5, color: th.textMute, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4 }}>Club</div>
        <Field label="Nom du club" value={name} onChange={setName} required />
        <Field label="Ville" value={city} onChange={setCity} />
        <Field label="SIRET (optionnel)" value={siret} onChange={setSiret} placeholder="14 chiffres" />
        <SelectField label="Sport principal" value={sportKey} onChange={setSportKey}>
          {(sports ?? []).map((s) => <option key={s.key} value={s.key}>{s.icon ? `${s.icon} ` : ''}{s.name}</option>)}
          {sports != null && sports.length === 0 && <option value="padel">Padel</option>}
        </SelectField>
        <div style={{ fontSize: 12.5, color: th.textMute, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 8 }}>Gérant</div>
        <div onBlur={lookup}>
          <Field label="Email" type="email" value={email} onChange={setEmail} required autoComplete="off" />
        </div>

        {existing ? (
          // ⚠️ Le NOM est le contrôle d'identité : sans lui, une faute de frappe confierait le
          // club à un homonyme, en silence. Il tient lieu de confirmation avant l'envoi.
          <div style={{ background: th.surface2, borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>Compte Palova existant</div>
            <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: th.text, marginTop: 2 }}>
              {`${existing.firstName} ${existing.lastName}`.trim()}
            </div>
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 6, lineHeight: 1.5 }}>
              Il devient gérant de ce club. Son mot de passe et son identité ne changent pas.
              Ce n’est pas la bonne personne ? Corrigez l’adresse.
            </div>
          </div>
        ) : (
          <>
            <Field label="Prénom" value={firstName} onChange={setFirstName} required />
            <Field label="Nom" value={lastName} onChange={setLastName} required />
            <Field label="Mot de passe (8 min)" type="password" value={password} onChange={setPassword} required autoComplete="new-password" />
          </>
        )}
        <Btn type="submit" full disabled={loading}>{loading ? 'Création…' : 'Créer le club'}</Btn>
      </form>
    </div>
  );
}
