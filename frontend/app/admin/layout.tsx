'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useAuth, logout } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { api, assetUrl } from '@/lib/api';
import { SELF_HOSTED } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, NAV_TINTS, inkOn, tintInk } from '@/lib/theme/theme';
import { ThemeToggle } from '@/components/ui/atoms';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { Icon, type IconName } from '@/components/ui/Icon';
import { AdminRoleContext, isClubAdmin, isClubOwner, type ClubStaffRole } from '@/lib/admin/adminRole';
import { CgvSaasGate } from '@/components/admin/CgvSaasGate';
import { lockScroll, unlockScroll } from '@/lib/scrollLock';

// Permet à une page (ex. Planning) de replier la barre latérale et d'élargir le contenu.
export const AdminChromeContext = createContext<{ collapsed: boolean; setCollapsed: (v: boolean) => void }>({
  collapsed: false,
  setCollapsed: () => {},
});
export function useAdminChrome() { return useContext(AdminChromeContext); }

// Préférence persistante de repli de la sidebar (survit à la navigation et au rechargement).
const SIDEBAR_KEY = 'palova:admin-sidebar';
// Sections du menu repliées (liste de titres), persistée comme le repli global.
const SECTIONS_KEY = 'palova:admin-sidebar-sections';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { slug, club } = useClub();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [role, setRole] = useState<ClubStaffRole | null>(null);
  // Pas de mismatch d'hydration : le premier rendu est « Chargement… », indépendant de cette valeur.
  const [desktopCollapsed, setCollapsedState] = useState(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem(SIDEBAR_KEY);
    if (saved === 'collapsed') return true;
    if (saved === 'open') return false;
    return false;
  });
  const [isMobile, setIsMobile] = useState(false);
  const [mobilePath, setMobilePath] = useState<string | null>(null);
  const mobileOpen = mobilePath === pathname;
  const setMobileOpen = useCallback((open: boolean) => setMobilePath(open ? pathname : null), [pathname]);
  const asideRef = useRef<HTMLElement>(null);
  const collapsed = isMobile ? !mobileOpen : desktopCollapsed;
  const setCollapsed = useCallback((v: boolean) => {
    if (isMobile) { setMobileOpen(!v); return; }
    setCollapsedState(v);
    try { window.localStorage.setItem(SIDEBAR_KEY, v ? 'collapsed' : 'open'); } catch { /* stockage indisponible : préférence non persistée */ }
  }, [isMobile, setMobileOpen]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const update = () => { setIsMobile(media.matches); setMobilePath(null); };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!isMobile || !mobileOpen || !allowed || !asideRef.current) return;
    const aside = asideRef.current;
    const opener = document.activeElement as HTMLElement | null;
    lockScroll();
    aside.querySelector<HTMLButtonElement>('button[aria-label="Masquer le menu"]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setMobileOpen(false); return; }
      if (event.key !== 'Tab') return;
      const items = Array.from(aside.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]'))
        .filter((el) => el.getClientRects().length > 0);
      const first = items[0]; const last = items[items.length - 1];
      if (!first) { event.preventDefault(); aside.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !aside.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !aside.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      unlockScroll();
      if (opener?.isConnected) opener.focus();
    };
  }, [isMobile, mobileOpen, allowed, pathname, setMobileOpen]);

  // Sections repliées (par titre). Tout déplié par défaut ; choix mémorisé en localStorage.
  const [collapsedSections, setCollapsedSectionsState] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(SECTIONS_KEY);
      if (raw) return JSON.parse(raw) as string[];
    } catch { /* stockage indisponible : pas de préférence */ }
    return [];
  });
  const setCollapsedSections = useCallback((next: string[]) => {
    setCollapsedSectionsState(next);
    try { window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* non persisté */ }
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!token) { router.replace('/login'); return; }
    // Le back-office n'existe que sur un hôte club (sous-domaine). Sur l'hôte plateforme,
    // `slug` est null et le club ne se chargera JAMAIS → sans ça, la garde ci-dessous
    // resterait figée sur « Chargement… » indéfiniment. On renvoie donc à l'accueil.
    if (slug === null) { router.replace('/'); return; }
    if (!club) return; // attend le fetch du club (host)
    api.getMyClubs(token)
      .then((cs) => {
        const mine = cs.find((c) => c.clubId === club.id);
        setAllowed(!!mine);
        setRole(mine?.role ?? null);
      })
      .catch(() => { setAllowed(false); setRole(null); });
  }, [ready, token, slug, club, router]);

  useEffect(() => { if (allowed === false) router.replace('/'); }, [allowed, router]);

  // Badge de compteur sur « Signalements » — ADMIN+ seulement, même garde que la visibilité du
  // lien (le staff n'a jamais accès à la route). Messages signalés seulement : depuis le
  // 2026-09-22, les joueurs règlent seuls un désaccord de score, le club n'arbitre plus.
  const [openReportCount, setOpenReportCount] = useState(0);
  useEffect(() => {
    if (!token || !club?.id || !isClubAdmin(role)) return;
    api.adminListReports(club.id, token, 'OPEN').then((r) => setOpenReportCount(r.items.length)).catch(() => {});
  }, [token, club?.id, role]);
  const arbitrageCount = openReportCount;

  // Filet anti-blocage : la garde ci-dessous peut rester en attente (session périmée,
  // requête réseau qui pend, état client corrompu…). On ne laisse JAMAIS un « Chargement… »
  // infini : au bout de 12 s, l'écran devient actionnable (recharger / se reconnecter).
  const blocked = !ready || !token || !club || allowed !== true;
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!blocked) { setStalled(false); return; }
    const t = setTimeout(() => setStalled(true), 12000);
    return () => clearTimeout(t);
  }, [blocked]);

  if (blocked) {
    const btn = {
      padding: '9px 16px', borderRadius: 10, cursor: 'pointer', fontFamily: th.fontUI,
      fontSize: 14, fontWeight: 600, border: `1px solid ${th.line}`,
    } as const;
    return (
      <div style={{ minHeight: '100vh', background: th.bg, color: th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>
        {stalled ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center', padding: 24 }}>
            <span style={{ color: th.text }}>Le chargement prend trop de temps.</span>
            <span style={{ fontSize: 13 }}>Rechargez la page ; si le problème persiste, reconnectez-vous.</span>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" onClick={() => window.location.reload()} style={{ ...btn, background: th.accent, color: th.onAccent, borderColor: th.accent }}>Recharger</button>
              <button type="button" onClick={() => logout()} style={{ ...btn, background: 'transparent', color: th.text }}>Se reconnecter</button>
            </div>
          </div>
        ) : 'Chargement…'}
      </div>
    );
  }

  // Le wizard d'onboarding est plein écran : pas de chrome admin (la garde ci-dessus s'applique déjà).
  // Il déroule la configuration du club (identité, terrains, règles) : réservé aux admins, même
  // gate que le guide de démarrage (onboarding-status, requireClubMember('ADMIN')).
  if (pathname === '/admin/onboarding') {
    if (!isClubAdmin(role)) {
      return (
        <div style={{ minHeight: '100vh', background: th.bg, color: th.textMute, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, padding: 24, textAlign: 'center' }}>
          Cette page est réservée aux administrateurs du club.
        </div>
      );
    }
    // Même garde CGV-SaaS que le chrome principal (ligne ~339) : un gérant créé via le chemin
    // superadmin n'a jamais accepté les CGV — sans ce wrapper, filer droit sur /admin/onboarding
    // (lien direct du wizard/StartChecklist) contournait entièrement la modale bloquante.
    return (
      <AdminRoleContext.Provider value={role}>
        <CgvSaasGate role={role} clubId={club.id} token={token ?? ''}>{children}</CgvSaasGate>
      </AdminRoleContext.Provider>
    );
  }

  // La table de marque ET le cockpit de tableaux sont plein écran (même logique que
  // l'onboarding ci-dessus) : chacun gère son propre header/scroll (`minHeight: '100vh'`), pas
  // question de les comprimer dans le `<main>` à côté de la sidebar de 244px — outils de bord
  // de terrain. ⚠️ `tableaux` a été ajouté le 2026-09-20 : il manquait, donc le staff lisait le
  // même cockpit que le J/A amputé de 244px, alors qu'un tableau en arbre a autant de colonnes
  // que de tours et que chaque pixel perdu est un nom de binôme tronqué. Le J/A l'avait plein
  // écran, le staff non : même geste, deux affichages.
  // Pas de gate `isClubAdmin` ici (contrairement à l'onboarding) : le staff a accès à
  // /admin/tournaments sans restriction, donc à ces deux surfaces aussi.
  if (/^\/admin\/tournaments\/[^/]+\/(table|tableaux)$/.test(pathname)) {
    return (
      <AdminRoleContext.Provider value={role}>
        <CgvSaasGate role={role} clubId={club.id} token={token ?? ''}>{children}</CgvSaasGate>
      </AdminRoleContext.Provider>
    );
  }

  // Menu groupé en familles : chaque entrée garde sa page (rien de fusionné), mais les
  // sections rendent les 18 liens scannables. Icônes dé-dupliquées (plus de doublon).
  type NavItem = { href: string; label: string; icon: IconName; badge?: number };
  const cashWorkspaceEnabled = Object.values(club.cashUi ?? {}).some(Boolean);
  // Une couleur par famille (palette du thème) — appliquée à la pastille + au titre de section.
  const sections: { title?: string; color?: string; items: NavItem[] }[] = [
    { items: [
      { href: '/admin', label: 'Tableau de bord', icon: 'grid' },
    ] },
    // Les nouveaux écrans partagent une seule entrée, puis les trois onglets de caisse.
    { title: 'Au quotidien', color: NAV_TINTS.quotidien, items: [
      { href: '/admin/planning',     label: 'Planning',          icon: 'calendar' },
      { href: '/admin/demandes',     label: 'Listes d’attente',  icon: 'clock' },
      { href: '/admin/encaissement', label: 'Caisse',            icon: 'euro' },
      ...(!cashWorkspaceEnabled ? [{ href: '/admin/caisse', label: 'Ventes & journée', icon: 'card' } as NavItem] : []),
      // Réservé aux admins : la page /admin/moderation répond 403 au staff (requireClubMember('ADMIN')).
      ...(isClubAdmin(role)
        ? [{ href: '/admin/moderation', label: 'Signalements', icon: 'flag', badge: arbitrageCount } as NavItem]
        : []),
    ] },
    // « Matchs » a rejoint « Signalements » en onglet le 2026-08-04 (même file d'arbitrage).
    { title: 'Animations & jeu', color: NAV_TINTS.jeu, items: [
      { href: '/admin/tournaments', label: 'Tournois', icon: 'trophy' },
      { href: '/admin/events',      label: 'Animations',   icon: 'bolt' },
    ] },
    // Regroupements du 2026-08-04 : « Annonces » et « Partenaires » sont devenues des onglets de
    // « Page club » (elles composent la même page publique), « Emails » un onglet de
    // « Communication » (ex-« Messages »). Les anciennes routes survivent en redirection.
    { title: 'Communauté', color: NAV_TINTS.communaute, items: [
      { href: '/admin/members',   label: 'Membres',       icon: 'users' },
      { href: '/admin/club',      label: 'Page club',     icon: 'home' },
      { href: '/admin/broadcast', label: 'Communication', icon: 'mail' },
    ] },
    { title: 'Finances', color: NAV_TINTS.finances, items: [
      // « Paiement en ligne » (/admin/payments) : masquée du 2026-07-13 au 2026-08-04, REMISE en
      // navigation. Réservée au gérant, comme la page et les routes /stripe/* (OWNER).
      ...(isClubOwner(role) ? [{ href: '/admin/payments', label: 'Paiement en ligne', icon: 'lock' } as NavItem] : []),
      // Réservées aux admins : entrées de structure/pilotage, pas le comptoir du quotidien.
      ...(isClubAdmin(role)
        // « Promotions » a rejoint « Offres & tarifs » en onglet le 2026-08-04 (l'ancienne
        // route /admin/promotions survit en redirection).
        ? [{ href: '/admin/comptabilite', label: 'Comptabilité',    icon: 'chart' } as NavItem,
           { href: '/admin/packages',     label: 'Offres & tarifs', icon: 'card' } as NavItem]
        : []),
      // Réservé aux admins : « Frais Palova » (/admin/billing, relevé des frais de réservation en
      // ligne) répond 403 au staff (requireClubMember('ADMIN')).
      // Absente d'une installation tierce : ces frais n'y existent pas (backend `platformFee.ts`).
      ...(isClubAdmin(role) && !SELF_HOSTED
        ? [{ href: '/admin/billing', label: 'Frais Palova', icon: 'wallet' } as NavItem]
        : []),
    ] },
    { title: 'Configuration', color: NAV_TINTS.configuration, items: [
      // Réservées aux admins : réglages/structure du club, pas d'usage quotidien pour le staff.
      ...(isClubAdmin(role)
        ? [{ href: '/admin/courts',   label: 'Ressources',         icon: 'indoor' } as NavItem,
           { href: '/admin/pages',    label: 'Contenu & mentions', icon: 'info' } as NavItem,
           { href: '/admin/settings', label: 'Réglages',           icon: 'settings' } as NavItem]
        : []),
      // Réservé au gérant (il y confie le compte de ses portes), et seulement où c'est ouvert.
      ...(isClubOwner(role) && club.accessControl
        ? [{ href: '/admin/access', label: 'Code de porte', icon: 'lock' } as NavItem]
        : []),
    ] },
    // Sans titre, visible de tout le staff (pas de gate rôle) : le comptoir croise le bug en premier.
    { items: [
      { href: '/admin/support', label: 'Support', icon: 'mail' },
    ] },
  ];

  // Une section sans items (ex. Configuration pour un STAFF) ne doit pas afficher son titre seul.
  const visibleSections = sections.filter((s) => s.items.length > 0);

  // Repli des sections : liste des titres repliables, état « tout replié », bascules.
  const titledSections = visibleSections.map((s) => s.title).filter((t): t is string => !!t);
  const allCollapsed = titledSections.length > 0 && titledSections.every((t) => collapsedSections.includes(t));
  const toggleSection = (title: string) =>
    setCollapsedSections(
      collapsedSections.includes(title)
        ? collapsedSections.filter((t) => t !== title)
        : [...collapsedSections, title],
    );
  const toggleAll = () => setCollapsedSections(allCollapsed ? [] : titledSections);

  const sectionHeaderStyle = {
    fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0.6,
    textTransform: 'uppercase' as const, color: th.textFaint, padding: 'clamp(1px, 1vh - 7px, 6px) 10px',
  };

  const sidebar = !collapsed && (
      // La gouttière symétrique de la page ne doit pas décaler le menu hors du bord de l'écran.
      <aside ref={asideRef} role={isMobile ? 'dialog' : undefined} aria-modal={isMobile ? true : undefined}
        aria-label="Navigation du club" tabIndex={-1} style={{
        position: isMobile ? 'fixed' : 'sticky', top: 0, left: isMobile ? 'calc((100% - 100vw) / 2)' : 0, zIndex: isMobile ? 91 : undefined,
        alignSelf: 'flex-start', height: isMobile ? '100dvh' : '100vh',
        width: isMobile ? 'min(304px, calc(100vw - 40px))' : 244, flexShrink: 0, boxSizing: 'border-box',
        background: th.bgElev, color: th.text, fontFamily: th.fontUI, borderRight: `1px solid ${th.line}`,
        display: 'flex', flexDirection: 'column', padding: 'clamp(8px, 2.4vh - 11.2px, 20px) 14px',
      }}>
        {/* marque + identité club */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 8px 6px' }}>
          {/* Juste le logo (ou une pastille initiale à défaut) — le nom en toutes lettres ne
              tenait de toute façon pas dans les 244px de la sidebar ; title = nom complet au survol. */}
          {club.logoUrl
            ? <span title={club.name} style={{ width: 34, height: 34, borderRadius: 9, flexShrink: 0, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <img src={assetUrl(club.logoUrl) ?? undefined} alt={club.name} style={{ width: 28, height: 28, objectFit: 'contain' }} />
              </span>
            : (
              <span role="img" aria-label={club.name} title={club.name} style={{
                width: 34, height: 34, borderRadius: 9, flexShrink: 0,
                background: club.accentColor || th.accent, color: inkOn(club.accentColor || th.accent),
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: th.fontUI, fontWeight: 700, fontSize: 15,
              }}>{club.name.trim().charAt(0).toUpperCase() || 'P'}</span>
            )}
          <span style={{ flex: 1 }} />
          {/* Note : si l'app PWA du club est installée ET que la « gestion des liens » du
              navigateur est activée pour elle, ce clic peut rouvrir la fenêtre app plutôt
              qu'un onglet — réglage propre à chaque navigateur/poste (chrome://apps,
              edge://apps), pas quelque chose que le site puisse contourner (window.open()
              est intercepté de la même façon qu'un <a target="_blank">). */}
          <a href="/" target="_blank" rel="noreferrer" aria-label="Voir le Club-house" title="Voir le Club-house (nouvel onglet)" style={{
            flexShrink: 0, width: 28, height: 28, borderRadius: 8,
            background: 'transparent', border: `1px solid ${th.line}`, color: th.textMute,
            display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none',
          }}>
            <Icon name="eye" size={15} color={th.textMute} />
          </a>
          <button type="button" aria-label="Masquer le menu" title="Masquer le menu" onClick={() => setCollapsed(true)} style={{
            marginLeft: 'auto', flexShrink: 0, width: isMobile ? 44 : 28, height: isMobile ? 44 : 28, borderRadius: 8, cursor: 'pointer',
            background: 'transparent', border: `1px solid ${th.line}`, color: th.textMute,
            fontSize: 14, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>⟨</button>
        </div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 1, overflowY: 'auto', marginTop: 'clamp(2px, 1.6vh - 10.8px, 10px)' }}>
          <button type="button" onClick={toggleAll} title={allCollapsed ? 'Tout déplier' : 'Tout replier'} style={{
            alignSelf: 'flex-end', background: 'transparent', border: 'none', cursor: 'pointer',
            color: th.textFaint, fontFamily: th.fontUI, fontSize: 11, padding: '0 8px 4px',
          }}>{allCollapsed ? 'Tout déplier' : 'Tout replier'}</button>
          {visibleSections.map((sec, i) => {
            const isCollapsed = sec.title ? collapsedSections.includes(sec.title) : false;
            return (
              <div key={sec.title ?? `untitled-${i}`} role="group" aria-label={sec.title} style={{ display: 'contents' }}>
                {sec.title && (
                  <button type="button" onClick={() => toggleSection(sec.title!)} aria-expanded={!isCollapsed}
                    title={isCollapsed ? `Déplier ${sec.title}` : `Replier ${sec.title}`}
                    style={{
                      ...sectionHeaderStyle, marginTop: i === 0 ? 0 : 'clamp(2px, 2vh - 14px, 12px)',
                      display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                      background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
                    }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: sec.color, flexShrink: 0 }} />
                    {/* Titre teinté : assombri en mode clair (lisible), couleur d'origine en sombre. */}
                    <span style={{ color: tintInk(th.mode, sec.color!), fontWeight: 700, flex: 1 }}>{sec.title}</span>
                    <Icon name="chevR" size={13} color={th.textFaint} style={{ transform: isCollapsed ? 'none' : 'rotate(90deg)', transition: 'transform .15s' }} />
                  </button>
                )}
                {!isCollapsed && sec.items.map((l) => {
                  const active = pathname === l.href || (cashWorkspaceEnabled && l.href === '/admin/encaissement'
                    && /^\/admin\/(encaissement|ventes|journee|caisse)(\/|$)/.test(pathname));
                  return (
                    <Link key={l.href} href={l.href} onClick={() => { if (isMobile) setMobileOpen(false); }} aria-current={active ? 'page' : undefined} style={{
                      minHeight: isMobile ? 44 : undefined, boxSizing: 'border-box',
                      display: 'flex', alignItems: 'center', gap: 11, padding: 'clamp(1px, 1.6vh - 11.8px, 9px) 12px', borderRadius: 11, textDecoration: 'none',
                      fontFamily: th.fontUI, fontSize: 14, fontWeight: active ? 700 : 500,
                      background: active ? th.surface2 : 'transparent',
                      color: active ? th.text : th.textMute,
                    }}>
                      <Icon name={l.icon} size={18} color={active ? th.accentInk : th.textMute} />
                      <span style={{ flex: 1 }}>{l.label}</span>
                      {!!l.badge && (
                        <span style={{
                          minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                          background: ACCENTS.coral, color: '#fff', fontFamily: th.fontUI, fontSize: 11, fontWeight: 700,
                          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        }}>{l.badge > 99 ? '99+' : l.badge}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 8, paddingTop: 'clamp(6px, 2vh - 10px, 16px)', borderTop: `1px solid ${th.line}` }}>
          <ThemeToggle />
          <ProfileMenu direction="up" align="left" />
        </div>
      </aside>
  );

  return (
    <AdminRoleContext.Provider value={role}>
    <AdminChromeContext.Provider value={{ collapsed, setCollapsed }}>
    <div style={{ minHeight: '100vh', background: th.bg, color: th.text, fontFamily: th.fontUI, display: 'flex' }}>
      {isMobile && mobileOpen ? createPortal(<>
        <div aria-hidden onClick={() => setMobileOpen(false)} style={{ position: 'fixed', top: 0, bottom: 0, left: 'calc((100% - 100vw) / 2)', width: '100vw', background: 'rgba(0,0,0,.4)', zIndex: 90 }} />
        {sidebar}
      </>, document.body) : sidebar}

      <main inert={isMobile && mobileOpen} style={{ flex: 1, minWidth: 0, maxWidth: '100%', padding: isMobile ? '16px 16px 32px' : pathname === '/admin/demandes' ? 'clamp(8px, 2vw, 28px)' : collapsed ? '22px 30px 48px' : '28px 32px 48px' }}>
        {(collapsed || isMobile) && (
          // Bouton de réouverture explicite (libellé « Menu ») : en flux au-dessus du contenu
          // pour ne JAMAIS recouvrir le titre de page ; sticky pour rester accessible au scroll.
          <div style={{ position: 'sticky', top: 12, zIndex: 40, marginBottom: 16 }}>
            <button type="button" aria-label="Afficher le menu" aria-expanded={!collapsed} title="Afficher le menu" onClick={() => setCollapsed(false)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, padding: '0 16px 0 13px',
              borderRadius: 10, cursor: 'pointer', background: th.bgElev, border: `1px solid ${th.line}`, color: th.text,
              fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, lineHeight: 1,
              boxShadow: th.mode === 'daylight' ? '0 1px 3px rgba(0,0,0,0.08)' : '0 1px 3px rgba(0,0,0,0.45)',
            }}>
              <Icon name="menu" size={18} color={th.accentInk} />Menu
            </button>
          </div>
        )}
        <CgvSaasGate role={role} clubId={club.id} token={token ?? ''}>
          {children}
        </CgvSaasGate>
      </main>
    </div>
    </AdminChromeContext.Provider>
    </AdminRoleContext.Provider>
  );
}
