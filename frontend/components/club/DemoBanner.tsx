'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn, Z } from '@/lib/theme/theme';
import { setClubContext } from '@/lib/session/session';
import { afterDemoLogin, openDemoHome, openDemoManager } from '@/lib/access/demoNavigate';
import { PlatformLink } from '@/components/ui/PlatformLink';
import { DEMO_READ_ONLY_EVENT } from '@/lib/access/demoReadOnly';

export interface DemoBannerInfo {
  playerEmail: string;
  password: string;
  /** L'espace gérant se visite-t-il ? La démo générale seulement. */
  managerView?: boolean;
  /** Qui regarde déjà : le joueur vitrine, un visiteur côté gérant, ou personne de connu. */
  viewer?: 'player' | 'manager' | null;
}

type Side = 'player' | 'manager';

/**
 * Sur un site de démonstration, dire au visiteur qu'il peut entrer — et le faire pour lui.
 *
 * Sans ce bandeau, le prospect navigue en anonyme et ne voit RIEN de ce qui est par joueur :
 * Mon agenda, son niveau, « Résultats à saisir » et « à confirmer », le portefeuille, les
 * alertes. C'est-à-dire la moitié du décor qu'on a construit pour lui.
 *
 * Deux côtés (2026-12-27) :
 * - **joueur** : le compte annoncé est un ADHÉRENT (`ClubMembership`), jamais un membre de
 *   l'équipe (`ClubMember`). Son mot de passe est distinct de celui du gérant — c'est
 *   `demoBannerFor` (backend) qui le garantit.
 * - **gérant** (`managerView`, démo générale seulement) : une session en LECTURE SEULE, délivrée
 *   par `/api/auth/demo-view` sans aucun mot de passe. ⚠️ C'est le serveur qui refuse les
 *   écritures, ce bandeau ne fait que le dire.
 *
 * ⚠️ Le bouton se connecte lui-même, et **le mot de passe n'est jamais affiché** : personne n'a
 * à le lire, et un mot de passe à l'écran finit dans une capture d'écran. Seule l'adresse est
 * montrée, pour qui veut se reconnecter plus tard.
 */
export function DemoBanner({ demo }: { demo: DemoBannerInfo | null }) {
  const { th } = useTheme();
  const [busy, setBusy] = useState<Side | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      setRefused(true);
      clearTimeout(timer);
      timer = setTimeout(() => setRefused(false), 5000);
    };
    window.addEventListener(DEMO_READ_ONLY_EVENT, show);
    return () => { window.removeEventListener(DEMO_READ_ONLY_EVENT, show); clearTimeout(timer); };
  }, []);

  if (!demo) return null;

  const accent = ACCENTS.blue;
  const viewer = demo.viewer ?? null;

  async function enter(side: Side) {
    if (!demo) return;
    setBusy(side);
    setError(null);
    try {
      const res = side === 'manager'
        ? await fetch('/api/auth/demo-view', { method: 'POST' })
        : await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: demo.playerEmail, password: demo.password }),
        });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'LOGIN_FAILED');
      setClubContext(null);
      if (side === 'manager') openDemoManager();
      // Un visiteur côté gérant est peut-être sur `/admin`, que le joueur ne peut pas ouvrir.
      else if (viewer === 'manager') openDemoHome();
      // Rechargement en place, SAUF sur une page d'authentification — qui ne redirige pas un
      // visiteur déjà connecté et réafficherait son formulaire. Cf. `lib/access/demoNavigate.ts`.
      else afterDemoLogin();
    } catch {
      setError('Connexion impossible. Cette démonstration a peut-être été remise à neuf.');
      setBusy(null);
    }
  }

  const button = (primary: boolean): React.CSSProperties => ({
    background: primary ? accent : 'transparent', color: primary ? inkOn(accent) : th.text,
    border: `1px solid ${primary ? accent : `${accent}88`}`, borderRadius: 9,
    padding: '8px 14px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 800,
    cursor: busy ? 'default' : 'pointer', whiteSpace: 'nowrap', opacity: busy ? 0.6 : 1,
    textDecoration: 'none',
  });

  return (
    <>
      <div role="status" style={{
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        background: `${accent}1f`, borderBottom: `1px solid ${accent}55`,
        padding: '10px 18px',
      }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, flex: 1, minWidth: 240 }}>
          {viewer === 'manager' ? (
            <>Vous visitez la <strong>démonstration</strong> côté gérant, en lecture seule. Ouvrez tout, rien n’est enregistré.</>
          ) : viewer === 'player' ? (
            <>Vous visitez la <strong>démonstration</strong> côté joueur.</>
          ) : (
            <>
              Vous regardez une <strong>démonstration</strong>. Connectez-vous en joueur pour voir vos
              matchs, votre niveau et vos résultats à saisir.{' '}
              <span style={{ fontFamily: th.fontMono, fontSize: 12.5, color: th.textMute }}>
                {demo.playerEmail}
              </span>
            </>
          )}
          {error && <span style={{ color: th.danger, display: 'block', marginTop: 4 }}>{error}</span>}
        </span>
        {viewer === 'manager' && <a href="/admin" style={button(true)}>Espace gérant</a>}
        {viewer !== 'player' && (
          <button type="button" disabled={!!busy} onClick={() => enter('player')} style={button(viewer === null)}>
            {busy === 'player' ? 'Connexion…' : viewer === 'manager' ? 'Voir côté joueur' : 'Se connecter'}
          </button>
        )}
        {demo.managerView && viewer !== 'manager' && (
          <button type="button" disabled={!!busy} onClick={() => enter('manager')} style={button(viewer === 'player')}>
            {busy === 'manager' ? 'Ouverture…' : 'Voir côté gérant'}
          </button>
        )}
        {/* La démo générale seulement : sans ce lien, un gérant convaincu n'avait aucun chemin
            vers nous (rien côté gérant, et le rond Palova n'existe pas sur téléphone). */}
        {demo.managerView && <PlatformLink path="/clubs/new" style={button(false)}>Ouvrir mon club</PlatformLink>}
      </div>
      {refused && (
        <div role="alert" style={{
          position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: Z.gate,
          maxWidth: 'calc(100vw - 32px)', background: accent, color: inkOn(accent), borderRadius: 12,
          padding: '12px 18px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, boxShadow: th.shadow,
        }}>
          Démo en lecture seule : rien n’est enregistré.
        </div>
      )}
    </>
  );
}
