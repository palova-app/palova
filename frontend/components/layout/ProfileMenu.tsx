'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, assetUrl, MemberPackage, MyClubMembership, MyProfile, PlayerMembership, Subscription } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Theme } from '@/lib/theme/theme';
import { useAuth, logout } from '@/lib/hooks/useAuth';
import { useInstallPrompt } from '@/lib/hooks/useInstallPrompt';
import { useClub } from '@/lib/club/ClubProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { platformUrl } from '@/lib/access/clubUrl';
import { showsPlatformDoors } from '@/lib/access/platformDoors';
import { clubHref, goToClub, goToPlatform, platformHref } from '@/lib/session/postAuth';
import { ratingToLevel } from '@/lib/club/monPalova';
import { sportHasLevels } from '@/lib/level/level';
import { packageLabel, isUsable } from '@/lib/caisse/packages';
import { sportTag } from '@/lib/booking/sportBadge';
import { playerLabel } from '@/lib/names';
import { Icon, IconName } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { Chip } from '@/components/ui/atoms';
import { FavoriteStar } from '@/components/ui/FavoriteStar';
import { splitClubsForMenu } from '@/lib/club/myClubs';
import { InstallHelpDialog } from '@/components/install/InstallHelpDialog';

// Icône profil (header) + menu déroulant : identité, soldes prépayés du club courant,
// liens (page profil, clubs, superadmin), déconnexion. Le raccourci vers le back-office
// d'un club géré vit uniquement dans ClubNav (gear icon), jamais dans ce menu.
// L'édition du profil vit sur la page dédiée /me/profile.
// Ne s'affiche que connecté. `direction="up"` ouvre le panneau vers le haut (pieds de sidebar) ;
// `align="left"` l'aligne sur le bord gauche du bouton pour qu'il s'étende vers la droite
// (sidebar collée au bord gauche de l'écran, sinon le panneau sortirait de l'écran).
export function ProfileMenu({ direction = 'down', align = 'right', mobileExtras }: {
  direction?: 'down' | 'up'; align?: 'left' | 'right';
  /** Entrées que la barre du CLUB retire de son en-tête sur téléphone (≤ 600 px) et confie à ce
   *  menu : bascule jour/nuit et raccourci « Espace club ». Rendues avec la classe
   *  `pm-mobile-only`, que seule la feuille de `ClubNav` rend visible sous 600 px — ailleurs
   *  (et sur ordinateur) elles restent cachées, l'en-tête les porte déjà. */
  mobileExtras?: { adminHref?: string | null };
}) {
  const { th, mode, toggle: toggleTheme } = useTheme();
  const { token, ready } = useAuth();
  const { slug, club } = useClub();
  // Le club peut avoir coupé le classement par niveau. Sur l'hôte PLATEFORME il n'y a pas de
  // club et donc pas de réglage : le hook renvoie `true` et le niveau reste affiché — c'est le
  // niveau global du joueur, pas celui d'un club.
  const levelSystemEnabled = useLevelSystemEnabled();
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [level, setLevel] = useState<ReturnType<typeof ratingToLevel>>(null);
  // undefined = en cours de chargement ; null = pas membre du club courant (ou hôte plateforme).
  const [membership, setMembership] = useState<MyClubMembership | null | undefined>(undefined);
  const [packages, setPackages] = useState<MemberPackage[]>([]);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [isCoach, setIsCoach] = useState(false);
  const [isReferee, setIsReferee] = useState(false);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [myClubs, setMyClubs] = useState<PlayerMembership[]>([]);
  const [clubsExpanded, setClubsExpanded] = useState(false);
  const { state: installState, promptInstall } = useInstallPrompt();
  const [installHelp, setInstallHelp] = useState(false);

  // Identité chargée dès le montage : l'info-bulle de survol (« qui est connecté ? ») doit être
  // prête sans ouvrir le menu. Les données par club (clubs/membership/soldes) restent paresseuses.
  useEffect(() => {
    if (!token) return;
    let alive = true;
    api.getMyProfile(token).then((p) => { if (alive) setProfile(p); }).catch(() => {});
    return () => { alive = false; };
  }, [token]);

  // Niveau du SPORT FAVORI (pas systématiquement padel) — attend le profil (pour connaître
  // `preferredSport`) puis charge la note, comme la pastille sur l'avatar doit être visible sans
  // ouvrir le menu — c'est le seul endroit du site où le niveau reste visible partout (palova.fr
  // et club-house), maintenant que la grande carte « Mon niveau » de l'accueil a laissé place à
  // cette pastille discrète + la ligne « Progression » du menu. Sans préférence explicite, repli
  // sur le padel (seul sport à porter un niveau aujourd'hui) plutôt que de masquer un niveau qui
  // existe bel et bien.
  useEffect(() => {
    if (!token || !profile) return;
    // Club à niveau désactivé : on ne demande même pas la note (ce menu est monté sur TOUTES
    // les pages du club — un appel par page pour une valeur jamais affichée).
    if (!levelSystemEnabled) { setLevel(null); return; }
    const sportKey = profile.preferredSport?.key ?? 'padel';
    if (!sportHasLevels(sportKey)) { setLevel(null); return; }
    let alive = true;
    api.getMyRating(token, sportKey).then((r) => { if (alive) setLevel(ratingToLevel(r)); }).catch(() => {});
    return () => { alive = false; };
  }, [token, profile, levelSystemEnabled]);

  // Chargement paresseux à la première ouverture (échecs silencieux : section masquée).
  const toggle = () => {
    if (!open && !loaded && token) {
      setLoaded(true);
      if (slug) {
        api.getMyClubMembership(slug, token).then(setMembership).catch(() => setMembership(null));
        api.getMyClubPackages(slug, token).then(setPackages).catch(() => {});
        api.getMyClubSubscriptions(slug, token).then(setSubs).catch(() => {});
        api.getMyFacets(slug, token).then((r) => { setIsCoach(r.isCoach); setIsReferee(r.isReferee); setIsOrganizer(r.isOrganizer); }).catch(() => {});
      } else {
        setMembership(null);
      }
      // Clubs dont je suis membre joueur (tous hôtes confondus) — pour naviguer vers un club
      // depuis n'importe où, y compris l'hôte plateforme où aucun autre lien ne le permet.
      api.getMyMemberships(token).then(setMyClubs).catch(() => {});
    }
    setOpen(!open);
  };

  // Fermeture : clic extérieur ou Échap.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!ready || !token) return null;

  const isMember = membership !== undefined && membership !== null;
  const CLUBS_MENU_CAP = 4;
  const { current: currentClub, rest: otherClubs } = splitClubsForMenu(myClubs, slug);
  const visibleClubs = clubsExpanded ? otherClubs : otherClubs.slice(0, CLUBS_MENU_CAP);
  const hiddenClubsCount = Math.max(0, otherClubs.length - CLUBS_MENU_CAP);
  // Visible dès UNE adhésion active, club courant compris. Elle a longtemps disparu quand le
  // seul club du joueur était celui du sous-domaine (« la section redouble ce qu'il voit déjà »),
  // mais son titre est le SEUL lien nommé du produit vers /me/profile?tab=clubs, donc vers les
  // deux seuls gestes qui y vivent : quitter le club et l'épingler. Un joueur mono-club n'y
  // accédait plus que par hasard, depuis la barre d'onglets du profil.
  // À zéro adhésion, rien à gérer : la section reste masquée.
  const showClubsSection = currentClub !== null || otherClubs.length > 0;
  // Portes vers `palova.fr` : réglage du club (cf. lib/access/platformDoors.ts).
  // ⚠️ `showClubsSection` reste INCHANGÉ : mur fermé, la section se réduit au titre et au club
  // courant, mais ne disparaît jamais — son titre est le seul lien nommé vers
  // /me/profile?tab=clubs, donc vers « Quitter un club ».
  const doors = showsPlatformDoors(club);
  const incomplete = profile != null && (!profile.phone || !profile.sex || (isMember && !membership.membershipNo));
  const soldes = packages.filter((p) => isUsable(p));
  const avatarSrc = assetUrl(profile?.avatarUrl ?? null);
  // Info-bulle de survol : « Prénom Nom · e-mail » (l'icône reste inchangée, aucune empreinte au repos).
  const who = profile ? playerLabel(profile) : '';
  const tooltip = profile ? [who, profile.email, level ? `niveau ${level.level.toFixed(1)}` : null].filter(Boolean).join(' · ') || undefined : undefined;
  // Lien « Progression » du menu : même repli que l'ex-carte « Mon niveau » — premier club
  // actif (pas la plateforme), /me/niveau y affiche aussi les stats club-scopées.
  const firstClubSlug = myClubs.find((m) => m.status === 'ACTIVE')?.slug ?? null;

  const go = (href: string) => { setOpen(false); router.push(href); };

  /** Saut vers un sous-domaine club depuis ce menu. Passe TOUJOURS par `goToClub` (pont de
   *  session en dev) : un saut nu débarquerait sur le club avec le cookie du compte
   *  précédemment connecté là-bas, jamais nettoyé par un logout fait côté plateforme. */
  const goClub = (clubSlug: string, to = '/') => { setOpen(false); goToClub(clubSlug, token, to); };
  /** Sens inverse : saut vers l'hôte plateforme. Même piège que `goClub` — en dev le cookie de
   *  session est host-only sur `*.localhost`, donc un `location.assign(platformUrl(...))` nu
   *  débarque sur palova.fr DÉCONNECTÉ (et le super-admin n'y voit plus son propre lien). */
  const goPlatform = (to = '/') => {
    setOpen(false);
    if (token) goToPlatform(token, to); else window.location.assign(platformUrl(to));
  };
  /** Même chose pour un lien : `clubHref` pose déjà l'URL du pont, l'ancre reste une ancre
   *  (clic droit, nouvel onglet, clic-milieu intacts). Chemin LOCAL quand le club visé est
   *  celui de l'hôte courant — le cas du joueur mono-club, où un href absolu ferait un
   *  rechargement complet (et un détour par le pont de session en dev) pour rester sur place. */
  const clubLinkProps = (clubSlug: string | null, to: string) => ({
    href: clubSlug && clubSlug !== slug ? clubHref(clubSlug, to) : to,
    onClick: () => setOpen(false),
  });

  const sectionTitle: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textFaint, padding: '12px 16px 6px' };

  return (
    <>
      {/* Raccourci super-admin en ICÔNE de la barre du haut (le menu porte la même entrée, cf.
          plus bas) : c'est le seul compte qui navigue en permanence entre les sous-domaines
          club et la plateforme, il lui faut sa sortie visible sans rien ouvrir. Rendu ici
          plutôt que dans ClubNav pour deux raisons : le profil est DÉJÀ chargé par ce
          composant (aucune requête de plus), et ProfileMenu est présent dans TOUTES les barres
          d'icônes du site (club, accueil plateforme, /me/*, back-office) — l'icône y suit.
          Sibling du menu, jamais dedans : les parents sont des rangées flex à `gap`.
          ⚠️ `platformHref` et pas un href nu : `/superadmin` n'existe que sur l'hôte
          plateforme (son layout renvoie à l'accueil dès qu'un slug est présent), et en dev le
          cookie host-only ne franchit pas `*.localhost` — on y débarquerait déconnecté. */}
      {profile?.isSuperAdmin && (
        <a href={slug ? platformHref('/superadmin') : '/superadmin'} aria-label="Superadmin" title="Superadmin" className="pl-header-action"
          style={{ width: 38, height: 38, borderRadius: '50%', background: th.surface2, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>
          <Icon name="bolt" size={19} color={th.accentInk} />
        </a>
      )}
    <div ref={wrapRef} style={{ position: 'relative', flexShrink: 0 }}>
      <button onClick={toggle} className="pl-profile-trigger" aria-label={level ? `Mon profil — niveau ${level.level.toFixed(1)}` : 'Mon profil'} title={tooltip} aria-haspopup="menu" aria-expanded={open}
        style={{
          position: 'relative',
          width: 38, height: 38, borderRadius: '50%', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0,
          background: profile ? 'transparent' : (open ? th.surfaceHi : th.surface2),
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: open ? `0 0 0 2px ${th.accent}` : 'none',
        }}>
        {/* Avatar (photo ou initiales) = on voit qui est connecté d'un coup d'œil ; repli icône le temps du chargement. */}
        {profile
          ? <Avatar firstName={profile.firstName} lastName={profile.lastName} avatarUrl={profile.avatarUrl} size={38} />
          : <Icon name="user" size={19} color={th.text} />}
        {/* Pastille de niveau — seul endroit du site où le niveau reste visible partout (palova.fr
            et club-house), sans ouvrir le menu. Anneau `boxShadow` de la couleur de fond pour
            se détacher de l'avatar/photo derrière elle. */}
        {level && (
          <span aria-hidden="true" className="pm-level-badge" style={{
            position: 'absolute', bottom: -3, right: -3, minWidth: 19, height: 17, padding: '0 3px', borderRadius: 9,
            background: th.accent, color: th.onAccent, display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: th.fontUI, fontWeight: 800, fontSize: 9.5, lineHeight: 1, boxShadow: `0 0 0 2px ${th.surface}`,
          }}>
            {level.level.toFixed(1)}
          </span>
        )}
      </button>

      {open && (
        <div role="menu" aria-label="Mon profil" style={{
          position: 'absolute', ...(align === 'left' ? { left: 0 } : { right: 0 }), ...(direction === 'up' ? { bottom: 46 } : { top: 46 }),
          width: 300, zIndex: 60, background: th.surface, border: `1px solid ${th.line}`,
          borderRadius: 16, boxShadow: th.shadowSoft, paddingBottom: 8,
          // Beaucoup de clubs/soldes/abonnements peuvent rendre le panneau plus haut que
          // l'écran (mobile surtout) : sans plafond + défilement interne, le bas devient
          // inatteignable (position absolute, ne pousse pas la page).
          maxHeight: 'calc(100dvh - 96px - var(--pl-bottom-nav, 0px))', overflowY: 'auto', overflowX: 'hidden',
        }}>
          {/* Identité */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 12px', borderBottom: `1px solid ${th.line}` }}>
            {avatarSrc ? (
              <img src={avatarSrc} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
            ) : (
              <span aria-hidden="true" style={{
                width: 42, height: 42, borderRadius: '50%', flexShrink: 0, background: th.accent, color: th.onAccent,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, fontWeight: 700, fontSize: 15,
              }}>
                {profile ? `${profile.firstName[0] ?? ''}${profile.lastName[0] ?? ''}`.toUpperCase() : '…'}
              </span>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {profile ? playerLabel(profile) : 'Chargement…'}
              </div>
              <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {profile?.email ?? ''}
              </div>
            </div>
            {isMember && membership.isSubscriber && <Chip tone="accent" icon="check">Abonné</Chip>}
          </div>

          {/* Niveau (padel) — toute la ligne navigue (comme MemberRow), plutôt qu'un petit lien
              souligné isolé dans le coin : badge + palier + chevron, survol cohérent avec les
              MenuItem du bas du menu. */}
          {level && (
            <a {...clubLinkProps(firstClubSlug, '/me/niveau')}
              aria-label={`Ma progression — niveau ${level.level.toFixed(1)}, ${level.tier}`}
              onMouseEnter={(e) => (e.currentTarget.style.background = th.surface2)}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
                borderBottom: `1px solid ${th.line}`, textDecoration: 'none', cursor: 'pointer',
              }}>
              <span aria-hidden="true" style={{ flexShrink: 0, width: 28, height: 28, borderRadius: '50%', background: th.accent, color: th.onAccent, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, fontWeight: 800, fontSize: 11.5 }}>
                {level.level.toFixed(1)}
              </span>
              <div style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {level.tier}{level.isProvisional && <span style={{ color: th.textMute, fontWeight: 500 }}> · en calibrage</span>}
              </div>
              <Icon name="chevR" size={16} color={th.textFaint} style={{ flexShrink: 0 }} />
            </a>
          )}

          {/* Clubs dont je suis membre — navigation directe vers leur sous-domaine, y compris
              depuis l'hôte plateforme (accueil Mon Palova) où aucun autre lien n'y ramène. Le
              club courant (« ici ») est non navigant : le joueur y est déjà, il ne peut
              qu'épingler son étoile. L'étoile est un SIBLING du bouton qui navigue, jamais
              imbriquée dedans (un <button> dans un <button> serait du HTML invalide). */}
          {showClubsSection && (
            <div style={{ borderBottom: `1px solid ${th.line}`, paddingBottom: 4 }}>
              {/* Titre de section = la ligne entière navigue vers l'onglet « Mes clubs », même
                  affordance que la ligne Niveau au-dessus (survol + chevron) plutôt qu'un petit
                  « Gérer → » souligné dans le coin. */}
              <a {...clubLinkProps(firstClubSlug, '/me/profile?tab=clubs')}
                aria-label="Gérer mes clubs"
                onMouseEnter={(e) => (e.currentTarget.style.background = th.surface2)}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px 6px', textDecoration: 'none', cursor: 'pointer' }}>
                <span style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textFaint }}>Mes clubs</span>
                <Icon name="chevR" size={16} color={th.textFaint} style={{ flexShrink: 0 }} />
              </a>
              {currentClub && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px' }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: currentClub.club.accentColor, flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text }}>
                    {currentClub.club.name}
                  </span>
                  <span style={{ flexShrink: 0, fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, color: th.textFaint, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    ici
                  </span>
                  <FavoriteStar clubId={currentClub.clubId} clubName={currentClub.club.name} token={token} initial={currentClub.isFavorite} />
                </div>
              )}
              {doors && visibleClubs.map((m) => (
                <div key={m.clubId} style={{ display: 'flex', alignItems: 'center' }}>
                  <button role="menuitem"
                    onClick={() => goClub(m.slug)}
                    onMouseEnter={(e) => (e.currentTarget.style.background = th.surface2)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0,
                      border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left',
                      padding: '8px 8px 8px 16px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text,
                    }}>
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: m.club.accentColor, flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.club.name}</span>
                  </button>
                  <FavoriteStar clubId={m.clubId} clubName={m.club.name} token={token} initial={m.isFavorite} />
                </div>
              ))}
              {doors && !clubsExpanded && hiddenClubsCount > 0 && (
                <button role="menuitem" onClick={() => setClubsExpanded(true)}
                  style={{
                    display: 'block', width: '100%', boxSizing: 'border-box', border: 'none', background: 'transparent',
                    cursor: 'pointer', textAlign: 'left', padding: '8px 16px', fontFamily: th.fontUI, fontSize: 13,
                    fontWeight: 700, color: th.textMute,
                  }}>
                  Tous mes clubs ({otherClubs.length})
                </button>
              )}
            </div>
          )}

          {/* Soldes prépayés du club courant */}
          {soldes.length > 0 && (
            <div style={{ borderBottom: `1px solid ${th.line}`, paddingBottom: 10 }}>
              <div style={sectionTitle}>Mes soldes</div>
              <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 4, fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
                {soldes.map((p) => {
                  const tag = sportTag(club, p.template.sportKeys);
                  return <span key={p.id}>{packageLabel(p)}{tag ? ` · ${tag}` : ''}</span>;
                })}
              </div>
            </div>
          )}

          {/* Abonnements actifs du club courant */}
          {subs.length > 0 && (
            <div style={{ borderBottom: `1px solid ${th.line}`, paddingBottom: 10 }}>
              <div style={sectionTitle}>Mes abonnements</div>
              <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 4, fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
                {subs.map((s) => {
                  const tag = sportTag(club, s.sportKeys);
                  return <span key={s.id}>{s.plan.name}{tag ? ` · ${tag}` : ''}</span>;
                })}
              </div>
            </div>
          )}

          {/* Liens */}
          <div style={{ paddingTop: 6 }}>
            <MenuItem th={th} icon="user" label={incomplete ? 'Mon profil · incomplet' : 'Mon profil'} onClick={() => go('/me/profile')} />
            {(!club || (club.clubSports ?? []).some((cs) => cs.sport.key === 'padel')) && (
              <MenuItem th={th} icon="ball" label="Mon niveau" onClick={() => go('/me/niveau')} />
            )}
            {slug && <MenuItem th={th} icon="clock" label="Mes demandes" onClick={() => go('/me/demandes')} />}
            {slug && <MenuItem th={th} icon="users" label="Mes amis" onClick={() => go('/me/friends')} />}
            {slug && <MenuItem th={th} icon="chat" label="Messages" onClick={() => go('/me/messages')} />}
            {slug && isCoach && <MenuItem th={th} icon="whistle" label="Mes cours" onClick={() => go('/me/coaching')} />}
            {/* « Arbitrage », jamais « Mes tournois » : /api/me/tournaments désigne déjà les tournois
                où JE SUIS INSCRIT comme joueur — deux « mes tournois » de sens opposés piégeraient.
                L'organisateur d'events y accède aussi (même écran, mais il n'y trouve que son
                réglage de disponibilité) : d'où le libellé qui suit la facette réellement portée. */}
            {slug && (isReferee || isOrganizer) && (
              <MenuItem th={th} icon="trophy" label={isReferee ? 'Arbitrage' : 'Organisation'} onClick={() => go('/me/refereeing')} />
            )}
            <MenuItem th={th} icon="bell" label="Notifications" onClick={() => go('/me/notifications/settings')} />
            {mobileExtras && (
              <MenuItem th={th} icon={mode === 'floodlit' ? 'sun' : 'moon'} label={mode === 'floodlit' ? 'Mode jour' : 'Mode nuit'}
                className="pm-mobile-only" onClick={() => { toggleTheme(); setOpen(false); }} />
            )}
            {mobileExtras?.adminHref && (
              <MenuItem th={th} icon="grid" label="Espace club" className="pm-mobile-only"
                onClick={() => { setOpen(false); window.open(mobileExtras.adminHref!, '_blank', 'noopener'); }} />
            )}
            {/* ⚠️ Seule cette entrée est murée. Les deux surfaces super-admin (l'icône ⚡ de la
                barre et le MenuItem « Superadmin » juste dessous) ne le sont JAMAIS : ce sont
                des outils d'exploitation, pas des portes commerciales, et un super-admin doit
                pouvoir sortir de n'importe quel club. */}
            {doors && <MenuItem th={th} icon="ball" label="Palova" onClick={() => goPlatform('/')} />}
            {/* Doublon ASSUMÉ avec l'icône ⚡ de la barre du haut (décision d'Emil) : la
                surface super-admin se retrouve des deux côtés, là où le raccourci « Espace
                club » n'existe que dans ClubNav. Même destination, même traversée d'hôte. */}
            {profile?.isSuperAdmin && (
              <MenuItem th={th} icon="bolt" label="Superadmin"
                onClick={() => (slug ? goPlatform('/superadmin') : go('/superadmin'))} />
            )}
            <MenuItem th={th} icon="info" label="Aide" onClick={() => go(slug ? '/aide' : '/faq')} />
                        {installState !== 'hidden' && (
              <MenuItem th={th} icon="home" label="Installer l'application"
                onClick={() => { setOpen(false); if (installState === 'native') promptInstall(); else setInstallHelp(true); }} />
            )}

            <MenuItem th={th} icon="logout" label="Se déconnecter" onClick={() => { setOpen(false); logout(); }} />
          </div>
        </div>
      )}

      {/* Tutoriel manuel : pas de prompt natif capturé (Safari iOS, ou Android quand Chrome met
          beforeinstallprompt en sourdine — typiquement après une désinstallation) → on guide à la main. */}
      {installHelp && <InstallHelpDialog state={installState} onClose={() => setInstallHelp(false)} />}
    </div>
    </>
  );
}

function MenuItem({ th, icon, label, onClick, className }: { th: Theme; icon: IconName; label: string; onClick: () => void; className?: string }) {
  return (
    <button role="menuitem" onClick={onClick} className={className}
      onMouseEnter={(e) => (e.currentTarget.style.background = th.surface2)}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box',
        border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left',
        padding: '10px 16px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text,
      }}>
      <Icon name={icon} size={17} color={th.textMute} />{label}
    </button>
  );
}
