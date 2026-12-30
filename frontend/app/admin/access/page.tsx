'use client';
import { CSSProperties, useCallback, useEffect, useState } from 'react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { FormSection } from '@/components/admin/FormSection';
import { Btn } from '@/components/ui/atoms';
import { api, AccessArea, AccessMode, AccessSettings, SaveAccessSettingsBody } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { isClubOwner, useAdminRole } from '@/lib/admin/adminRole';
import { dangerBanner } from '@/lib/theme/theme';
import { humanError } from '@/lib/errors';

const ERRORS: Record<string, string> = {
  ACCESS_DISABLED: 'Le code de porte n’est pas encore ouvert pour votre club.',
  ACCESS_CREDENTIALS_REQUIRED: 'Renseignez l’identifiant et le mot de passe de votre compte Neop.',
  ACCESS_AREA_REQUIRED: 'Choisissez la porte à ouvrir.',
  ACCESS_STATIC_CODE_INVALID: 'Le code fixe compte 3 à 12 chiffres ou lettres.',
  ACCESS_PROVIDER_AUTH: 'Neop refuse cet identifiant ou ce mot de passe.',
  ACCESS_PROVIDER_REFUSED: 'Neop a refusé la demande. Vérifiez la porte choisie.',
  ACCESS_PROVIDER_UNREACHABLE: 'Neop ne répond pas. Réessayez dans quelques minutes.',
  ACCESS_CODE_NOT_READY: 'L’accès est créé, mais aucun code n’est arrivé. La porte a-t-elle un clavier à codes ?',
  ACCESS_NOT_FOUND: 'Cet accès n’existe plus sur la serrure.',
  ACCESS_SECRET_UNREADABLE: 'Votre mot de passe Neop n’est plus lisible. Saisissez-le à nouveau.',
  ACCESS_INTERNAL: 'Une erreur est survenue de notre côté.',
};

const MODES: { key: AccessMode; label: string; hint: string }[] = [
  { key: 'NONE', label: 'Pas de code', hint: 'Votre accueil ouvre aux joueurs.' },
  { key: 'STATIC', label: 'Le même code pour tous', hint: 'Votre digicode actuel. Nous le donnons seulement aux joueurs qui ont réservé.' },
  { key: 'NEOP', label: 'Un code par réservation', hint: 'Avec une serrure Neop à clavier. Le code ouvre 15 minutes avant et jusqu’à 10 minutes après.' },
];

export default function AdminAccessPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const owner = isClubOwner(useAdminRole());

  const [settings, setSettings] = useState<AccessSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [mode, setMode] = useState<AccessMode>('NONE');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [staticCode, setStaticCode] = useState('');
  const [areas, setAreas] = useState<AccessArea[]>([]);
  const [defaultArea, setDefaultArea] = useState('');
  const [courtAreas, setCourtAreas] = useState<Record<string, string>>({});
  const [test, setTest] = useState<{ code: string; until: string } | null>(null);

  const apply = useCallback((s: AccessSettings) => {
    setSettings(s); setMode(s.mode); setLogin(s.neopLogin); setPassword(''); setStaticCode('');
    setDefaultArea(s.defaultAreaId ?? ''); setCourtAreas(s.courtAreas);
  }, []);

  useEffect(() => {
    if (!ready || !token || !clubId || !owner) return;
    let alive = true;
    api.adminGetAccess(clubId, token)
      .then((s) => {
        if (!alive) return;
        apply(s);
        // Les noms des portes ne sont connus que de Neop : sans eux, la page montre leurs numéros.
        if (s.mode === 'NEOP') api.adminAccessAreas(clubId, {}, token).then((r) => { if (alive) setAreas(r.areas); }).catch(() => {});
      })
      .catch((e) => { if (alive) setError(humanError(e, ERRORS)); });
    return () => { alive = false; };
  }, [ready, token, clubId, owner, apply]);

  /** Un seul geste à la fois ; le message d'erreur du geste précédent s'efface. */
  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(humanError(e, ERRORS)); } finally { setBusy(null); }
  };

  if (!owner) return <div style={{ padding: 24, fontFamily: th.fontUI, color: th.textMute }}>Cette page est réservée au gérant du club.</div>;
  if (!settings || !clubId || !token) {
    return <div role={error ? 'alert' : undefined} style={{ padding: 24, fontFamily: th.fontUI, color: error ? th.danger : th.textMute }}>{error ?? 'Chargement…'}</div>;
  }

  const input: CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: `1px solid ${th.line}`,
    background: th.surface2, color: th.text, fontFamily: th.fontUI, fontSize: 15,
  };
  const label: CSSProperties = { display: 'grid', gap: 5, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text };
  const muted: CSSProperties = { fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: 0, lineHeight: 1.5 };

  // Une porte déjà choisie reste proposée même si Neop n'a pas répondu.
  const known = new Map(areas.map((a) => [a.id, a.name]));
  for (const id of [defaultArea, ...Object.values(courtAreas)]) if (id && !known.has(id)) known.set(id, `Porte ${id}`);
  const options = [...known].map(([id, name]) => <option key={id} value={id}>{name}</option>);

  const connect = () => act('connect', async () => {
    const found = (await api.adminAccessAreas(clubId, { neopLogin: login, neopPassword: password }, token)).areas;
    setAreas(found);
    if (!defaultArea && found.length === 1) setDefaultArea(found[0].id);
    setNotice(found.length ? 'Compte Neop reconnu. Choisissez la porte, puis enregistrez.' : 'Compte reconnu, mais Neop n’y associe aucune porte.');
  });
  const save = () => act('save', async () => {
    const body: SaveAccessSettingsBody = { mode, defaultAreaId: defaultArea || null, courtAreas };
    if (login) body.neopLogin = login;
    if (password) body.neopPassword = password;
    if (staticCode) body.staticCode = staticCode;
    apply(await api.adminSaveAccess(clubId, body, token));
    setNotice('Enregistré.');
  });
  const testDoor = () => act('test', async () => {
    setTest(null);
    setTest(await api.adminTestDoor(clubId, defaultArea || Object.values(courtAreas)[0] || '', token));
  });
  const retry = (id: string) => act(id, async () => { apply(await api.adminRetryAccess(clubId, id, token)); });

  const when = (iso: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: club?.timezone }).format(new Date(iso));
  const savedNeop = settings.mode === 'NEOP';

  return (
    <div style={{ maxWidth: 720, padding: 24, display: 'grid', gap: 18 }}>
      <div>
        <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 28, margin: '0 0 4px', color: th.text }}>Code de porte</h1></AdminPageHeader>
        <p style={muted}>Vos joueurs entrent seuls : leur code est dans leur réservation, dans un email et dans le rappel avant la partie.</p>
      </div>

      {error && <div role="alert" style={dangerBanner(th)}>{error}</div>}
      {notice && <div role="status" style={{ ...muted, color: th.successInk, fontWeight: 600 }}>{notice}</div>}

      <FormSection title="Comment vos joueurs entrent" icon="lock">
        <div role="radiogroup" aria-label="Comment vos joueurs entrent" style={{ display: 'grid', gap: 10 }}>
          {MODES.map((m) => (
            <label key={m.key} style={{ display: 'flex', gap: 10, cursor: 'pointer', fontFamily: th.fontUI }}>
              <input type="radio" name="access-mode" checked={mode === m.key} onChange={() => setMode(m.key)} style={{ width: 17, height: 17, marginTop: 2, accentColor: th.accent }} />
              <span>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: th.text }}>{m.label}</span>
                <span style={{ fontSize: 13.5, color: th.textMute }}>{m.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </FormSection>

      {mode === 'STATIC' && (
        <FormSection title="Votre code">
          <label style={label}>Code du digicode
            <input style={input} value={staticCode} onChange={(e) => setStaticCode(e.target.value)} autoComplete="off" maxLength={12}
              placeholder={settings.hasStaticCode ? 'Déjà enregistré : à remplir seulement pour le changer' : ''} />
          </label>
          <p style={{ ...muted, marginTop: 8 }}>Pensez à le changer de temps en temps : un ancien joueur le connaît toujours.</p>
        </FormSection>
      )}

      {mode === 'NEOP' && (
        <>
          <FormSection title="Votre compte Neop">
            <div style={{ display: 'grid', gap: 12 }}>
              <label style={label}>Identifiant
                <input style={input} value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" />
              </label>
              <label style={label}>Mot de passe
                <input style={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password"
                  placeholder={settings.hasNeopPassword ? 'Déjà enregistré : à remplir seulement pour le changer' : ''} />
              </label>
              <p style={muted}>Demandez à Neop un compte « API » pour votre club. La porte doit avoir un clavier à codes.</p>
              <div><Btn variant="surface" onClick={connect} disabled={!!busy || !login || (!password && !settings.hasNeopPassword)}>{busy === 'connect' ? 'Connexion…' : 'Voir mes portes'}</Btn></div>
            </div>
          </FormSection>

          {known.size > 0 && (
            <FormSection title="Quelle porte ouvrir">
              <div style={{ display: 'grid', gap: 12 }}>
                <label style={label}>Pour tous les terrains
                  <select style={input} value={defaultArea} onChange={(e) => setDefaultArea(e.target.value)}>
                    <option value="">Aucune</option>{options}
                  </select>
                </label>
                {known.size > 1 && settings.courts.map((c) => (
                  <label key={c.id} style={label}>{c.name}
                    <select style={input} value={courtAreas[c.id] ?? ''} onChange={(e) => {
                      const next = { ...courtAreas };
                      if (e.target.value) next[c.id] = e.target.value; else delete next[c.id];
                      setCourtAreas(next);
                    }}>
                      <option value="">Comme les autres terrains</option>{options}
                    </select>
                  </label>
                ))}
              </div>
            </FormSection>
          )}
        </>
      )}

      <div><Btn icon="check" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Enregistrement…' : 'Enregistrer'}</Btn></div>

      {savedNeop && mode === 'NEOP' && (
        <FormSection title="Essayer la porte">
          <p style={{ ...muted, marginBottom: 10 }}>Nous créons un code valable 10 minutes. Tapez-le sur le clavier pour vérifier que tout marche.</p>
          <Btn variant="surface" onClick={testDoor} disabled={!!busy}>{busy === 'test' ? 'Création du code…' : 'Créer un code d’essai'}</Btn>
          {test && (
            <p role="status" style={{ ...muted, marginTop: 12, color: th.text }}>
              Code d’essai : <b style={{ fontFamily: th.fontMono, fontSize: 22, letterSpacing: 3 }}>{test.code}</b>, jusqu’au {when(test.until)}
            </p>
          )}
        </FormSection>
      )}

      {settings.failures.length > 0 && (
        <FormSection title="Codes en difficulté">
          <p style={{ ...muted, marginBottom: 10 }}>Nous réessayons automatiquement jusqu’à la fin de la réservation. Si l’heure approche, prévenez le joueur.</p>
          {settings.failures.map((f) => (
            <div key={f.reservationId} style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '10px 0', borderTop: `1px solid ${th.line}`, fontFamily: th.fontUI }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: th.text }}>{f.courtName}, {when(f.startTime)}</div>
                <div style={{ fontSize: 13, color: th.textMute }}>
                  {f.cancelled ? 'Réservation annulée, mais le code ouvre encore. ' : ''}{humanError(f.lastError ?? '', ERRORS)}
                </div>
              </div>
              <Btn variant="surface" onClick={() => retry(f.reservationId)} disabled={!!busy}>{busy === f.reservationId ? 'Essai…' : 'Réessayer'}</Btn>
            </div>
          ))}
        </FormSection>
      )}
    </div>
  );
}
