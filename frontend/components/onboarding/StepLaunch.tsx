'use client';
import { useEffect, useState } from 'react';
import { api, ClubAdminDetail } from '@/lib/api';
import { DIRECTORY_NAME, SELF_HOSTED, SITE_DOMAIN, TOURNAMENT_CALENDAR } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';
import { clubUrl } from '@/lib/access/clubUrl';
import { clubLegalComplete } from '@/lib/club/legalSocle';
import { PreviewState, pluralNoun } from '@/lib/admin/onboarding';
import { LivePhonePreview } from './LivePhonePreview';
import { WIZ, WizHeader, WizError } from './wizardUi';

// Confettis déterministes (pas de Math.random au rendu — positions dérivées de l'index).
const CONFETTI_COLORS = Object.values(ACCENTS);
const CONFETTI = Array.from({ length: 16 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  delay: (i % 7) * 0.3,
  duration: 2.8 + (i % 5) * 0.45,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  round: i % 3 === 0,
}));

export function StepLaunch({ club, preview, clubId, token, onPatched, onFinished }: {
  club: ClubAdminDetail;
  preview: PreviewState;
  clubId: string;
  token: string;
  onPatched: (club: ClubAdminDetail) => void;
  onFinished: () => void;
}) {
  const { th } = useTheme();
  const accent = club.accentColor;
  // Le référencement exige les 6 champs du socle légal, PAS seulement `listedInDirectory` :
  // `listClubs` filtre sur LEGAL_SOCLE_WHERE (idem calendrier national, parties nationales).
  // Un club neuf n'a que son `siret` — sans ce garde-fou, cet écran promettrait une visibilité
  // que le serveur refuse.
  const legalReady = clubLegalComplete(club);
  const [listed, setListed] = useState(club.listedInDirectory);
  const [phase, setPhase] = useState<'form' | 'done'>('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // « Copié ✓ » revient à « 📋 Copier » après 2 s (timer nettoyé si démontage entre-temps).
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const launch = async () => {
    setBusy(true);
    setError(null);
    try {
      // ⚠️ `sitePublished` EN PLUS de `listedInDirectory` : le premier ouvre réellement le site
      // au public, le second ne concerne que l'annuaire. Jusqu'au 2026-08-08 ce bouton
      // n'écrivait que le second — dont le défaut vaut déjà `true` —, donc il n'écrivait rien
      // dans le cas courant, tout en annonçant « en ligne » avec des confettis.
      const updated = await api.adminUpdateClub(clubId, { sitePublished: true, listedInDirectory: listed }, token);
      onPatched(updated);
      setPhase('done');
      onFinished();
    } catch { setError('Impossible d’enregistrer. Réessayez.'); }
    finally { setBusy(false); }
  };

  // ⚠️ `clubUrl`, JAMAIS `clubHref` : cette URL part dans le presse-papier pour être diffusée
  // aux membres. `clubHref` y glisserait le token de session de l'admin en dev — un lien de
  // partage ne doit jamais transporter de session.
  const copy = () => {
    navigator.clipboard.writeText(clubUrl(club.slug, '/')).then(() => setCopied(true)).catch(() => {});
  };

  if (phase === 'form') {
    return (
      <div>
        <WizHeader accent={accent} surtitle={`Mise en ligne · ${club.name}`}
          title={<>Prêt pour le<br />coup d’envoi ?</>}
          sub={`Dernier choix : votre visibilité sur ${SELF_HOSTED ? 'ce site' : 'Palova'}. Ensuite, place au jeu.`} />
        {error && <WizError>{error}</WizError>}
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer', marginBottom: 8 }}>
          <input type="checkbox" checked={listed} aria-label={`Afficher mon club dans ${DIRECTORY_NAME}`}
            onChange={(e) => setListed(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: accent, cursor: 'pointer', marginTop: 2 }} />
          <span>
            <span style={{ display: 'block', color: WIZ.text, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600 }}>Afficher mon club dans {DIRECTORY_NAME}</span>
            <span style={{ display: 'block', color: WIZ.mute, fontFamily: th.fontUI, fontSize: 12.5, marginTop: 3 }}>
              Décoché, votre club reste accessible par son adresse directe.
            </span>
          </span>
        </label>
        {!legalReady && (
          <div style={{
            background: WIZ.card, border: `1px solid ${WIZ.line}`, borderRadius: 10,
            padding: '10px 13px', marginTop: 4,
            fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.5, color: WIZ.mute,
          }}>
            Cocher cette case ne suffit pas encore : vos informations légales sont incomplètes, et
            l’annuaire les exige. Vous pourrez les compléter juste après.
          </div>
        )}
        <div style={{ marginTop: 22 }}>
          <button type="button" onClick={launch} disabled={busy} style={{
            background: accent, color: inkOn(accent), border: 'none', borderRadius: 13,
            padding: '13px 28px', fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 800,
            cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
          }}>
            {busy ? 'Mise en ligne…' : 'Mettre mon club en ligne 🎉'}
          </button>
        </div>
      </div>
    );
  }

  // ---- Final festif ----
  const courtsTotal = preview.sports.reduce((n, s) => n + s.courtCount, 0);
  return (
    <div style={{ textAlign: 'center', padding: '30px 0 10px' }}>
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          @keyframes ob-fall {
            from { transform: translateY(-8vh) rotate(0deg); opacity: 1; }
            to   { transform: translateY(85vh) rotate(340deg); opacity: 0; }
          }
          .ob-confetti { animation-name: ob-fall; animation-timing-function: linear; animation-iteration-count: 1; animation-fill-mode: both; }
        }
        @media (prefers-reduced-motion: reduce) { .ob-confetti { display: none; } }
      `}</style>
      <div aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        {CONFETTI.map((c, i) => (
          <span key={i} className="ob-confetti" style={{
            position: 'absolute', top: 0, left: `${c.left}%`,
            width: c.round ? 7 : 8, height: c.round ? 7 : 14,
            borderRadius: c.round ? '50%' : 2, background: c.color,
            animationDelay: `${c.delay}s`, animationDuration: `${c.duration}s`,
          }} />
        ))}
      </div>

      <div style={{ color: WIZ.mute, fontFamily: th.fontUI, fontSize: 11, letterSpacing: 3, textTransform: 'uppercase', fontWeight: 700, marginBottom: 10 }}>
        Félicitations 🎉
      </div>
      <div style={{ color: WIZ.text, fontFamily: th.fontDisplay, fontSize: 38, fontWeight: 600, lineHeight: 1.1 }}>
        {club.name}<br />est <em style={{ color: accent }}>en ligne.</em>
      </div>

      <div style={{ marginTop: 18, display: 'inline-flex', alignItems: 'center', gap: 10, background: WIZ.card, border: `1px solid ${WIZ.line}`, borderRadius: 24, padding: '9px 18px' }}>
        <span style={{ color: accent, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}>{club.slug}.{SITE_DOMAIN}</span>
        <button type="button" onClick={copy} style={{ background: 'transparent', border: 'none', borderLeft: `1px solid ${WIZ.line}`, paddingLeft: 10, color: WIZ.mute, fontFamily: th.fontUI, fontSize: 12, cursor: 'pointer' }}>
          <span aria-live="polite">{copied ? 'Copié ✓' : '📋 Copier'}</span>
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginTop: 16 }}>
        <span style={{ background: `${accent}20`, color: accent, borderRadius: 16, padding: '4px 12px', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700 }}>✓ Identité</span>
        {preview.sports.map((s) => (
          <span key={s.key} style={{ background: `${accent}20`, color: accent, borderRadius: 16, padding: '4px 12px', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700 }}>
            {s.courtCount > 0 ? `✓ ${s.name} · ${s.courtCount} ${pluralNoun(s.noun, s.courtCount)}` : `✓ ${s.name}`}
          </span>
        ))}
        {courtsTotal === 0 && (
          <span style={{ background: WIZ.card, color: WIZ.mute, borderRadius: 16, padding: '4px 12px', fontFamily: th.fontUI, fontSize: 11.5 }}>Terrains · plus tard</span>
        )}
        {club.stripeAccountStatus !== 'ACTIVE' && (
          <span style={{ background: WIZ.card, color: WIZ.mute, borderRadius: 16, padding: '4px 12px', fontFamily: th.fontUI, fontSize: 11.5 }}>Paiement en ligne · plus tard</span>
        )}
      </div>

      {/* Le club EST joignable à son adresse — d'où « en ligne » plus haut — mais il n'est pas
          référencé. Le dire ici, au moment des confettis, est le seul endroit où le gérant lit
          encore ; le bandeau de /admin ne rattrape que ceux qui y retournent. */}
      {!legalReady && (
        <div style={{
          background: WIZ.card, border: `1px solid ${WIZ.line}`, borderRadius: 14,
          padding: '14px 18px', margin: '20px auto 0', maxWidth: 520, textAlign: 'left',
          fontFamily: th.fontUI, fontSize: 13, lineHeight: 1.55, color: WIZ.mute,
        }}>
          <strong style={{ color: WIZ.text, fontWeight: 700 }}>Il reste une chose.</strong>{' '}
          Vos informations légales — raison sociale, forme juridique, directeur de la
          publication… — ne sont pas complètes. Tant qu’elles manquent, votre club n’apparaît ni
          dans {DIRECTORY_NAME} ni dans {TOURNAMENT_CALENDAR}, et l’encaissement en ligne reste
          fermé.
          <a href="/admin/pages" style={{ display: 'inline-block', marginTop: 8, color: accent, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>
            Compléter mes informations légales →
          </a>
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 24 }}>
        {/* ⚠️ `<a>` volontaire, pas `<Link>` : on sort d'une configuration qui vient de changer
            le club (nom, logo, accent, sports, terrains). Une navigation cliente rendrait le
            club-house avec l'état ClubProvider d'AVANT — il ne se refetch qu'au montage. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" style={{ background: accent, color: inkOn(accent), borderRadius: 13, padding: '12px 24px', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 800, textDecoration: 'none' }}>
          Découvrir mon club-house →
        </a>
        <a href="/admin" style={{ border: `1.5px solid ${WIZ.line}`, color: WIZ.text, borderRadius: 13, padding: '12px 24px', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, textDecoration: 'none' }}>
          Aller à l’espace de gestion
        </a>
      </div>

      <p style={{ margin: '18px auto 0', maxWidth: 520, color: WIZ.mute, fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.55 }}>
        Invitez votre équipe : nommez des admins ou du staff depuis la page Membres. Le staff gère
        le quotidien (planning, caisse) mais ne voit {SELF_HOSTED ? 'pas' : 'ni les frais Palova ni'} ce guide.
      </p>

      <div style={{ marginTop: 30, display: 'flex', justifyContent: 'center', opacity: 0.95 }}>
        <LivePhonePreview preview={preview} />
      </div>
    </div>
  );
}
