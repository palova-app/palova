'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { api, MyReservation, MyTournamentRegistration, MyEventRegistration, MyLessonEnrollment, CancelledWithRefund, MyMatch, MyQuotaStatus } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { Screen } from '@/components/ui/Screen';
import { BackButton, Segmented, ThemeToggle } from '@/components/ui/atoms';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { SelectionChip } from '@/components/ui/SelectionChip';
import { ClubNav } from '@/components/layout/ClubNav';
import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { DayPanel } from '@/components/calendar/DayPanel';
import { AgendaEntryCard } from '@/components/calendar/AgendaEntryCard';
import { buildCalendarEntries, entriesByDay, buildAgendaList, agendaEntrySportKey, agendaKey, todayKey, addMonths, foreignUpcomingCount, otherClubsHintLabel, otherClubsWalledHint } from '@/lib/agenda/calendar';
import { setSpansMultipleSports } from '@/lib/booking/sportBadge';
import { toCents, fmtEuros } from '@/lib/caisse/caisse';
import { MatchResultModal } from '@/components/match/MatchResultModal';
import { MyMatchesList } from '@/components/match/MyMatchesList';
import { ResultsToRecord } from '@/components/match/ResultsToRecord';
import { ResultsToConfirm } from '@/components/match/ResultsToConfirm';
import { QuotaStatus } from '@/components/quota/QuotaStatus';
import { tightQuotaOnly, cancellationCountdownLabel } from '@/lib/booking/reservations';
import { AgendaScope, effectiveScope, readScope, writeScope } from '@/lib/agenda/agendaScope';
import { showsPlatformDoors } from '@/lib/access/platformDoors';
import { canRecordResult } from '@/lib/match/match';
import { OpenMatchChatSheet } from '@/components/match/OpenMatchChatSheet';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';

function fmtDate(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
}
function fmtHour(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}

const PAST_PAGE_SIZE = 20;

type AgendaTab = 'upcoming' | 'past' | 'calendar' | 'matchs';

/** `?vue=matchs` (liens e-mail, ex-onglet de /parties) ouvre directement l'onglet Matchs. */
function tabFromSearch(search: string): AgendaTab | null {
  return new URLSearchParams(search).get('vue') === 'matchs' ? 'matchs' : null;
}

/** `?resa=<id>` (rails « Votre agenda » de l'accueil et du club-house) fait atterrir sur
 *  CETTE réservation précise, pas juste sur la page générale. */
function resaFromSearch(search: string): string | null {
  return new URLSearchParams(search).get('resa');
}

export default function MyReservationsPage() {
  const router = useRouter();
  const { th } = useTheme();
  const isDesktop = useIsDesktop(700);
  const { token, ready } = useAuth();
  const { slug, club } = useClub();
  // Via le hook (et non `club?.…`) : le club arrive après le premier rendu, l'onglet « Matchs »
  // et les boutons « Saisir le résultat » clignotaient sur un club sans classement.
  const levelEnabled = useLevelSystemEnabled();
  // Sur un sous-domaine club, réserver dans CE club (même host) ; sur la plateforme, l'annuaire.
  const reserveHref = slug ? '/reserver' : '/#clubs';
  const [items, setItems]     = useState<MyReservation[]>([]);
  const [regs, setRegs]       = useState<MyTournamentRegistration[]>([]);
  const [evts, setEvts]       = useState<MyEventRegistration[]>([]);
  const [lessons, setLessons] = useState<MyLessonEnrollment[]>([]);
  const [tab, setTab]         = useState<AgendaTab>('calendar');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [loadFailures, setLoadFailures] = useState<string[]>([]);
  const [confirmCancel, setConfirmCancel] = useState<MyReservation | null>(null);
  const [confirmLeave, setConfirmLeave]   = useState<MyReservation | null>(null);
  const [cancelling, setCancelling]       = useState(false);
  // Portée : le joueur décide s'il voit ce club seul ou tous ses clubs. Valeur de départ
  // « all » en dur (le serveur n'a pas de localStorage) puis hydratée dans un effet.
  const [scope, setScope] = useState<AgendaScope>('all');
  const [viewerUserId, setViewerUserId] = useState<string>('');
  const [refundMsg, setRefundMsg] = useState<string | null>(null);
  const [matches, setMatches] = useState<MyMatch[]>([]);
  const [recordingFor, setRecordingFor] = useState<MyReservation | null>(null);
  const [chatFor, setChatFor] = useState<MyReservation | null>(null);
  const [ym, setYm] = useState(() => {
    const [y, m] = todayKey().split('-').map(Number);
    return { year: y, month: m };
  });
  const [selectedDay, setSelectedDay] = useState(() => todayKey());
  // Quotas du joueur sur le club courant (sous-domaine club uniquement) — null si pas de quota.
  const [quotaStatus, setQuotaStatus] = useState<MyQuotaStatus | null>(null);
  // Fenêtre d'affichage de « Passées » — le fetch reste complet (nécessaire au Calendrier),
  // seul le nombre de cartes RENDUES est limité, révélé par tranches via « Charger plus ».
  const [pastVisible, setPastVisible] = useState(PAST_PAGE_SIZE);
  // Réservation ciblée par `?resa=` — scroll + surbrillance une fois la liste chargée, puis
  // s'efface (transition CSS sur le halo, cf. le style de la carte ci-dessous).
  const [highlightResa, setHighlightResa] = useState<string | null>(null);

  useEffect(() => { if (ready && !token) router.replace('/login'); }, [ready, token, router]);

  useEffect(() => {
    if (!token || !slug) { setQuotaStatus(null); return; }
    api.getMyQuotaStatus(slug, token).then(setQuotaStatus).catch(() => setQuotaStatus(null));
  }, [token, slug]);

  // Portée mémorisée par club — lue en effet (jamais dans l'initializer : pas de mismatch
  // d'hydration). Sur la plateforme il n'y a pas de choix, tout est affiché.
  useEffect(() => {
    if (club?.id) setScope(readScope(club.id));
  }, [club?.id]);
  const changeScope = useCallback((next: AgendaScope) => {
    setScope(next);
    if (club?.id) writeScope(club.id, next);
  }, [club?.id]);

  // Identité du viewer : le chat en a besoin pour aligner MES bulles et n'ouvrir la
  // modération qu'au titulaire (avant, l'id de l'organisateur était passé à tout le monde).
  useEffect(() => {
    if (!token) { setViewerUserId(''); return; }
    api.getMyProfile(token).then((p) => setViewerUserId(p.id)).catch(() => setViewerUserId(''));
  }, [token]);

  // ⚠️ `?vue=matchs` doit passer par LA MÊME condition que l'onglet lui-même (plus bas :
  // `levelEnabled && token`), sinon un lien direct — vieil email de notification, ou la
  // redirection de /parties — rend tout le bloc Matchs sur un club qui a coupé le classement.
  useEffect(() => {
    const resa = resaFromSearch(window.location.search);
    if (resa) { setHighlightResa(resa); setTab('upcoming'); return; }
    const wanted = tabFromSearch(window.location.search);
    if (!wanted) return;
    if (wanted === 'matchs' && !(levelEnabled && token)) { setTab('upcoming'); return; }
    setTab(wanted);
  }, [levelEnabled, token]);

  // Une fois la liste (re)rendue avec la réservation ciblée dedans, on y défile et le halo
  // s'efface tout seul après un délai (transition CSS, pas un state à nettoyer côté carte).
  useEffect(() => {
    if (!highlightResa || loading) return;
    const el = document.getElementById(`resa-${highlightResa}`);
    if (!el) return;
    requestAnimationFrame(() => el.scrollIntoView?.({ behavior: 'smooth', block: 'center' }));
    const t = setTimeout(() => setHighlightResa(null), 2200);
    return () => clearTimeout(t);
  }, [highlightResa, loading]);

  const load = useCallback(async (t: string, initial = true) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    const results = await Promise.allSettled([
      api.getMyReservations(t),
      api.getMyTournaments(t),
      api.getMyEvents(t),
      api.getMyLessons(t),
    ]);
    const [reservations, tournaments, events, myLessons] = results;
    // Une panne ne supprime pas les inscriptions déjà affichées.
    if (reservations.status === 'fulfilled') setItems(reservations.value);
    if (tournaments.status === 'fulfilled') setRegs(tournaments.value);
    if (events.status === 'fulfilled') setEvts(events.value);
    if (myLessons.status === 'fulfilled') setLessons(myLessons.value);
    const labels = ['réservations', 'tournois', 'animations', 'cours'];
    setLoadFailures(results.flatMap((result, index) => result.status === 'rejected' ? [labels[index]] : []));
    setPastVisible(PAST_PAGE_SIZE);
    setLoading(false);
    setRefreshing(false);
  }, []);

  /**
   * Rafraîchissement CIBLÉ après une mutation portée par une carte d'agenda (joueurs, équipes,
   * côté, visibilité Ouverte/Privée, Classée/Amicale, genre).
   *
   * ⚠️ NE PAS remettre `load` ici. `load` allume `loading`, et `loading` remplace la liste
   * entière — ou, en vue Calendrier, le mois ET le panneau du jour — par « Chargement… » le temps
   * de QUATRE requêtes, puis rebâtit tout : basculer une partie de Ouverte à Privée avait l'air
   * de recharger la page (signalé par Emil le 2026-08-16). Il remet aussi `pastVisible` à sa
   * première tranche, donc un « Charger plus » déjà déplié se replie.
   * ⚠️ Une mutation de réservation ne peut changer QUE `items` : ni tournois, ni events, ni cours.
   * Une requête suffit — d'où aussi la disparition du clignotement.
   * ⚠️ Échec silencieux, à dessein : la mutation, elle, a réussi (l'enfant affiche sa propre
   * erreur s'il échoue). Poser `error` ici remplacerait la page par un bandeau pour un simple
   * rafraîchissement, et masquerait la carte que le joueur vient de régler.
   */
  const refreshReservations = useCallback(async (t: string) => {
    try { setItems(await api.getMyReservations(t)); }
    catch { /* on garde l'état affiché ; la prochaine navigation le remettra d'aplomb */ }
  }, []);

  useEffect(() => {
    if (token) {
      load(token);
      api.getMyMatches(token).then(setMatches).catch(() => {});
    }
  }, [token, load]);


  // Horloge posée en effet (jamais new Date() au rendu → pas de mismatch d'hydration).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const h = setInterval(tick, 60_000);
    return () => clearInterval(h);
  }, []);
  const nowDate = useMemo(() => new Date(now ?? 0), [now]);

  // Portée : sur l'app d'un club, le joueur choisit (défaut « tous mes clubs », mémorisé).
  // Sur la plateforme (pas de slug), vue globale sans contrôle.
  // ⚠️ Un club qui a fermé ses portes vers Palova cloisonne l'agenda à lui seul : `effectiveScope`
  // est le point de passage UNIQUE que partage cette page avec le compteur de `ClubNav` — les
  // deux doivent rendre le même nombre, sinon la pastille contredit l'onglet.
  const doors = showsPlatformDoors(club);
  // Mur fermé : le club décide si on prévient quand même le joueur de ce qu'il a ailleurs.
  // `!== false` comme partout ici — un payload partiel prévient plutôt que de se taire.
  const warnOther = club?.warnOtherClubBookings !== false;
  const showAll = !slug || effectiveScope(scope, club) === 'all';
  const fItems   = useMemo(() => (showAll ? items : items.filter((r) => r.resource.club.slug === slug)), [showAll, items, slug]);
  const fRegs    = useMemo(() => (showAll ? regs  : regs.filter((r) => r.tournament.club.slug === slug)), [showAll, regs, slug]);
  const fEvts    = useMemo(() => (showAll ? evts  : evts.filter((e) => e.event.club.slug === slug)), [showAll, evts, slug]);
  const fLessons = useMemo(() => (showAll ? lessons : lessons.filter((l) => l.lesson.club.slug === slug)), [showAll, lessons, slug]);

  const agenda   = useMemo(() => buildAgendaList(fItems, fRegs, fEvts, fLessons, nowDate), [fItems, fRegs, fEvts, fLessons, nowDate]);
  const upcoming = useMemo(() => agenda.filter((i) => !i.past), [agenda]);
  // Passées : les plus récentes d'abord (tri décroissant, à l'inverse de « À venir »).
  const past     = useMemo(
    () => agenda.filter((i) => i.past).sort((a, b) => b.start.localeCompare(a.start) || b.id.localeCompare(a.id)),
    [agenda],
  );
  const visiblePast = useMemo(() => past.slice(0, pastVisible), [past, pastVisible]);
  const list = tab === 'past' ? visiblePast : upcoming;

  // Portée « ce club » : combien d'entrées à venir sont masquées ? (compté sur les données NON
  // filtrées — alimente la ligne d'info, dont le lien élargit désormais la portée sur place.)
  const otherUpcoming = useMemo(
    () => (showAll || !slug ? 0 : foreignUpcomingCount(items, regs, evts, lessons, slug, nowDate)),
    [showAll, slug, items, regs, evts, lessons, nowDate],
  );

  // « Mes matchs » suit la même portée que le reste de l'agenda (club.slug additif côté API :
  // sans lui — vieux backend — on ne filtre pas plutôt que de tout masquer).
  const scopedMatches = useMemo(
    () => (showAll ? matches : matches.filter((m) => !m.club.slug || m.club.slug === slug)),
    [showAll, matches, slug],
  );

  const entries = useMemo(
    () => buildCalendarEntries(fItems, fRegs, fEvts, fLessons, nowDate),
    [fItems, fRegs, fEvts, fLessons, nowDate],
  );
  const byDay = useMemo(() => entriesByDay(entries), [entries]);
  // Vue cross-club / multi-sport : préfixe le sport au sous-titre quand l'agenda couvre plusieurs sports.
  const showSport = useMemo(() => setSpansMultipleSports(entries.map(agendaEntrySportKey)), [entries]);
  const matchFor = (rid: string) => matches.find((m) => m.reservationId === rid);

  const cancel = async (r: MyReservation) => {
    if (!token) return;
    setCancelling(true);
    try {
      setError(null);
      setRefundMsg(null);
      const result = await api.cancelReservation(r.id, token) as CancelledWithRefund;
      setConfirmCancel(null);
      if (result.refunded && result.refunded.length > 0) {
        const totalCents = result.refunded.reduce((sum, x) => sum + toCents(x.amount), 0);
        setRefundMsg(`Remboursé : ${fmtEuros(totalCents)}`);
      }
      await load(token);
    }
    catch (e) { setError((e as Error).message); }
    finally { setCancelling(false); }
  };

  // Départ volontaire d'un joueur invité. Réutilise la route des parties ouvertes, qui ne
  // vérifie ni la visibilité ni le sport : elle couvre aussi l'invitation sur une résa privée.
  const leave = async (r: MyReservation) => {
    if (!token) return;
    setCancelling(true);
    try {
      setError(null);
      await api.leaveOpenMatch(r.resource.club.slug, r.id, token);
      setConfirmLeave(null);
      await load(token);
    }
    catch (e) { setError((e as Error).message); }
    finally { setCancelling(false); }
  };

  // Quotas : n'afficher que les classes qui mordent (reste ≤ 1) — un compteur confortable en
  // continu est du bruit ; la rangée disparaît tant qu'on est loin du plafond.
  const tightQuota = tightQuotaOnly(quotaStatus);

  return (
    <Screen>
      <div style={{ paddingBottom: 40 }}>
        {slug && club ? (
          <ClubNav club={club} />
        ) : (
          <div style={{ padding: '28px 20px 6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <BackButton href="/#clubs" />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button onClick={() => router.push('/#clubs')}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, border: 'none', cursor: 'pointer', borderRadius: 12, padding: '8px 13px', background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}>
                  <Icon name="plus" size={16} color={th.onAccent} />Réserver
                </button>
                <ThemeToggle />
                <ProfileMenu />
              </div>
            </div>
          </div>
        )}
        <div style={{ padding: '18px 20px 0', fontFamily: th.fontDisplay, fontWeight: 500, fontSize: 'clamp(27px, 7.2vw, 38px)', lineHeight: 1.05, color: th.text, letterSpacing: -0.5 }}>
          Mon agenda
        </div>

        {tightQuota && (
          // Seulement les quotas qui mordent (reste ≤ 1) — sinon la rangée est masquée.
          <div style={{ margin: '14px 0 0', padding: '0 20px' }}>
            {isDesktop ? (
              // Desktop : pastilles à largeur naturelle en rangée (place de reste, look d'origine).
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <QuotaStatus status={tightQuota} inline />
              </div>
            ) : (
              // Mobile : deux colonnes égales sur UNE seule ligne (mode compact) → « Heures pleines »
              // et « Heures creuses » côte à côte même sur téléphone étroit (elles se rétrécissent
              // au lieu de déborder), le suffixe de période s'affiche une fois dessous.
              <QuotaStatus status={tightQuota} compact />
            )}
          </div>
        )}

        <div style={{ padding: '16px 20px 0' }}>
          <Segmented<AgendaTab> value={tab} onChange={setTab}
            options={[
              { value: 'calendar', label: 'Calendrier', icon: 'calendar' },
              // ⚠️ Pas de compteur tant que le chargement court : « À venir · 0 » est une
              // AFFIRMATION, et elle est fausse — l'absence de compteur ne dit rien. Se voit
              // en arrivant par `/me/matches`, qui redirige ici : les matchs, chargés à part,
              // affichaient déjà leur total quand les deux autres annonçaient encore zéro.
              { value: 'upcoming', label: 'À venir', icon: 'clock', count: loading ? undefined : upcoming.length },
              { value: 'past', label: 'Passées', icon: 'check', count: loading ? undefined : past.length },
              // Libellé court : à 4 colonnes, « Mes matchs » ne tient pas sous 360 px.
              ...(levelEnabled && token ? [{ value: 'matchs' as const, label: 'Matchs', icon: 'trophy' as const, count: scopedMatches.length }] : []),
            ]} />
        </div>

        {slug && doors && (
          // L'agenda appartient au joueur : il choisit lui-même s'il veut le voir cloisonné
          // à ce club ou en entier. Le choix est mémorisé par club.
          // ⚠️ Masqué quand le club a fermé ses portes vers Palova : l'agenda est alors
          // cloisonné d'office, offrir le choix afficherait un bouton sans effet.
          <div role="radiogroup" aria-label="Portée de l'agenda" style={{ display: 'flex', flexWrap: 'wrap', gap: 7, padding: '12px 20px 0' }}>
            {([['club', 'Ce club'], ['all', 'Tous mes clubs']] as const).map(([value, label]) => {
              const on = scope === value;
              return (
                <SelectionChip key={value} label={label} role="radio" active={on} onClick={() => changeScope(value)} />
              );
            })}
          </div>
        )}

        {!doors && warnOther && otherUpcoming > 0 && (
          // Mur fermé : même annonce, mais SANS le bouton — il rouvrirait la portée que le club
          // vient de fermer. Le club peut couper cette ligne (Réglages → Visibilité).
          <div style={{ margin: '12px 20px 0', fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
            {otherClubsWalledHint(otherUpcoming)}
          </div>
        )}

        {doors && otherUpcoming > 0 && (
          // Portée « ce club » : on signale ce qui est masqué sans nommer les autres clubs,
          // et le lien élargit la portée SUR PLACE (avant, il fallait partir sur la plateforme).
          <div style={{ margin: '12px 20px 0', fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
            {otherClubsHintLabel(otherUpcoming)}{' · '}
            <button onClick={() => changeScope('all')}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: th.textMute, fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>
              Voir tous mes clubs →
            </button>
          </div>
        )}

        {error && <div style={{ ...dangerBanner(th), margin: '14px 20px 0' }}>{error}</div>}
        {loadFailures.length > 0 && (
          <div role="alert" style={{ ...dangerBanner(th), margin: '14px 20px 0' }}>
            <div>Impossible d’actualiser : {loadFailures.join(', ')}. Votre agenda peut être incomplet.</div>
            <button type="button" disabled={refreshing} onClick={() => { if (token) void load(token, false); }}
              style={{ marginTop: 8, border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>
              {refreshing ? 'Actualisation…' : 'Réessayer'}
            </button>
          </div>
        )}
        {refundMsg && <div style={{ margin: '14px 20px 0', background: th.surface, color: th.text, border: `1px solid ${th.line}`, borderRadius: 12, padding: '11px 14px', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600 }}>{refundMsg}</div>}

        {/* ⚠️ HORS du gate `levelEnabled`, et hors de l'onglet Matchs. Un club qui coupe le
            classement laisse des matchs déjà saisis en attente de confirmation : le résultat
            appartient au JOUEUR (PlayerRating n'a pas de clubId — il vaut aussi pour ses autres
            clubs), et le cron le validera d'office sous 72 h. Lui masquer l'écran reviendrait à
            appliquer un score qu'il n'a jamais pu contester. Le bloc se masque tout seul quand
            il n'y a rien (`rows.length === 0` → null), donc il DISPARAÎT en ≤ 72 h sans rien
            faire. « Résultats à SAISIR » reste gaté : créer un match neuf est refusé côté
            serveur (LEVEL_SYSTEM_DISABLED). */}
        {token && !levelEnabled && tab !== 'matchs' && (
          <div style={{ padding: '18px 20px 0' }}>
            <ResultsToConfirm token={token} clubSlug={showAll ? undefined : slug ?? undefined}
              onChanged={() => api.getMyMatches(token).then(setMatches).catch(() => {})} />
          </div>
        )}

        {tab === 'matchs' ? (
          // Les matchs sont le passé de l'agenda : ils ont quitté /parties, qui est désormais
          // la surface de découverte (« ce que je peux rejoindre »).
          <div style={{ padding: '18px 20px 0' }}>
            {token && (
              <>
                <ResultsToConfirm token={token} clubSlug={showAll ? undefined : slug ?? undefined}
                  onChanged={() => api.getMyMatches(token).then(setMatches).catch(() => {})} />
                <ResultsToRecord token={token} clubSlug={showAll ? undefined : slug ?? undefined}
                  onRecorded={() => api.getMyMatches(token).then(setMatches).catch(() => {})} />
                <MyMatchesList matches={scopedMatches} token={token}
                  onChanged={() => api.getMyMatches(token).then(setMatches).catch(() => {})} />
              </>
            )}
          </div>
        ) : tab === 'calendar' ? (
          <div style={{ padding: '18px 20px 0' }}>
            {loading ? (
              <div style={{ padding: '30px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
            ) : (
              <>
                <MonthCalendar
                  year={ym.year} month={ym.month} byDay={byDay}
                  selected={selectedDay} todayKey={todayKey()}
                  onSelect={setSelectedDay}
                  onNavigate={(delta) => setYm((v) => addMonths(v.year, v.month, delta))}
                />
                {(loadFailures.length === 0 || (byDay.get(selectedDay)?.length ?? 0) > 0) && <DayPanel
                  dayKey={selectedDay}
                  entries={byDay.get(selectedDay) ?? []}
                  localSlug={slug ?? null}
                  token={token}
                  now={now ?? Date.now()}
                  onCancel={setConfirmCancel}
                  onLeave={setConfirmLeave}
                  onPlayersChanged={() => { if (token) refreshReservations(token); }}
                  onOpenChat={setChatFor}
                  onReserve={() => router.push(reserveHref)}
                  reserveLabel={slug ? 'Réserver un créneau' : 'Trouver un club'}
                  canRecord={(r) => now != null && canRecordResult(r, new Date(now)) && !matchFor(r.id)}
                  onRecordResult={levelEnabled ? (r) => setRecordingFor(r) : undefined}
                  matchStatusFor={(rid) => matchFor(rid)?.status}
                  showSport={showSport}
                  viewerUserId={viewerUserId}
                />}
              </>
            )}
          </div>
        ) : (
        <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 13, alignItems: 'start', padding: '18px 20px 0' }}>
          {loading ? (
            <div style={{ gridColumn: '1 / -1', padding: '30px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
          ) : list.length === 0 ? (
            <div style={{ gridColumn: '1 / -1', padding: '24px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
              {loadFailures.length > 0 ? 'Les données disponibles ne permettent pas de confirmer que votre agenda est vide.' : tab === 'upcoming' ? 'Rien à venir.' : 'Rien de passé.'}
              {tab === 'upcoming' && (
                <div style={{ marginTop: 12 }}>
                  <button onClick={() => router.push(reserveHref)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text, textDecoration: 'underline', textUnderlineOffset: 3 }}>{slug ? 'Réserver un créneau' : 'Trouver un club'}</button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* `agendaKey`, jamais `kind-id` : une inscription à une SÉRIE de cours rend une
                  ligne par séance, toutes avec le même enrollmentId. Le calendrier passait déjà
                  par ce helper ; cette liste ne l'avait pas suivi et React omettait des séances. */}
              {list.map((it) => (
                <div key={agendaKey(it)}
                  id={it.kind === 'reservation' ? `resa-${it.r.id}` : undefined}
                  style={{
                    borderRadius: 20, transition: 'box-shadow .6s ease',
                    boxShadow: it.kind === 'reservation' && it.r.id === highlightResa ? `0 0 0 3px ${th.accent}` : 'none',
                  }}>
                  <AgendaEntryCard
                    item={it}
                    now={now ?? Date.now()}
                    localSlug={slug ?? null}
                    token={token}
                    onCancel={setConfirmCancel}
                    onLeave={setConfirmLeave}
                    onPlayersChanged={() => { if (token) refreshReservations(token); }}
                    onOpenChat={setChatFor}
                    canRecord={(r) => now != null && canRecordResult(r, new Date(now)) && !matchFor(r.id)}
                    onRecordResult={levelEnabled ? (r) => setRecordingFor(r) : undefined}
                    existingMatchStatus={it.kind === 'reservation' ? matchFor(it.r.id)?.status : undefined}
                    showSport={showSport}
                    viewerUserId={viewerUserId}
                  />
                </div>
              ))}
              {tab === 'past' && pastVisible < past.length && (
                <button onClick={() => setPastVisible((v) => v + PAST_PAGE_SIZE)} style={{
                  gridColumn: '1 / -1', marginTop: 4, width: '100%', padding: '10px 0', borderRadius: 10,
                  border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer',
                  fontFamily: th.fontUI, fontWeight: 600,
                }}>Charger plus</button>
              )}
            </>
          )}
        </div>
        )}
      </div>

      {confirmCancel && (
        <ConfirmDialog
          title="Annuler la réservation ?"
          detail={
            <>
              {confirmCancel.resource.name} · {fmtDate(confirmCancel.startTime, confirmCancel.resource.club.timezone)}
              {' · '}
              {fmtHour(confirmCancel.startTime, confirmCancel.resource.club.timezone)}–{fmtHour(confirmCancel.endTime, confirmCancel.resource.club.timezone)}
            </>
          }
          message={
            <>
              Cette action est définitive : le créneau sera remis à disposition des autres joueurs.
              {(() => {
                const countdown = cancellationCountdownLabel(confirmCancel, now ?? Date.now());
                return countdown ? <><br /><strong style={{ color: th.text }}>{countdown}</strong></> : null;
              })()}
            </>
          }
          confirmLabel="Annuler la réservation"
          cancelLabel="Retour"
          busy={cancelling}
          onConfirm={() => cancel(confirmCancel)}
          onCancel={() => setConfirmCancel(null)}
        />
      )}
      {confirmLeave && (
        <ConfirmDialog
          title="Quitter cette partie ?"
          detail={
            <>
              {confirmLeave.resource.name} · {fmtDate(confirmLeave.startTime, confirmLeave.resource.club.timezone)}
              {' · '}
              {fmtHour(confirmLeave.startTime, confirmLeave.resource.club.timezone)}–{fmtHour(confirmLeave.endTime, confirmLeave.resource.club.timezone)}
            </>
          }
          message="Votre place sera libérée pour un autre joueur. La réservation, elle, reste en place."
          confirmLabel="Quitter la partie"
          cancelLabel="Retour"
          busy={cancelling}
          onConfirm={() => leave(confirmLeave)}
          onCancel={() => setConfirmLeave(null)}
        />
      )}
      {recordingFor && token && (
        <MatchResultModal
          reservationId={recordingFor.id}
          players={recordingFor.participants ?? []}
          initialTeams={Object.fromEntries(
            (recordingFor.participants ?? [])
              .filter((p) => p.team === 1 || p.team === 2)
              .map((p) => [p.userId, p.team as 1 | 2]),
          )}
          token={token}
          context={{ whenIso: recordingFor.startTime, tz: recordingFor.resource.club.timezone, courtName: recordingFor.resource.name }}
          locked={recordingFor.visibility === 'PUBLIC'}
          competitive={recordingFor.competitive ?? true}
          onClose={() => setRecordingFor(null)}
          onSaved={() => { setRecordingFor(null); api.getMyMatches(token).then(setMatches).catch(() => {}); }}
        />
      )}
      {chatFor && token && (
        <OpenMatchChatSheet
          slug={chatFor.resource.club.slug} token={token} reservationId={chatFor.id}
          viewerUserId={viewerUserId}
          onClose={() => setChatFor(null)}
        />
      )}
    </Screen>
  );
}
