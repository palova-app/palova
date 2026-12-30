'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { api } from '@/lib/api';
import { SELF_HOSTED } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Logotype, ThemeToggle } from '@/components/ui/atoms';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { Icon, type IconName } from '@/components/ui/Icon';

// Préférence persistante de repli de la barre latérale, même mécanique que le back-office club
// (`palova:admin-sidebar`) — clé DISTINCTE : replier la plateforme ne doit pas replier un club.
const SIDEBAR_KEY = 'palova:superadmin-sidebar';

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { slug } = useClub();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [openReportCount, setOpenReportCount] = useState(0);
  // Pas de mismatch d'hydration : le premier rendu est « Chargement… », indépendant de cette valeur.
  const [collapsed, setCollapsedState] = useState(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem(SIDEBAR_KEY);
    if (saved === 'collapsed') return true;
    if (saved === 'open') return false;
    // Aucune préférence enregistrée : replié par défaut sur téléphone (petit écran),
    // où la sidebar de 244 px mangerait l'essentiel de la largeur.
    return window.matchMedia('(max-width: 768px)').matches;
  });
  const setCollapsed = useCallback((v: boolean) => {
    setCollapsedState(v);
    try { window.localStorage.setItem(SIDEBAR_KEY, v ? 'collapsed' : 'open'); } catch { /* stockage indisponible : préférence non persistée */ }
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (slug) { router.replace('/'); return; }        // pas de super-admin sur un host club
    // Après la connexion, retour à la page demandée (cf. `finishAuth`).
    if (!token) { router.replace(`/login?next=${encodeURIComponent(pathname)}`); return; }
    setProbeError(null);
    api.platformStats(token)                            // 403 ⇒ pas super-admin, le serveur tranche
      .then(() => setAllowed(true))
      .catch((err) => {
        // Une panne backend (500, réseau) n'est PAS un refus d'autorisation : la confondre
        // éjecte silencieusement un vrai super-admin vers l'accueil (audit superadmin §6.2).
        if ((err as Error & { status?: number }).status === 403) { setAllowed(false); return; }
        setProbeError('Impossible de vérifier les droits super-admin. Réessayez.');
      });
  }, [ready, token, slug, router, pathname]);

  useEffect(() => { if (allowed === false) router.replace('/'); }, [allowed, router]);

  useEffect(() => {
    if (allowed !== true || !token) return;
    api.platformListReports(token, 'OPEN').then((r) => setOpenReportCount(r.items.length)).catch(() => {});
  }, [allowed, token]);

  if (!ready || slug || !token || allowed !== true) {
    return (
      <div style={{ minHeight: '100vh', background: th.bg, color: probeError ? th.danger : th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>
        {probeError ?? 'Chargement…'}
      </div>
    );
  }

  type LinkItem = { href: string; label: string; icon: IconName; badge?: number };
  const links: LinkItem[] = [
    { href: '/superadmin',           label: 'Tableau de bord', icon: 'grid' },
    { href: '/superadmin/clubs',     label: 'Clubs',           icon: 'indoor' },
    { href: '/superadmin/stats',     label: 'Statistiques',    icon: 'chart' },
    // Nos lettres de prospection : sans objet (et sans envoi possible) sur une installation tierce.
    ...(SELF_HOSTED ? [] : [{ href: '/superadmin/prospection', label: 'Prospection', icon: 'send' } as LinkItem]),
    { href: '/superadmin/moderation', label: 'Modération',     icon: 'flag', badge: openReportCount },
    { href: '/superadmin/sports',    label: 'Sports',          icon: 'trophy' },
    { href: '/superadmin/classement-fft', label: 'Classement FFT', icon: 'cup' },
    { href: '/superadmin/clubs/new', label: 'Créer un club',   icon: 'bolt' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: th.bg, color: th.text, fontFamily: th.fontUI, display: 'flex' }}>
      {!collapsed && (
      <aside style={{
        position: 'sticky', top: 0, alignSelf: 'flex-start', height: '100vh',
        width: 244, flexShrink: 0, boxSizing: 'border-box',
        background: th.bgElev, borderRight: `1px solid ${th.line}`,
        display: 'flex', flexDirection: 'column', padding: '20px 14px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 8px 6px' }}>
          <Logotype size={22} />
          <button type="button" aria-label="Masquer le menu" title="Masquer le menu" onClick={() => setCollapsed(true)} style={{
            marginLeft: 'auto', flexShrink: 0, width: 28, height: 28, borderRadius: 8, cursor: 'pointer',
            background: 'transparent', border: `1px solid ${th.line}`, color: th.textMute,
            fontSize: 14, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>⟨</button>
        </div>
        <div style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textFaint, padding: '6px 10px 14px' }}>
          Plateforme
        </div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {links.map((l) => {
            // La fiche /superadmin/clubs/[id] allume « Clubs » ; /clubs/new son propre item.
            const active = pathname === l.href
              || (l.href !== '/superadmin' && l.href !== '/superadmin/clubs/new' && pathname.startsWith(l.href + '/'));
            return (
              <Link key={l.href} href={l.href} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10,
                textDecoration: 'none', fontSize: 14, fontWeight: 600,
                color: active ? th.onAccent : th.textMute, background: active ? th.accent : 'transparent',
              }}>
                <Icon name={l.icon} size={17} />
                <span style={{ flex: 1 }}>{l.label}</span>
                {!!l.badge && (
                  <span style={{
                    minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                    background: active ? th.onAccent : ACCENTS.coral, color: active ? th.accent : '#fff',
                    fontFamily: th.fontUI, fontSize: 11, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>{l.badge > 99 ? '99+' : l.badge}</span>
                )}
              </Link>
            );
          })}
        </nav>
        <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 8, paddingTop: 12 }}>
          <ThemeToggle />
          <ProfileMenu direction="up" align="left" />
        </div>
      </aside>
      )}
      {/* 1440 : la table des clubs porte 8 colonnes (dont 3 actions) et étouffait à 1100.
          Les écrans qui doivent rester étroits (créer un club, sports, modération) se
          contraignent eux-mêmes — ne pas rebrider ici. */}
      <main style={{ flex: 1, minWidth: 0, padding: collapsed ? '22px 30px' : '28px 32px', maxWidth: 1440 }}>
        {collapsed && (
          // Bouton de réouverture explicite (libellé « Menu ») : en flux au-dessus du contenu
          // pour ne JAMAIS recouvrir le titre de page ; sticky pour rester accessible au scroll.
          <div style={{ position: 'sticky', top: 12, zIndex: 40, marginBottom: 16 }}>
            <button type="button" aria-label="Afficher le menu" title="Afficher le menu" onClick={() => setCollapsed(false)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, padding: '0 16px 0 13px',
              borderRadius: 10, cursor: 'pointer', background: th.bgElev, border: `1px solid ${th.line}`, color: th.text,
              fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, lineHeight: 1,
              boxShadow: th.mode === 'daylight' ? '0 1px 3px rgba(0,0,0,0.08)' : '0 1px 3px rgba(0,0,0,0.45)',
            }}>
              <Icon name="menu" size={18} color={th.accentInk} />Menu
            </button>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
