'use client';
import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { api, ClubDetail, OpenMatch } from '@/lib/api';
import { subscribeNotifications } from '@/lib/notifications/notificationsStream';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { useAuth } from '@/lib/hooks/useAuth';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { OpenMatchCard } from '@/components/match/OpenMatchCard';
import { clubHasPadel, clubOpenMatchSports } from '@/lib/booking/sport';
import { sportHasLevels } from '@/lib/level/level';
import { useOpenMatchActions } from '@/components/match/useOpenMatchActions';
import { OpenMatchModals } from '@/components/match/OpenMatchModals';
import { MatchesFilterBar, matchesFilterCount } from '@/components/match/MatchesFilterBar';
import { FiltersToggle } from '@/components/ui/FiltersToggle';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { MatchAlertSheet } from '@/components/match/MatchAlertSheet';
import { MatchAlertsPanel } from '@/components/match/MatchAlertsPanel';
import { LeaderboardLink } from '@/components/match/LeaderboardLink';
import { todayInTz, alertRowLabel, alertHourBounds } from '@/lib/match/matchAlerts';
import { type WhenFilterState } from '@/lib/match/partiesWhen';
import {
  filterMatches, anyPartiesFilterActive, effectivePartiesWhen,
  type PartiesFilterContext,
} from '@/lib/match/partiesFilter';
import { Snackbar } from '@/components/ui/Snackbar';
import { nextTodayOrTomorrow, reminderLabel } from '@/lib/match/openMatchReminder';
import {
  loadPartiesAlertsOpenPref, savePartiesAlertsOpenPref,
} from '@/lib/match/partiesFilterPrefs';
import { usePartiesFilters } from '@/components/match/usePartiesFilters';
import type { MatchAlert } from '@/lib/api';

// Nombre de cartes rendues avant de replier le reste derrière « Charger plus » (même
// mécanique que « Passées »/Mon agenda). Le compteur n'est JAMAIS réinitialisé au fil des
// rechargements (SSE, join/leave) pour ne pas faire sauter la page sous les yeux de qui
// vient de cliquer « Charger plus ».
const MATCH_PAGE_SIZE = 12;

// /parties — DÉCOUVERTE des parties ouvertes (PUBLIC) du club : ce que je peux rejoindre.
// Mes propres engagements (parties rejointes, résultats de matchs) vivent dans Mon agenda —
// ici il ne reste qu'un bandeau de rappel pour la partie du jour ou du lendemain, sans quoi
// la page mentirait par omission à qui l'ouvre juste avant de jouer.
export function OpenMatches({ club }: { club: ClubDetail }) {
  const { th } = useTheme();
  const router = useRouter();
  const { token, ready } = useAuth();
  // ⚠️ DEUX conditions, pas une. `levelSystemEnabled` est le réglage du club ; `clubHasPadel`
  // dit si le classement a un SPORT sur quoi porter. Depuis que la page est ouverte aux clubs
  // sans padel (2026-08-23), sans la seconde un club de tennis pur afficherait une facette
  // Niveau, une facette Classée/Amicale et un lien Classement — vers une page que
  // /classement refuse d'ouvrir.
  const levelEnabled = club.levelSystemEnabled !== false && clubHasPadel(club);
  // Sports du club qui ouvrent des parties : options de la facette Sport ET juge de la
  // pastille sport des cartes (les deux doivent dire la même chose).
  const sportOptions = clubOpenMatchSports(club);
  // Écran large (le Screen fait 1080px) : cartes en grille — une carte pleine largeur
  // étire le mini-terrain pour rien. 1 colonne en mobile, 2 dès 700px.
  const isDesktop = useIsDesktop(700);
  const matchGrid = {
    display: 'grid',
    gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr',
    gap: 12,
    alignItems: 'start',
  } as const;
  const [matches, setMatches] = useState<OpenMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [myLevel, setMyLevel] = useState<number | null>(null);
  // Bornes de la grille d'heures du filtre « Quand » = horaires réels du club, même repli que
  // les feuilles d'alerte.
  const bounds = alertHourBounds(club.alertHours);
  // ⚠️ L'état des filtres, leur mémoire et le geste « Effacer » vivent dans le hook PARTAGÉ
  // avec le Club-house et palova.fr. Ne jamais les réécrire ici.
  // `autoLevel` est propre à cette page : la vitrine d'un club ne se restreint pas toute
  // seule (décision d'Emil du 2026-09-05).
  const f = usePartiesFilters({ scope: 'club', openByDefault: true, autoLevel: true, myLevel });
  const [viewerUserId, setViewerUserId] = useState('');
  // Horloge posée en effet (jamais new Date() au rendu → pas de mismatch d'hydration).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const h = setInterval(tick, 60_000);
    return () => clearInterval(h);
  }, []);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [isMember, setIsMember] = useState(false);
  const [alerts, setAlerts] = useState<MatchAlert[]>([]);
  const [alertSheet, setAlertSheet] = useState<{ date: string; from: string; to: string } | null>(null);
  const [visibleCount, setVisibleCount] = useState(MATCH_PAGE_SIZE);
  // Panneau d'alertes : replié par défaut (contrairement au tiroir de filtres), clé
  // localStorage dédiée — cf. docs/superpowers/specs/2026-08-03-alertes-recurrentes-design.md.
  const [alertsOpen, setAlertsOpen] = useState(false);
  useEffect(() => { setAlertsOpen(loadPartiesAlertsOpenPref()); }, []);
  // Accusé de réception d'une création (même geste que la grille Réserver) : toast nommant la
  // fenêtre posée + panneau ouvert sur la nouvelle pastille, surlignée.
  const [alertFlash, setAlertFlash] = useState<{ id: string; label: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setMatches(await api.getOpenMatches(club.slug, token ?? undefined)); setError(false); }
    catch { setMatches([]); setError(true); }
    finally { setLoading(false); }
  }, [club.slug, token]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  const loadAlerts = useCallback(() => {
    if (!token) { setAlerts([]); return; }
    api.listMyMatchAlerts(club.slug, token).then(setAlerts).catch(() => setAlerts([]));
  }, [token, club.slug]);
  useEffect(() => { loadAlerts(); }, [loadAlerts]);

  const handleDeleteAlert = async (id: string) => {
    if (!token) return;
    setAlerts((xs) => xs.filter((x) => x.id !== id)); // optimiste
    try { await api.deleteMatchAlert(club.slug, id, token); } catch { loadAlerts(); }
  };
  const handleCreateAlert = () => {
    // Jour dans le fuseau du CLUB (pas l'UTC de `toISOString`) : sinon, entre minuit et 2 h,
    // la bande de jours proposerait un jour que la feuille ne montre pas comme sélectionné.
    // Fenêtre par défaut = la plage « Soir », qui s'allume donc comme puce.
    setAlertSheet({ date: todayInTz(club.timezone), from: '18:00', to: '21:00' });
  };

  // « Mes matchs » a migré dans Mon agenda : les vieux liens ?vue=matchs y sont renvoyés.
  // `replace` (pas `push`) — sinon le bouton retour reboucle sur la page qui redirige.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('vue') === 'matchs') {
      router.replace('/me/reservations?vue=matchs');
    }
  }, [router]);

  // Club sans classement : on ne demande pas le niveau. Effet de bord voulu — `myLevel` reste
  // null, donc l'auto-centrage de la jauge ne se déclenche jamais et `useOpenMatchActions` n'a
  // plus de quoi calculer son avertissement « hors de ta fourchette » (inRange(null) = true).
  useEffect(() => {
    if (!token || !levelEnabled) { setMyLevel(null); return; }
    api.getMyRating(token, 'padel').then((r) => setMyLevel(r?.level ?? null)).catch(() => {});
  }, [token, levelEnabled]);

  const toggleAlerts = () => {
    setAlertsOpen((o) => {
      const next = !o;
      savePartiesAlertsOpenPref(next);
      return next;
    });
  };

  useEffect(() => {
    if (!token) return;
    api.getMyProfile(token).then((p) => setViewerUserId(p.id)).catch(() => {});
  }, [token]);


  // Adhésion active au club affiché — sert uniquement à savoir si rejoindre/ouvrir le chat
  // doit passer par une confirmation (cf. useOpenMatchActions).
  useEffect(() => {
    if (!token) { setIsMember(false); return; }
    api.getMyMemberships(token)
      .then((ms) => setIsMember(ms.some((m) => m.slug === club.slug && m.status === 'ACTIVE')))
      .catch(() => setIsMember(false));
  }, [token, club.slug]);

  useEffect(() => {
    if (!token) return;
    api.listFollowing(token).then((fs) => setFriendIds(new Set(fs.map((f) => f.id)))).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    return subscribeNotifications(token, () => { load(); window.dispatchEvent(new Event('palova:openmatch-unread')); });
  }, [token, load]);

  const a = useOpenMatchActions({ club, token, myLevel, isMember, reload: load });

  // Accusé de réception d'un join/leave : la carte concernée pulse une fois (accent si
  // rejoint, teinte neutre si quitté). Pas de scrollIntoView ici : on vient de taper sur
  // cette carte, elle est donc déjà à l'écran — la recentrer ne fait que produire un saut
  // de page visible et inutile. flash n'est posé qu'APRÈS le reload ; carte absente → le
  // toast suffit (el null).
  useEffect(() => {
    const f = a.flash;
    if (!f) return;
    const ring = f.kind === 'joined' ? th.accent : th.textMute;
    const t = setTimeout(() => {
      const el = document.getElementById(`open-match-${f.match.id}`);
      if (!el) return;
      try {
        el.animate?.(
          [
            { boxShadow: `inset 0 0 0 1px ${th.line}, 0 0 0 0 ${ring}`, offset: 0 },
            { boxShadow: `inset 0 0 0 1px ${th.line}, 0 0 0 5px ${ring}`, offset: 0.35 },
            { boxShadow: `inset 0 0 0 1px ${th.line}, 0 0 0 0 ${ring}`, offset: 1 },
          ],
          { duration: 1400, easing: 'ease-out' },
        );
      } catch { /* jsdom : scrollIntoView/animate non implémentés — sans effet en test */ }
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.flash]);

  // Fourchette « à mon niveau » (±1 autour du niveau arrondi) — passée à MatchesFilterBar
  // pour le chip préset (le composant décide lui-même s'il est actif).
  const myLevelMin = myLevel != null ? Math.max(1, Math.round(myLevel) - 1) : null;
  const myLevelMax = myLevel != null ? Math.min(8, Math.round(myLevel) + 1) : null;
  // ⚠️ Le filtrage lui-même — et surtout ses SIX GARDES (classement coupé, sport orphelin,
  // heures creuses non réglées, horloge pas encore tiquée…) — vit dans `lib/match/partiesFilter.ts`,
  // PARTAGÉ avec la section « Ça joue bientôt » du Club-house, qui relit les mêmes critères
  // mémorisés sans offrir aucun contrôle pour les défaire. Ne jamais réécrire un prédicat ici :
  // deux calculs jumeaux finiraient par ne plus dire la même chose.
  const filterState = f.state;
  const filterCtx: PartiesFilterContext = {
    levelEnabled, authenticated: !!token, sportOptions, timezone: club.timezone,
    offPeakHours: club.offPeakHours ?? null, nowMs: now,
  };
  // La barre affiche ce qui est RÉELLEMENT appliqué (une tranche creuse mémorisée puis rendue
  // inapplicable retombe sur « toute la journée »), d'où le passage par le module.
  const when: WhenFilterState = effectivePartiesWhen(filterState, filterCtx);
  // La disponibilité se filtre ICI, dans `filtered` — jamais après `visible` : l'immunité
  // `mine` doit continuer de protéger une partie complète que je joue.
  const filtered = filterMatches(matches, filterState, filterCtx);
  const filteredIds = new Set(filtered.map((m) => m.id));
  // Au moins un filtre écarte des parties → l'état vide doit parler de filtres, pas d'un
  // club sans parties.
  const anyFilterActive = anyPartiesFilterActive(filterState, filterCtx);

  // /parties = DÉCOUVERTE. Il n'y a pas de section « Vos parties » (mes engagements vivent
  // dans Mon agenda) — mais `mine` reste nécessaire à deux choses : le bandeau de rappel, et
  // l'immunité aux filtres (une partie que je joue ne doit pas disparaître derrière la jauge
  // de niveau ; elle reste simplement à sa place chronologique, avec sa chip « Vous jouez »).
  const mine = token ? matches.filter((m) => m.viewerIsParticipant || m.viewerIsOrganizer) : [];
  const mineIds = new Set(mine.map((m) => m.id));
  // UNE seule liste, dans l'ordre chronologique renvoyé par l'API (orderBy startTime asc).
  // Pas de compartiment « à votre niveau » (la jauge est déjà centrée sur le joueur, et le
  // tri par proximité de niveau cassait la chronologie), pas de compartiment « complètes »
  // (le chip « Complet » de la carte le dit déjà, et la facette Disponibilité le filtre).
  const visible = matches.filter((m) => mineIds.has(m.id) || filteredIds.has(m.id));
  // Rappel « vous jouez bientôt » : la contrepartie du retrait de « Vos parties ».
  const reminder = now == null ? null : nextTodayOrTomorrow(mine, now, club.timezone);

  const renderCard = (m: OpenMatch) => {
    // ⚠️ Gate PAR CARTE, en plus du gate de club : dans un club MIXTE `clubHasPadel` est vrai,
    // donc sans lui une partie de tennis offrirait « Saisir le résultat » et une fourchette de
    // niveau — sur un sport que le Glicko ne touche jamais.
    const levelForThisSport = levelEnabled && sportHasLevels(m.sport?.key);
    return (
    <OpenMatchCard
      key={m.id} match={m} friendIds={friendIds} timezone={club.timezone} slug={club.slug} token={token ?? ''} clubName={club.name}
      busy={a.busyId === m.id} addingOpen={a.addingId === m.id}
      onJoin={a.join}
      onLeave={a.leave}
      onRemovePlayer={a.removePlayer}
      onSetTeams={a.setTeams}
      onSwitchSide={a.switchSide}
      onAddPlayer={a.addPlayerToTeam}
      onReplacePlayer={a.replacePlayer}
      onToggleAdd={a.onToggleAdd}
      onCancelAdd={a.onCancelAdd}
      onRecordResult={(mm) => a.setRecordingFor(mm)}
      canRecordResult={levelForThisSport}
      levelSystemEnabled={levelForThisSport}
      onOpenChat={a.openChat}
      showSport={sportOptions.length > 1}
      isAnonymous={!token}
      onAuthPrompt={a.setAuthPrompt}
      viewerUserId={viewerUserId || undefined}
    />
    );
  };
  return (
    <Screen>
      <div style={{ paddingBottom: 40 }}>
        <ClubNav club={club} />
        {reminder && (
          // La page ne liste plus mes parties : sans ce rappel, l'ouvrir à 18h pour une partie
          // à 19h ne montrerait rien.
          <div style={{ padding: '16px 20px 0' }}>
            <a href="/me/reservations" style={{
              display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none',
              background: `${th.accent}1f`, borderRadius: 12, padding: '10px 14px',
              fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text,
            }}>
              <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: th.accent, flexShrink: 0 }} />
              {reminderLabel(reminder, now!, club.timezone)}
              <span style={{ marginLeft: 'auto', color: th.textMute }}>→</span>
            </a>
          </div>
        )}
        <div style={{ padding: '18px 0 0' }}>
          {/* Titre + bouton Filtres sur la même rangée, bouton ancré à droite — même langage
              que les sections de la landing (DiscoverSections : bloc titre `flex:1 1 auto` +
              FiltersToggle en fin de rangée, chacun porteur de son propre padding horizontal
              puisque cette rangée n'en a aucun). */}
          {/* Alertes ET Filtres ont chacun leur propre FiltersToggle — les alertes ne sont
              PAS des filtres de la liste, ce sont des abonnements à notification (email/push
              hors session). docs/superpowers/specs/2026-08-03-alertes-recurrentes-design.md */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div style={{ padding: '0 0 0 20px', flex: '1 1 auto', minWidth: 0 }}>
              <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, color: th.text, margin: 0, letterSpacing: -0.4 }}>Parties ouvertes</h1>
            </div>
            {/* `marginLeft: auto` : passé à la ligne (téléphone étroit), le bouton reste à droite
                au lieu de toucher le bord gauche de l'écran. */}
            <div style={{ display: 'flex', alignItems: 'center', marginLeft: 'auto' }}>
              {token && (
                <FiltersToggle count={alerts.length} open={alertsOpen} onToggle={toggleAlerts} controlsId="parties-alerts-panel" label="Alertes" icon="bell" />
              )}
            </div>
          </div>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5, margin: '8px 20px 0' }}>
            Rejoignez une partie publique, ou créez la vôtre au moment de réserver.
          </p>
          {token && alertsOpen && (
            <div id="parties-alerts-panel" style={{ padding: '0 20px', marginBottom: 14 }}>
              <MatchAlertsPanel alerts={alerts} timezone={club.timezone} highlightId={alertFlash?.id}
                onDeleteAlert={handleDeleteAlert} onCreateAlert={handleCreateAlert} />
            </div>
          )}
          <div style={{ padding: '0 20px' }}>
            <MatchesFilterBar
              {...f.bar}
              levelEnabled={levelEnabled}
              authenticated={!!token}
              myLevel={myLevel}
              myLevelMin={myLevelMin}
              myLevelMax={myLevelMax}
              sportOptions={sportOptions}
              bounds={bounds}
              offPeakHours={club.offPeakHours ?? null}
              when={when}
              resultCount={visible.length}
            />
          </div>
        </div>

        {a.error && (
          <div style={{ ...dangerBanner(th), margin: '14px 20px 0' }}>{a.error}</div>
        )}

        <div style={{ padding: '14px 20px 0' }}>
          {!ready || loading ? (
            <div style={{ padding: '24px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
          ) : error ? (
            <div style={{ padding: '24px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
              Impossible de charger les parties pour le moment.
              <div style={{ marginTop: 12 }}>
                <button onClick={load} style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '9px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}>Réessayer</button>
              </div>
            </div>
          ) : visible.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
              {anyFilterActive && matches.length > 0 ? 'Aucune partie ne correspond à vos filtres.' : 'Aucune partie ouverte pour le moment.'}
              {token && (
                <div style={{ marginTop: 4, fontSize: 13 }}>Créez une alerte pour être prévenu dès qu&apos;une partie correspond.</div>
              )}
            </div>
          ) : (
            <div data-match-grid style={matchGrid}>
              {visible.slice(0, visibleCount).map(renderCard)}
              {visible.length > visibleCount && (
                <button type="button" onClick={() => setVisibleCount((v) => v + MATCH_PAGE_SIZE)} style={{
                  gridColumn: '1 / -1', marginTop: 4, width: '100%', padding: '10px 0', borderRadius: 10,
                  border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer',
                  fontFamily: th.fontUI, fontWeight: 600,
                }}>Charger plus</button>
              )}
            </div>
          )}

          {/* ⚠️ **Un LIEN, pas la liste.** Le classement a sa page (`/classement`) depuis le
              2026-08-11 ; il a été essayé en onglet d'ici, puis au fond de « Mon profil ›
              Niveau », puis déplié ici même — à chaque fois une liste de N joueurs posée dans
              une page qui avait déjà son sujet. Ne pas la redéplier : cette rangée est l'une
              des trois portes (avec le Club-house et la tuile « Ma place » du profil).
              ⚠️ Réservé aux connectés, comme la page elle-même : le classement exige un jeton,
              un lien qui ne mènerait qu'à « connectez-vous » ne vaut pas sa place.
              ⚠️ Et gaté sur `levelEnabled` (= club noté ET club à padel) : depuis que /parties
              est ouverte aux clubs sans padel, un lien non gaté enverrait un joueur de tennis
              sur /classement, qui le renvoie aussitôt à l'accueil. */}
          {token && levelEnabled && (
            <div style={{ marginTop: 26 }}><LeaderboardLink clubName={club.name} /></div>
          )}
        </div>
      </div>
      <OpenMatchModals club={club} token={token} viewerUserId={viewerUserId} actions={a} reload={load} authNextPath="/parties" />
      {alertSheet && token && (
        <MatchAlertSheet club={club} token={token} initial={alertSheet}
          onClose={() => setAlertSheet(null)}
          onCreated={(alert) => {
            setAlertSheet(null);
            loadAlerts();
            setAlertsOpen(true);
            savePartiesAlertsOpenPref(true); // ouvert PAR le geste : la préférence suit
            // `main` ne porte jamais le niveau : le drapeau du classement n'a rien à voir ici.
            setAlertFlash({ id: alert.id, label: alertRowLabel(alert, club.timezone, false).main });
          }} />
      )}
      {alertFlash && (
        <Snackbar onClose={() => setAlertFlash(null)}>{`Alerte créée · ${alertFlash.label}`}</Snackbar>
      )}
    </Screen>
  );
}
