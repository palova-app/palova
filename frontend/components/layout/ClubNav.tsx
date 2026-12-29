'use client';
import { useState, useEffect, useRef, type CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ClubDetail, ManagedClub, assetUrl, api } from '@/lib/api';
import { AGENDA_UPDATED_EVENT } from '@/lib/agenda/agendaRequests';
import { subscribeNotifications } from '@/lib/notifications/notificationsStream';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Theme } from '@/lib/theme/theme';
import { useAuth } from '@/lib/hooks/useAuth';
import { platformUrl } from '@/lib/access/clubUrl';
import { clubHref } from '@/lib/session/postAuth';
import { Logotype, LogoBall, ThemeToggle } from '@/components/ui/atoms';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { Icon, IconName } from '@/components/ui/Icon';
import { clubHasOpenMatchSport } from '@/lib/booking/sport';
import { isDemoClub } from '@/lib/access/demoClub';
import { showsPlatformDoors } from '@/lib/access/platformDoors';
import { buildAgendaList } from '@/lib/agenda/calendar';
import { effectiveScope, readScope } from '@/lib/agenda/agendaScope';
import { wideLogo } from '@/lib/club/clubLogos';

// Mélange deux couleurs #rrggbb (t = part de la seconde).
function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => { const x = h.replace('#', '').slice(0, 6); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) || 0); };
  const [ca, cb] = [p(a), p(b)];
  return '#' + ca.map((v, i) => Math.round(v * (1 - t) + cb[i] * t).toString(16).padStart(2, '0')).join('');
}

// Couleur du bandeau : l'accent du club à peine assombri (part `min` de nuit), et davantage
// seulement si le texte blanc n'y serait plus lisible (contraste < 4,5:1 — un accent citron
// ou cyan descend donc plus bas qu'un bleu).
function bandColor(accent: string, min: number): string {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  for (let t = min; t < 0.9; t += 0.04) {
    const c = mixHex(accent, '#0c1824', t);
    if (1.05 / (lum(c) + 0.05) >= 4.5) return c;
  }
  return mixHex(accent, '#0c1824', 0.9);
}

type Tab = { label: string; short?: string; href: string; icon: IconName; match: (p: string) => boolean; show: boolean };

// Compteurs informatifs : encre discrète sur ordinateur, point d'accent sur téléphone.
function CountBadge({ count, label, fontFamily, bg, fg = '#fff' }: { count: number; label: string; fontFamily: string; bg: string; fg?: string }) {
  // `cn-badge-info` : ces compteurs INFORMENT (parties à rejoindre, rendez-vous à venir), ils
  // ne demandent rien. Sur téléphone ils se réduisent à un point (cf. la feuille de ClubNav) ;
  // seuls les compteurs qui demandent une action — messages, notifications — gardent leur
  // chiffre rouge. Le nombre reste dans `aria-label` : le lecteur d'écran l'entend toujours.
  return (
    <span className="cn-badge cn-badge-info" aria-label={label} style={{ minWidth: 19, height: 19, padding: '0 5px', borderRadius: 6, background: bg, color: fg, fontSize: 10, fontWeight: 600, fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily, flexShrink: 0 }}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

// Barre de navigation club, présente sur toutes les pages d'un sous-domaine club.
// Figée en haut (position: sticky) : une carte flottante « verre dépoli » qui reste collée au
// sommet quand on scrolle, le contenu défile dessous. Rangée 1 : logo du club (repli marque
// Palova ‹) → accueil · identité club (titre) · thème/profil. Rangée 2 : onglets Club-house
// (accueil du club) / Réserver / Mon agenda / Parties / Activités (ou Connexion).
// Sur téléphone (≤600px, depuis le 2026-09-30) : l'en-tête n'est plus figé, il défile avec la
// page (logo · nom · messages, cloche, profil) ; les rubriques vivent dans une barre fixée en BAS
// d'écran, actif à l'accent sans aplat. Thème, Palova et Espace club passent dans le menu du profil.
export function ClubNav({ club }: { club: ClubDetail }) {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const pathname = usePathname();
  const [logoFailed, setLogoFailed] = useState(false);
  // Logotype horizontal du bandeau, choisi selon le thème courant (repli en cascade sur l'icône).
  const bannerLogo = wideLogo(club, th.mode);
  const showClubLogo = !!bannerLogo && !logoFailed;

  // Onglet Parties : nombre de parties À REJOINDRE (pastille accent, même langage que « À
  // venir » de l'agenda). ⚠️ Ne compte plus les messages non lus (2026-09-06) : un non-lu
  // s'allume désormais à un seul endroit, la pastille 💬 — /parties annonce ce qu'il annonce,
  // « à rejoindre ».
  const [openPartiesCount, setOpenPartiesCount] = useState(0);
  const showPartiesTab = ready && !!token && clubHasOpenMatchSport(club);
  useEffect(() => {
    if (!showPartiesTab || !token) { setOpenPartiesCount(0); return; }
    let alive = true;
    const refresh = () => {
      // « À rejoindre » : /parties est la surface de découverte, le badge compte donc ce qui est
      // effectivement rejoignable — ni les parties complètes, ni celles où l'on joue déjà
      // (celles-là vivent dans Mon agenda).
      api.getOpenMatches(club.slug, token)
        .then((list) => { if (alive) setOpenPartiesCount(list.filter((m) => !m.full && !m.viewerIsParticipant).length); })
        .catch(() => {});
    };
    refresh();
    const unsub = subscribeNotifications(token, refresh);
    return () => { alive = false; unsub(); };
  }, [showPartiesTab, token, club.slug, pathname]);

  // Compteur de messages non lus des TROIS familles (badge 💬 du header) — route /api/me/*
  // (pas de slug). Rafraîchi par la cloche SSE (nouvelle notification), la lecture locale d'un
  // DM (`palova:dm-unread`) ou d'un fil de partie (`palova:openmatch-unread`, cf.
  // MatchChatThread.markRead) et chaque navigation. Le groupe n'a pas d'événement dédié
  // (Task 8) : son décompte suit le rafraîchissement de navigation/cloche.
  const [inboxUnread, setInboxUnread] = useState(0);
  const showMessages = ready && !!token;
  useEffect(() => {
    if (!showMessages || !token) { setInboxUnread(0); return; }
    let alive = true;
    const refresh = () => api.getInboxUnread(token)
      .then((r) => { if (alive) setInboxUnread(r.count); }).catch(() => {});
    refresh();
    const unsub = subscribeNotifications(token, refresh);
    const onLocal = () => refresh();
    window.addEventListener('palova:dm-unread', onLocal);
    window.addEventListener('palova:openmatch-unread', onLocal);
    return () => {
      alive = false; unsub();
      window.removeEventListener('palova:dm-unread', onLocal);
      window.removeEventListener('palova:openmatch-unread', onLocal);
    };
  }, [showMessages, token, pathname]);

  // Raccourci « Espace club » dans l'en-tête : visible pour l'OWNER/ADMIN/STAFF du club courant
  // (rôle indifférent, cf. api.getMyClubs qui renvoie toute adhésion ClubMember) — lien direct
  // vers /admin. Pour les AUTRES clubs gérés (navigation cross-sous-domaine), même icône mais
  // vers le back-office de cet autre club (popover si plusieurs) — plus de doublon dans ProfileMenu.
  const [managed, setManaged] = useState<ManagedClub[]>([]);
  useEffect(() => {
    if (!ready || !token) { setManaged([]); return; }
    let alive = true;
    api.getMyClubs(token).then((list) => { if (alive) setManaged(list); }).catch(() => {});
    return () => { alive = false; };
  }, [ready, token, club.id]);
  const manages = managed.some((m) => m.clubId === club.id);
  const otherManaged = managed.filter((m) => m.clubId !== club.id);

  // Sur une démonstration, l'en-tête masque le raccourci BACK-OFFICE : le prospect doit lire le
  // site du club, pas la surface de gestion. Cf. `lib/access/demoClub.ts`.
  // ⚠️ L'icône Palova, elle, a été retirée puis REMISE le 2026-08-12 : le prospect arrive avec
  // un code d'invitation en cookie, la plateforme s'ouvre donc pour lui.
  // ⚠️ `/admin` reste atteignable en tapant l'adresse : c'est un retrait d'affichage, pas un
  // droit retiré — c'est comme ça qu'on montre le back-office pendant une démonstration.
  const demo = isDemoClub(club.slug);

  // Le club a-t-il gardé les portes vers `palova.fr` ? ⚠️ INDÉPENDANT de `demo` ci-dessus :
  // une démonstration garde son rond Palova (décision du 2026-08-12), et un vrai club peut le
  // retirer. Deux règles distinctes, jamais l'une déduite de l'autre.
  const doors = showsPlatformDoors(club);

  // Compteur « Mon agenda » À VENIR — identique au compteur de l'onglet « À venir » de la page :
  // réservations terrain + inscriptions tournois + events + cours, fusionnés par buildAgendaList
  // (annulés exclus). ⚠️ Il DOIT lire la même préférence de portée que la page, sinon la pastille
  // et le compteur d'onglet divergent (deux composants séparés : aucun test unitaire ne le verrait).
  // Calculé en effet (jamais au rendu → pas de mismatch d'hydration), rafraîchi à chaque navigation.
  // Les appels tournois/events/cours sont best-effort (badge dégradé si échec).
  const [upcomingCount, setUpcomingCount] = useState(0);
  const showResasTab = ready && !!token;
  const [agendaRevision, setAgendaRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setAgendaRevision(value => value + 1);
    window.addEventListener(AGENDA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(AGENDA_UPDATED_EVENT, refresh);
  }, []);
  const [showAllResas, setShowAllResas] = useState(true);
  // ⚠️ `effectiveScope`, jamais `readScope` nu : un club qui a fermé ses portes vers Palova
  // cloisonne l'agenda, et ce compteur doit rendre le MÊME nombre que la page (cf. le
  // commentaire du point de passage unique dans `lib/agenda/agendaScope.ts`).
  useEffect(() => { setShowAllResas(effectiveScope(readScope(club.id), club) === 'all'); }, [club, pathname]);
  useEffect(() => {
    if (!showResasTab || !token) { setUpcomingCount(0); return; }
    let alive = true;
    Promise.all([
      api.getMyReservations(token),
      api.getMyTournaments(token).catch(() => []),
      api.getMyEvents(token).catch(() => []),
      api.getMyLessons(token).catch(() => []),
    ]).then(([reservations, tournaments, events, lessons]) => {
      if (!alive) return;
      const fItems   = showAllResas ? reservations : reservations.filter((r) => r.resource.club.slug === club.slug);
      const fRegs    = showAllResas ? tournaments  : tournaments.filter((r) => r.tournament.club.slug === club.slug);
      const fEvts    = showAllResas ? events       : events.filter((e) => e.event.club.slug === club.slug);
      const fLessons = showAllResas ? lessons      : lessons.filter((l) => l.lesson.club.slug === club.slug);
      const upcoming = buildAgendaList(fItems, fRegs, fEvts, fLessons, new Date()).filter((i) => !i.past);
      setUpcomingCount(upcoming.length);
    }).catch(() => {});
    return () => { alive = false; };
  }, [showResasTab, token, club.slug, showAllResas, pathname, agendaRevision]);

  const tabs: Tab[] = [
    { label: 'Club-house', short: 'Club', href: '/', icon: 'home', match: (p) => p === '/' || p.startsWith('/club-house') || p.startsWith('/infos'), show: true },
    { label: 'Réserver', href: '/reserver', icon: 'calendar', match: (p) => p.startsWith('/reserver') || p.startsWith('/courts'), show: true },
    { label: 'Mon agenda', short: 'Agenda', href: '/me/reservations', icon: 'ticket', match: (p) => p === '/me/reservations' || p.startsWith('/me/reservations/'), show: ready && !!token },
    { label: 'Parties', href: '/parties', icon: 'users', match: (p) => p.startsWith('/parties'), show: ready && clubHasOpenMatchSport(club) },
    { label: 'Activités', href: '/events', icon: 'trophy', match: (p) => p.startsWith('/events') || p.startsWith('/tournois') || p.startsWith('/cours'), show: true },
    { label: 'Connexion', href: '/login', icon: 'user', match: (p) => p.startsWith('/login'), show: ready && !token },
  ];

  // Le « palet » : la pastille d'encre de l'onglet actif GLISSE d'un onglet à l'autre (ordinateur
  // seulement, masquée sur téléphone). Mesurée après rendu, re-mesurée au redimensionnement ; tant
  // qu'elle n'est pas posée (`has-puck` absent), l'onglet actif porte l'encre lui-même.
  const navRef = useRef<HTMLElement>(null);
  const [puck, setPuck] = useState<{ x: number; w: number } | null>(null);
  const [puckAnimated, setPuckAnimated] = useState(false);
  const activeHref = tabs.find((t) => t.show && t.match(pathname))?.href ?? null;
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const el = nav.querySelector<HTMLElement>('.cn-tab.is-active');
      if (!el || el.offsetWidth === 0) { setPuck(null); return; }
      setPuck({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(nav);
    nav.querySelectorAll('.cn-tab').forEach((t) => ro?.observe(t));
    const id = window.setTimeout(() => setPuckAnimated(true), 60);
    return () => { ro?.disconnect(); window.clearTimeout(id); };
  }, [activeHref, openPartiesCount, upcomingCount, ready, token]);

  // Au repos la carte se fond dans la page ; dès qu'on défile, elle se détache (ombre plus nette).
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Bandeau ordinateur : la couleur du club, assourdie (le jour : 45 % de gris-bleu, sans assombrir — un bleu
  // vif criait trop et assombri il pesait, 2026-12-04) — présente sans
  // crier. Le même mélange fonctionne pour un accent citron ou cyan : il en sort un vert ou un
  // pétrole profonds qui portent un texte blanc. Sur téléphone, la carte garde le fond clair
  // (feuille mobile plus bas) : ce bandeau n'existe qu'au-delà de 600 px.
  const night = th.mode === 'floodlit';
  const band = night ? bandColor(th.accent, 0.3) : bandColor(mixHex(th.accent, '#6b7f95', 0.45), 0);
  const bandTop = mixHex(band, '#ffffff', 0.07);
  const glassSolid = `${th.surface}fa`;
  const onBand = '#ffffff';
  const onBandMute = 'rgba(255,255,255,0.86)';
  const navShadow = night
    ? '0 1px 2px rgba(0,0,0,0.25), 0 10px 28px rgba(0,0,0,0.25)'
    : '0 1px 2px rgba(12,24,36,0.10), 0 10px 28px rgba(12,24,36,0.10)';
  const navShadowLifted = night
    ? '0 1px 2px rgba(0,0,0,0.30), 0 18px 44px rgba(0,0,0,0.40)'
    : '0 1px 2px rgba(12,24,36,0.12), 0 18px 44px rgba(12,24,36,0.20)';

  return (
    <div className="cn-root" style={{ position: 'sticky', top: 0, zIndex: 50, padding: 'calc(env(safe-area-inset-top, 0px) + 10px) 12px 0' }}>
      {/* Responsive : desktop = onglets en ligne (icône + libellé) ; téléphone (≤600px) = onglets
          en colonne, libellé court prioritaire toujours affiché, inactifs transparents. */}
      <style>{`
        .cn-lbl-short { display: none; }
        .cn-tabs { display: flex; align-items: stretch; }
        .cn-tab {
          color: ${th.text}; position: relative; z-index: 1; display: flex; align-items: center;
          justify-content: center; gap: 8px; flex: 1; white-space: nowrap; text-decoration: none;
          box-sizing: border-box; min-height: 44px; font-size: 14px; font-weight: 600;
        }
        .cn-tab > svg { flex-shrink: 0; }
        .cn-puck { display: none; }
        .cn-card { background: ${th.surface}; border: 1px solid ${th.text}14; }
        /* ── Ordinateur et tablette : le bandeau à la couleur du club. Onglets sans boîtes, l'onglet
           choisi est un voile clair qui glisse de l'un à l'autre. Hors téléphone uniquement.
           ⚠️ container-type seulement ici : sur téléphone il ferait de .cn-root le cadre de la
           barre FIXÉE du bas, qui ne collerait plus à l'écran. */
        @media (min-width:601px) {
          .cn-root { container-type: inline-size; container-name: cn; }
          .cn-card {
            background: linear-gradient(180deg, ${bandTop}, ${band}); border-color: ${band};
            box-shadow: ${navShadow}, inset 0 1px 0 rgba(255,255,255,0.08);
            transition: box-shadow .35s ease;
          }
          .cn-card.is-scrolled { box-shadow: ${navShadowLifted}, inset 0 1px 0 rgba(255,255,255,0.08); }
          .cn-title { color: ${onBand} !important; font-size: 18px !important; letter-spacing: -0.02em !important; }
          .cn-row1 .pl-logotype-word { color: ${onBand} !important; }
          .cn-tabs {
            position: relative; gap: 2px; margin-top: 8px; padding-top: 6px;
            border-top: 1px solid rgba(255,255,255,0.10);
          }
          .cn-tab {
            min-height: 36px; padding: 0 12px; border-radius: 9px; color: ${onBandMute};
            transition: color .25s ease, background .2s ease;
          }
          .cn-tab.is-active { color: ${onBand}; }
          .cn-tabs:not(.has-puck) .cn-tab.is-active { background: rgba(255,255,255,0.20); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.24); }
          .cn-puck {
            display: block; position: absolute; z-index: 0; top: 6px; bottom: 0; left: 0;
            border-radius: 10px; background: linear-gradient(180deg, rgba(255,255,255,0.24), rgba(255,255,255,0.16)); pointer-events: none;
            box-shadow: inset 0 0 0 1px rgba(255,255,255,0.26), 0 2px 8px rgba(12,24,36,0.18);
          }
          .cn-puck.is-animated { transition: transform .38s cubic-bezier(.3,1.2,.4,1), width .38s cubic-bezier(.3,1.2,.4,1); }
          .cn-tab .cn-badge-info { background: rgba(255,255,255,0.16) !important; color: ${onBand} !important; }
          /* Boutons d'action : icônes claires sur le bandeau, fond qui ne paraît qu'au survol. */
          .cn-actions { gap: 2px !important; }
          .cn-actions .pl-header-action {
            box-sizing: border-box; border: none !important; border-radius: 10px !important;
            background: transparent !important; transition: background .18s ease;
          }
          .cn-actions .pl-header-action:not(.cn-palova) svg [stroke] { stroke: rgba(255,255,255,0.9); }
          /* La balle Palova sur un disque blanc : bleue sur bleu, elle disparaissait. */
          .cn-actions .cn-palova { background: radial-gradient(circle, #fff 0 13px, transparent 13.5px) !important; }
          .cn-actions .pl-header-action[aria-expanded="true"] { background: rgba(255,255,255,0.14) !important; }
          .cn-actions .pl-profile-trigger {
            margin-left: 10px;
            box-shadow: 0 0 0 2px ${band}, 0 0 0 3.5px rgba(255,255,255,0.35) !important;
          }
          .cn-actions .pl-profile-trigger[aria-expanded="true"] {
            box-shadow: 0 0 0 2px ${band}, 0 0 0 3.5px ${onBand} !important;
          }
          .cn-actions .pl-unread-badge {
            top: 1px !important; right: 1px !important;
            box-shadow: 0 0 0 2px ${band}; font-variant-numeric: tabular-nums;
          }
          .cn-root .pl-header-action:focus-visible,
          .cn-root .pl-profile-trigger:focus-visible,
          .cn-root .cn-brand-link:focus-visible,
          .cn-root .cn-tab:focus-visible {
            outline: 2px solid ${onBand}; outline-offset: 2px;
          }
        }
        /* ── Grand écran : une seule ligne. Marque à gauche, onglets au centre, actions à droite. */
        @container cn (min-width: 1120px) {
          .cn-card { display: flex; align-items: center; gap: 20px; padding: 10px 12px 10px 18px !important; }
          .cn-row1 { display: contents !important; }
          .cn-title { order: 1; flex: 0 1 auto !important; max-width: 240px; }
          .cn-tabs { order: 2; flex: 0 0 auto; margin: 0 auto !important; padding-top: 0; border-top: none; }
          .cn-puck { top: 0; }
          .cn-tab { flex: 0 0 auto; }
          .cn-actions { order: 3; }
        }
        @media (hover:hover) and (min-width:601px) {
          .cn-tab:not(.is-active):hover { color: ${onBand}; background: rgba(255,255,255,0.10); }
          .cn-actions .pl-header-action:not(.cn-palova):hover { background: rgba(255,255,255,0.10) !important; }
        }
        @media (prefers-reduced-motion:reduce) {
          .cn-tab, .cn-actions .pl-header-action, .cn-puck, .cn-card { transition: none !important; }
        }
        @media (min-width:601px) and (max-width:800px) {
          .cn-tab { padding-inline: 7px !important; gap: 6px !important; }
          .cn-tab:has(.cn-lbl-short) .cn-lbl-full { display: none; }
          .cn-tab .cn-lbl-short { display: inline; }
        }
        /* Gestes réservés au téléphone, confiés au menu du profil (cf. ProfileMenu.mobileExtras). */
        .pm-mobile-only { display: none !important; }
        /* ── Téléphone (≤ 600 px) : un en-tête compact qui DÉFILE avec la page, et les rubriques
           dans une barre FIXÉE en bas, à portée du pouce (audit premium §3.1, 2026-09-30).
           ⚠️ Même DOM que sur ordinateur : seule cette feuille déplace les onglets. Aucune
           seconde liste de rubriques à tenir alignée — c'est la même, repositionnée.
           ⚠️ Une barre FIXÉE se cale sur l'ancêtre le plus proche qui porte un filtre, un flou
           d'arrière-plan ou une transformation, pas sur l'écran : la carte perd donc son verre
           sur téléphone (« backdrop-filter: none »), et sa position relative + z-index, qui
           enfermeraient la barre dans son contexte d'empilement — sous le contenu de la page.
           ⚠️ « --pl-bottom-nav » est posée ici et LUE par tout ce qui se fixe en bas d'écran
           (bannière des cookies, snackbars, barre d'enregistrement) pour remonter au-dessus. */
        @media (max-width:600px){
          :root { --pl-bottom-nav: calc(64px + env(safe-area-inset-bottom, 0px)); }
          body { padding-bottom: var(--pl-bottom-nav); }
          .cn-root { position: static !important; }
          .cn-card {
            position: static !important; z-index: auto !important;
            backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
            background: ${th.surface} !important;
            padding: 10px 12px !important; border-radius: 16px !important;
          }
          .cn-desk-only { display: none !important; }
          .pm-mobile-only { display: flex !important; }
          .pm-level-badge { display: none !important; }
          .cn-row1 { gap: 10px !important; }
          .cn-title { font-size: 16px !important; }
          .cn-actions .pl-profile-trigger { margin-left: 2px; }
          .cn-actions { gap: 6px !important; }
          .cn-tabs {
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 45;
            flex-wrap: nowrap !important; gap: 0 !important; margin: 0 !important;
            padding: 5px 6px calc(5px + env(safe-area-inset-bottom, 0px));
            background: ${glassSolid};
            backdrop-filter: blur(16px) saturate(140%); -webkit-backdrop-filter: blur(16px) saturate(140%);
            border-top: 1px solid ${th.line} !important;
            box-shadow: 0 -4px 24px rgba(0,0,0,0.035);
          }
          .cn-tab {
            flex-direction: column !important; gap: 3px !important; padding: 7px 2px 5px !important;
            border-radius: 12px !important; border: 1px solid transparent !important;
            background: transparent !important; transform: none !important;
          }
          .cn-tab.is-active { color: ${th.text} !important; }
          .cn-tab.is-active::after { display: none; }
          .cn-tab.is-active > svg { color: ${th.accentInk}; }
          /* L'onglet actif : un trait d'accent en haut, jamais un aplat plein — dans une barre du
             bas, un pavé coloré écrase les quatre voisins. */
          .cn-tab.is-active::before {
            content: ''; position: absolute; top: -5px; left: 30%; right: 30%; height: 3px;
            border-radius: 0 0 3px 3px; background: ${th.accent};
          }
          .cn-tab svg { width: 23px; height: 23px; }
          .cn-tab .cn-tab-label { font-size: 11px !important; letter-spacing: 0 !important; line-height: 1.1; }
          .cn-tab.is-active .cn-tab-label { font-weight: 700; }
          .cn-tab:has(.cn-lbl-short) .cn-lbl-full { display: none; }
          .cn-tab .cn-lbl-short { display: inline; }
          /* Compteur « pour info » : un simple point d'accent posé sur l'icône. */
          .cn-badge-info {
            position: absolute; top: 5px; left: calc(50% + 8px);
            min-width: 8px !important; width: 8px; height: 8px !important; padding: 0 !important;
            font-size: 0 !important; background: ${th.accent} !important;
            box-shadow: 0 0 0 2px ${glassSolid};
          }
          /* Logo du club : plafonné pour laisser la place au nom. */
          .cn-club-logo { height: 26px !important; max-width: 80px !important; }
          /* Repli marque (club sans logo) : on ne garde que la balle. */
          .cn-row1 .pl-logotype-word { display: none !important; }
        }
        @media (max-width:400px){
          .cn-actions > a, .cn-actions > button, .cn-actions > div > button, .cn-actions > div > a {
            width: 34px !important; height: 34px !important;
          }
          /* :not([style*="position: absolute"]) exclut le badge de non-lus de NotificationBell
             (span position:absolute en coin, même grappe div > button > span que l'avatar
             ProfileMenu) — sans lui la pastille 16x16 était écrasée à 34x34 et débordait sur
             la cloche. L'avatar (photo ou initiales) n'a jamais position:absolute. */
          .cn-actions > div > button > span:not([style*="position: absolute"]), .cn-actions > div > button > img {
            width: 34px !important; height: 34px !important;
          }
        }
      `}</style>

      {/* Polish : léger dégradé qui masque le contenu défilant dans la fine bande au-dessus de
          la carte (sous l'encoche). Invisible au repos (couleur = fond de page). */}
      <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 'calc(env(safe-area-inset-top, 0px) + 16px)', pointerEvents: 'none', background: `linear-gradient(to bottom, ${th.bg} 35%, transparent)` }} />

      <div className={`cn-card${scrolled ? ' is-scrolled' : ''}`} style={{
        position: 'relative',
        zIndex: 1,
        borderRadius: 18,
        padding: '8px 10px 8px 16px',
        overflow: 'visible',
      }}>
        {/* Rangée 1 : logo du club (repli marque Palova) → accueil · nom du club · actions */}
        <div className="cn-row1" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {showClubLogo ? (
            <Link href="/" className="cn-brand-link" style={{ display: 'inline-flex', flexShrink: 0, borderRadius: 6 }}>
              <img src={assetUrl(bannerLogo) ?? undefined} alt={`Logo ${club.name}`}
                onError={() => setLogoFailed(true)} className="cn-club-logo"
                style={{ height: 32, maxWidth: 160, width: 'auto', objectFit: 'contain', display: 'block' }} />
            </Link>
          ) : doors ? (
            <Logotype href={platformUrl('/')} size={22} />
          ) : null}
          <span className="cn-title" style={{ flex: 1, minWidth: 0, fontFamily: th.fontTitle, fontWeight: 600, fontSize: 19, color: th.text, letterSpacing: -0.45, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{club.name}</span>
          <div className="cn-actions" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {/* `cn-desk-only` : sur téléphone, les gestes occasionnels (jour/nuit, Palova, Espace
                club) quittent l'en-tête pour le menu du profil — il n'y reste que ce qui peut
                demander une action : messages, notifications, profil. */}
            <span className="cn-desk-only" style={{ display: 'contents' }}><ThemeToggle /></span>
            {/* Icône Palova : point d'entrée vers l'accueil Palova (clubs, parties, tournois), sur l'hôte
                plateforme — visible de TOUT visiteur (anonyme compris), aucune condition token.
                ⚠️ Elle a été RETIRÉE des démonstrations, puis REMISE le 2026-08-12 (décision
                d'Emil). Le motif d'alors — « elle mène au mur d'invitation de la plateforme » —
                ne tient pas : un prospect arrive par un lien `?c=<code>`, qui pose un cookie sur
                `.palova.fr` pour 90 jours. `palova.fr` s'ouvre donc pour lui d'un clic. Le
                raccourci back-office, lui, reste masqué sur une démo (voir plus bas). */}
            {doors && (
              <a href={platformUrl('/')} aria-label="Palova — où jouer : clubs, parties et tournois" title="Palova — où jouer : clubs, parties et tournois"
                className="cn-desk-only pl-header-action cn-palova"
                style={{ width: 38, height: 38, borderRadius: '50%', background: th.surface2,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', flexShrink: 0 }}>
                <LogoBall size={20} />
              </a>
            )}
            {showMessages && (
              // Icône Messages : même contour fin que la cloche, badge rouge pour les non-lus.
              <Link href="/me/messages" aria-label="Messages" title="Messages" className="pl-header-action"
                style={{ width: 38, height: 38, borderRadius: '50%', position: 'relative', background: th.surface2,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', flexShrink: 0 }}>
                <Icon name="chat" size={19} color={th.text} />
                {inboxUnread > 0 && (
                  <span className="pl-unread-badge" aria-label={`${inboxUnread} messages non lus`} style={{
                    position: 'absolute', top: 2, right: 2, minWidth: 16, height: 16, padding: '0 4px',
                    borderRadius: 8, background: th.danger, color: '#fff', fontSize: 10, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI,
                  }}>{inboxUnread > 99 ? '99+' : inboxUnread}</span>
                )}
              </Link>
            )}
            {demo ? null : manages ? (
              // Raccourci direct vers le back-office du club courant, même langage que l'icône Messages.
              // Nouvel onglet : on ne quitte pas la page club en cours (garde le contexte joueur ouvert).
              <Link href="/admin" target="_blank" rel="noopener noreferrer" aria-label="Espace club" title="Espace club"
                className="cn-desk-only pl-header-action"
                style={{ width: 38, height: 38, borderRadius: '50%', background: th.surface2,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', flexShrink: 0 }}>
                <Icon name="grid" size={19} color={th.text} />
              </Link>
            ) : (
              <span className="cn-desk-only" style={{ display: 'contents' }}><OtherClubsIcon th={th} clubs={otherManaged} /></span>
            )}
            <NotificationBell /><ProfileMenu mobileExtras={{ adminHref: !demo && manages ? '/admin' : null }} />
          </div>
        </div>

        {/* Rangée 2 : onglets (sur téléphone : icône + petit libellé en colonne ; passe à la ligne si besoin) */}
        <nav ref={navRef} aria-label="Navigation du club" className={`cn-tabs${puck ? ' has-puck' : ''}`}>
          {puck && (
            <span aria-hidden className={`cn-puck${puckAnimated ? ' is-animated' : ''}`}
              style={{ width: puck.w, transform: `translateX(${puck.x}px)` }} />
          )}
          {tabs.filter((t) => t.show).map((t) => {
            const active = t.match(pathname);
            return (
              <Link key={t.label} href={t.href} aria-current={active ? 'page' : undefined}
                aria-label={t.label} title={t.label}
                className={`cn-tab${active ? ' is-active' : ''}`}
                style={{ // `--pl-ring` : anneau de focus (règle .cn-tab:focus-visible de globals.css).
                         // Mise en page et graisses : feuille ci-dessus (piste ordinateur / barre du bas).
                         ...({ '--pl-ring': th.accent } as CSSProperties),
                         fontFamily: th.fontUI }}>
                {/* `currentColor` : l'icône suit la couleur de l'onglet, ce qui laisse la feuille
                    mobile la repeindre (onglet actif à l'accent, sans aplat). */}
                <Icon name={t.icon} size={18} stroke={1.8} />
                {/* Tous les libellés dans la même police UI, héritée du Link.
                    ⚠️ Ne pas y remettre `th.fontBrand` (Righteous) : elle n'existe qu'en graisse 400,
                    donc « Club-house » se lisait plus fin que ses quatre voisins en gras — et aucune
                    taille ne rattrape un écart de graisse. Righteous reste la police des kickers. */}
                <span className="cn-tab-label cn-lbl-full">{t.label}</span>
                {t.short && <span className="cn-tab-label cn-lbl-short">{t.short}</span>}
                {t.href === '/parties' && openPartiesCount > 0 && (
                  // Un non-lu s'allume à un seul endroit (la pastille 💬 du header) : cet onglet
                  // n'annonce plus que ce qu'il montre — des parties à rejoindre.
                  <CountBadge count={openPartiesCount} label={`${openPartiesCount} parties à rejoindre`} fontFamily={th.fontUI}
                    bg={`${th.text}10`} fg={th.textMute} />
                )}
                {t.href === '/me/reservations' && upcomingCount > 0 && (
                  // Le compteur informe sans concurrencer les alertes de la rangée supérieure.
                  <CountBadge count={upcomingCount} label={`${upcomingCount} à venir`} fontFamily={th.fontUI}
                    bg={`${th.text}10`} fg={th.textMute} />
                )}
              </Link>
            );
          })}
        </nav>

      </div>
    </div>
  );
}

// Icône « Espace club » pour les clubs gérés AUTRES que le club courant (navigation
// cross-sous-domaine, vraie ancre — pas de Link Next). Un seul autre club géré → lien direct ;
// plusieurs → popover listant chacun (même langage que le menu déroulant du profil).
// Ouvre systématiquement un nouvel onglet (target="_blank"), comme le lien du club courant.
function OtherClubsIcon({ th, clubs }: { th: Theme; clubs: ManagedClub[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (clubs.length === 0) return null;

  const iconBtnStyle: React.CSSProperties = {
    width: 38, height: 38, borderRadius: '50%', border: 'none', padding: 0, cursor: 'pointer',
    background: th.surface2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  };

  if (clubs.length === 1) {
    return (
      <a href={clubHref(clubs[0].slug, '/admin')} target="_blank" rel="noopener noreferrer" aria-label="Espace club" title="Espace club" className="pl-header-action" style={{ ...iconBtnStyle, textDecoration: 'none' }}>
        <Icon name="grid" size={19} color={th.text} />
      </a>
    );
  }

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button onClick={() => setOpen((o) => !o)} aria-label="Espace club" title="Espace club" className="pl-header-action" aria-haspopup="menu" aria-expanded={open} style={iconBtnStyle}>
        <Icon name="grid" size={19} color={th.text} />
      </button>
      {open && (
        <div role="menu" aria-label="Espace club" style={{
          position: 'absolute', top: 46, right: 0, minWidth: 220, zIndex: 60,
          background: th.surface, border: `1px solid ${th.line}`, borderRadius: 14, boxShadow: th.shadowSoft, overflow: 'hidden', padding: '6px 0',
        }}>
          {clubs.map((c) => (
            <a key={c.clubId} href={clubHref(c.slug, '/admin')} target="_blank" rel="noopener noreferrer" role="menuitem" style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', textDecoration: 'none',
              fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text,
            }}>
              <Icon name="grid" size={15} color={th.textMute} />Espace club — {c.name}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
