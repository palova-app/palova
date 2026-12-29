'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { api, ClubDetail, ClubAvailability, TimeSlot, MemberPackage, MyQuotaStatus, PlayingSide, Subscription, clubAvailabilityStreamUrl } from '@/lib/api';
import { clubStripeActive } from '@/lib/caisse/payments';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { coverageType, courtFormat, hasCourtAttributes, playerCount, LIGHTING_BADGE, lightingIsInformative } from '@/lib/booking/courtType';
import { effectiveDurations, defaultDuration, durationLabel } from '@/lib/booking/duration';
import { Screen } from '@/components/ui/Screen';
import { PillTabs } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import BookingModal from '@/components/booking/BookingModal';
import DateSelector from '@/components/booking/DateSelector';
import { bookingWindow, addDaysToKey, dayKeyInTz, nextOpening, releaseRuleLabel, type NextOpening } from '@/lib/booking/bookingWindow';
import { pluralNoun } from '@/lib/admin/onboarding';
import { nounForms, resourceWord, resourcesHeading } from '@/lib/booking/resourceNoun';
import { ClubNav } from '@/components/layout/ClubNav';
import { QuotaStatus } from '@/components/quota/QuotaStatus';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { SportPicker } from '@/components/booking/SportPicker';
import { ReserveStyles } from '@/components/booking/ReserveStyles';
import { splitPastSlots, scarcityLabel, RESERVE_VIEW_KEY, type ReserveView } from '@/lib/booking/reserveView';
import { tightQuotaOnly } from '@/lib/booking/reservations';
import { ViewToggle } from '@/components/booking/ViewToggle';
import { SportGrid } from '@/components/booking/SportGrid';
import { MatchAlertSheet } from '@/components/match/MatchAlertSheet';
import { SlotAlertSheet } from '@/components/booking/SlotAlertSheet';
import { AuthPromptDialog } from '@/components/match/AuthPromptDialog';
import { SlotAlertsPanel } from '@/components/booking/SlotAlertsPanel';
import { FiltersToggle } from '@/components/ui/FiltersToggle';
import { loadReserveAlertsOpenPref, saveReserveAlertsOpenPref, slotAlertRowLabel } from '@/lib/booking/slotAlerts';
import { Snackbar } from '@/components/ui/Snackbar';
import type { SlotAlert } from '@/lib/api';
import { alertWindowForSlot, alertHourBounds, alertRowLabel } from '@/lib/match/matchAlerts';
import { applySlotEvent, type SlotStreamEvent } from '@/lib/booking/reserveLive';
import { LiveDot } from '@/components/booking/LiveDot';
import { OpeningPanel, OpeningBanner } from '@/components/booking/OpeningCountdown';
import { CourtSheet } from '@/components/court/CourtSheet';
import { CourtProfileLink } from '@/components/court/CourtProfileLink';

/** Jour courant au club. ⚠️ Jamais `toISOString()` : entre minuit et 1 h (2 h l'été), le jour UTC est encore la veille. */
function todayISO(tz: string): string { return dayKeyInTz(new Date(), tz); }


function formatHour(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}

/** « jeu. 14 août · 14h00 » — le créneau rappelé au visiteur dans l'invite de compte. */
function slotWhenLabel(iso: string, tz: string): string {
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', timeZone: tz }).format(new Date(iso));
  return `${day} · ${formatHour(iso, tz)}`;
}

function fmtDayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
}

/** « mer. 9 sept. » — pour un libellé de bouton, qui ne doit pas se replier sur deux lignes. */
function fmtDayShort(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d));
}

// Expérience de réservation du club — rendue sur /reserver (la racine du sous-domaine affiche le Club-house).
// Coiffée par la barre de nav club (ClubNav) ; onglet interne « réserver » / « terrains ».
export function ClubReserve({ club }: { club: ClubDetail }) {
  const { th } = useTheme();
  const router = useRouter();
  const { token, ready: authReady } = useAuth();
  // Sports réservables = ceux qui ont au moins un terrain actif. Un sport configuré sans
  // terrain (ex. Tennis sans court) n'a rien à réserver → on ne l'affiche pas sur Réserver.
  const bookableSports = useMemo(() => club.clubSports.filter((cs) => cs.resources.length > 0), [club.clubSports]);
  // Sélection multi-sports (ids de clubSport, ordre du club). null = pas encore résolue
  // (on évite d'afficher le mauvais sport le temps de lire le profil). Jamais vide une fois résolue.
  const SPORTS_KEY = `palova:reserve-sports:${club.id}`;
  // Club mono-sport : on résout tout de suite (pas de localStorage/profil à attendre,
  // pure dérivation des props → sûr pour l'hydratation). Multi-sport : null → résolu par l'effet.
  const [selectedSportIds, setSelectedSportIds] = useState<string[] | null>(
    () => (bookableSports.length === 1 && bookableSports[0]?.id ? [bookableSports[0].id] : null),
  );
  // Persiste un changement manuel (l'utilisateur a coché/décoché) et le mémorise par club.
  const changeSports = (ids: string[]) => {
    setSelectedSportIds(ids);
    try { localStorage.setItem(SPORTS_KEY, JSON.stringify(ids)); } catch { /* localStorage indispo */ }
  };
  const [date, setDate]         = useState(todayISO(club.timezone));
  // Durée choisie PAR sport (clé = clubSport.id) : chaque sport propose ses propres durées.
  const [durationBySport, setDurationBySport] = useState<Record<string, number>>(
    () => Object.fromEntries(bookableSports.map((cs) => [cs.id, defaultDuration(effectiveDurations(cs.durationsMin, cs.sport.defaultDurationsMin))])),
  );
  const [availBySport, setAvailBySport]     = useState<Record<string, ClubAvailability[]>>({});
  const [loadingBySport, setLoadingBySport] = useState<Record<string, boolean>>({});
  const [errorBySport, setErrorBySport]     = useState<Record<string, boolean>>({});
  const [booking, setBooking]   = useState<{ resourceId: string; price: string; slot: TimeSlot; duration: number; format?: string; sportKey?: string; resourceName?: string } | null>(null);
  // Feuille d'alerte de PARTIE, atteinte seulement par le repli padel de la feuille de créneau.
  const [alertSheet, setAlertSheet] = useState<{ date: string; from: string; to: string } | null>(null);
  // Alerte de CRÉNEAU (« prévenez-moi si un terrain se libère ») : c'est désormais ce que
  // propose le tap sur un créneau barré, tous sports — l'alerte de PARTIE reste joignable
  // depuis le repli padel de cette feuille. `sportKey` n'est porté que pour ce repli.
  const [slotAlertSheet, setSlotAlertSheet] = useState<{ date: string; from: string; to: string; sportKey?: string } | null>(null);
  const [slotAlerts, setSlotAlerts] = useState<SlotAlert[]>([]);
  // Replié par défaut (clé dédiée `palova:reserve-alerts-open`), comme le panneau de /parties.
  // Restauré en effet, jamais en init paresseux : pas de lecture localStorage au rendu.
  const [alertsOpen, setAlertsOpen] = useState(false);
  useEffect(() => { setAlertsOpen(loadReserveAlertsOpenPref()); }, []);
  const toggleAlerts = () => setAlertsOpen((o) => { saveReserveAlertsOpenPref(!o); return !o; });
  // Accusé de réception d'une création : toast nommant la fenêtre posée + panneau OUVERT sur
  // la nouvelle pastille, surlignée. Sans ça la feuille se refermait sans un mot, sur une
  // grille inchangée — rien ne disait que l'alerte existait, ni où la retrouver.
  const [alertFlash, setAlertFlash] = useState<{ id: string; label: string } | null>(null);
  const announceAlert = (id: string, label: string) => {
    setAlertsOpen(true);
    saveReserveAlertsOpenPref(true); // ouvert PAR le geste : la préférence suit, comme au tap
    setAlertFlash({ id, label });
  };
  // Feuille fiche de terrain (ⓘ à côté du nom, vue cartes et vue grille).
  const [courtSheetId, setCourtSheetId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  // Repli des créneaux du jour déjà commencés, par terrain (clé = resource.id). Réinitialisé au
  // changement de date (le passé n'existe que le jour même).
  const [expandedPast, setExpandedPast] = useState<Record<string, boolean>>({});
  // Journée terminée : le panneau « Voir demain » remplace la liste ; « Revoir les créneaux passés » la rend (par sport).
  const [dayOverOpen, setDayOverOpen] = useState<Record<string, boolean>>({});
  // Vue d'affichage des créneaux : cartes par terrain (défaut) ou grille (matrice). Le premier
  // rendu est TOUJOURS 'cards' (pas de localStorage dans l'initializer → pas de mismatch
  // d'hydratation) ; la valeur mémorisée est lue au montage.
  const [view, setView] = useState<ReserveView>('cards');
  // Résumé d'un règlement par solde prépayé (moyen + restant), affiché sous la bannière de confirmation.
  const [confirmedNote, setConfirmedNote] = useState<string | null>(null);
  const [isSub, setIsSub]       = useState(false);
  // Lien profond depuis le Club-house : ?resource=<id>&start=<ISO> pré-ouvre la confirmation.
  const [deepSlot, setDeepSlot] = useState<{ resourceId: string; start: string } | null>(null);
  // Créneau tapé par un visiteur SANS compte : porte l'invite d'inscription (cf. `onSlot`).
  const [authPrompt, setAuthPrompt] = useState<{ resourceId: string; startTime: string; resourceName?: string } | null>(null);
  // Soldes prépayés du joueur sur ce club (chips + option de paiement à la confirmation).
  const [myPackages, setMyPackages] = useState<MemberPackage[]>([]);
  // Le club a-t-il déjà la carte du joueur (empreinte no-show) → pas de réenregistrement.
  const [hasCardOnFile, setHasCardOnFile] = useState(false);
  // Abonnements actifs du joueur sur ce club (chip « Abonné » + couverture à la confirmation).
  const [mySubs, setMySubs] = useState<Subscription[]>([]);
  // Côté de jeu déclaré du joueur — sert le rattrapage de `BookingModal`.
  // ⚠️ Chargement DÉDIÉ et INCONDITIONNEL : le `getMyProfile` du sport préféré, plus bas, ne
  // garde que ce sport ET ne s'exécute pas du tout quand le sport est déjà mémorisé en
  // localStorage — c'est-à-dire pour tout joueur qui revient, donc la quasi-totalité d'entre eux.
  // ⚠️ `undefined` (pas encore chargé) ≠ `null` (chargé, rien de déclaré) : `BookingModal` ne
  // pose la question que sur `null`.
  const [mySide, setMySide] = useState<PlayingSide | null | undefined>(undefined);
  useEffect(() => {
    if (!token) { setMySide(undefined); return; }
    api.getMyProfile(token).then((p) => setMySide(p.playingSide ?? null)).catch(() => setMySide(null));
  }, [token]);
  // Bornes de la grille des feuilles d'alerte, dérivées par le SERVEUR des horaires effectifs
  // des terrains (`club.alertHours`). Partagées par le pré-remplissage et les deux feuilles.
  const alertBounds = useMemo(() => alertHourBounds(club.alertHours), [club.alertHours]);
  // Desktop : rangée de quotas défilante ; mobile : deux colonnes égales sur une ligne (compact).
  const isDesktop = useIsDesktop(700);
  // État des quotas de réservation du joueur (compteur « 3/5 ») — null si pas de quota.
  const [quotaStatus, setQuotaStatus] = useState<MyQuotaStatus | null>(null);
  const refreshQuota = useCallback(() => {
    if (!token) { setQuotaStatus(null); return; }
    api.getMyQuotaStatus(club.slug, token).then(setQuotaStatus).catch(() => setQuotaStatus(null));
  }, [token, club.slug]);
  // Ref des durées courantes : l'effet [date] recharge chaque sport à SA durée sans relancer
  // tous les sports quand une seule durée change.
  const durationsRef = useRef(durationBySport);
  durationsRef.current = durationBySport;

  const windowDays  = isSub ? club.memberBookingDays : club.publicBookingDays;
  const releaseHour = isSub ? club.memberReleaseHour : club.publicReleaseHour;
  const win = bookingWindow(new Date(), club.timezone, windowDays, club.bookingReleaseMode, releaseHour);
  const nowMs = Date.now(); // masque les créneaux du jour déjà commencés

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const resource = p.get('resource'); const start = p.get('start');
    if (resource && start && !isNaN(new Date(start).getTime())) {
      setDeepSlot({ resourceId: resource, start });
      setDate(dayKeyInTz(new Date(start), club.timezone));
    }
  }, [club.timezone]);

  // Statut d'abonné en lecture seule : l'abonnement est attribué par le club
  // (back-office). Sert à connaître la fenêtre de réservation du joueur.
  useEffect(() => {
    if (!token) { setIsSub(false); return; }
    api.getMyMemberships(token).then((ms) => setIsSub(ms.some((m) => m.clubId === club.id && m.isSubscriber))).catch(() => {});
  }, [token, club.id]);

  useEffect(() => {
    if (!token) { setMyPackages([]); setHasCardOnFile(false); return; }
    api.getMyClubPackages(club.slug, token).then(setMyPackages).catch(() => setMyPackages([]));
    api.getMyCardStatus(club.slug, token).then((s) => setHasCardOnFile(s.hasCardOnFile)).catch(() => {});
  }, [token, club.slug]);

  useEffect(() => {
    if (!token) { setMySubs([]); return; }
    api.getMyClubSubscriptions(club.slug, token).then(setMySubs).catch(() => setMySubs([]));
  }, [token, club.slug]);

  const loadSlotAlerts = useCallback(() => {
    if (!token) { setSlotAlerts([]); return; }
    api.listMySlotAlerts(club.slug, token).then(setSlotAlerts).catch(() => setSlotAlerts([]));
  }, [token, club.slug]);
  useEffect(() => { loadSlotAlerts(); }, [loadSlotAlerts]);

  const handleDeleteSlotAlert = async (id: string) => {
    if (!token) return;
    setSlotAlerts((xs) => xs.filter((x) => x.id !== id)); // optimiste
    try { await api.deleteSlotAlert(club.slug, id, token); } catch { loadSlotAlerts(); }
  };

  useEffect(() => { refreshQuota(); }, [refreshQuota]);
  useEffect(() => { setExpandedPast({}); }, [date]);

  useEffect(() => {
    try { const v = localStorage.getItem(RESERVE_VIEW_KEY(club.id)); if (v === 'grid' || v === 'cards') setView(v); } catch { /* localStorage indispo */ }
  }, [club.id]);
  const changeView = (v: ReserveView) => {
    setView(v);
    try { localStorage.setItem(RESERVE_VIEW_KEY(club.id), v); } catch { /* localStorage indispo */ }
  };

  // Résolution de la sélection initiale, sans saut (client only → pas de mismatch d'hydratation) :
  // 1) localStorage (ids encore proposés) → 2) sport préféré si connecté → 3) clubSports[0].
  // On attend que authReady soit true pour connaître le token définitif avant de résoudre.
  useEffect(() => {
    if (selectedSportIds !== null) return; // déjà résolu
    if (!authReady) return; // attendre que le cookie ait été lu
    const valid = (ids: string[]) => ids.filter((id) => bookableSports.some((cs) => cs.id === id));
    try {
      const raw = localStorage.getItem(SPORTS_KEY);
      if (raw) { const ids = valid(JSON.parse(raw)); if (ids.length) { setSelectedSportIds(ids); return; } }
    } catch { /* localStorage indispo */ }
    const fallback = bookableSports[0]?.id ? [bookableSports[0].id] : [];
    if (token) {
      api.getMyProfile(token).then((p) => {
        const match = bookableSports.find((cs) => cs.sport.key === p.preferredSport?.key);
        setSelectedSportIds(match ? [match.id] : fallback);
      }).catch(() => setSelectedSportIds(fallback));
    } else {
      setSelectedSportIds(fallback);
    }
  }, [token, authReady, bookableSports, SPORTS_KEY, selectedSportIds]);

  const loadSport = useCallback(async (clubSportId: string, dur: number, dateArg: string) => {
    setLoadingBySport((s) => ({ ...s, [clubSportId]: true }));
    try {
      const a = await api.getClubAvailability(club.slug, dateArg, dur, clubSportId);
      setAvailBySport((s) => ({ ...s, [clubSportId]: a }));
      setErrorBySport((s) => ({ ...s, [clubSportId]: false }));
    } catch {
      setAvailBySport((s) => ({ ...s, [clubSportId]: [] }));
      setErrorBySport((s) => ({ ...s, [clubSportId]: true }));
    } finally { setLoadingBySport((s) => ({ ...s, [clubSportId]: false })); }
  }, [club.slug]);

  const reloadAll = useCallback(() => {
    for (const cs of bookableSports) loadSport(cs.id, durationsRef.current[cs.id], date);
  }, [bookableSports, loadSport, date]);

  useEffect(() => { reloadAll(); }, [reloadAll]);

  // Flux SSE des disponibilités du club : la grille vit toute seule (patch local),
  // le F5 devient inutile. 'reconnecting' = EventSource en re-tentative native.
  const [liveStatus, setLiveStatus] = useState<'live' | 'reconnecting'>('live');
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadAllRef = useRef(reloadAll);
  reloadAllRef.current = reloadAll;

  // Une EventSource par onglet sur l'onglet Réserver. Patch local pour held/confirmed ;
  // released → refetch débouncé (le cache serveur, invalidé avant broadcast, est frais).
  // Jamais de onerror→close : reconnexion native, puis resync au retour.
  useEffect(() => {
    let wasDown = false;
    const es = new EventSource(clubAvailabilityStreamUrl(club.slug));
    es.onmessage = (msg) => {
      let ev: SlotStreamEvent;
      try { ev = JSON.parse(msg.data); } catch { return; }
      setAvailBySport((prev) => {
        const { next, needsRefetch } = applySlotEvent(prev, ev);
        if (needsRefetch && !refetchTimer.current) {
          refetchTimer.current = setTimeout(() => {
            refetchTimer.current = null;
            reloadAllRef.current();
          }, 500);
        }
        return next;
      });
    };
    es.onerror = () => { wasDown = true; setLiveStatus('reconnecting'); };
    es.onopen = () => {
      setLiveStatus('live');
      if (wasDown) { wasDown = false; reloadAllRef.current(); } // resync post-coupure
    };
    return () => {
      es.close();
      if (refetchTimer.current) { clearTimeout(refetchTimer.current); refetchTimer.current = null; }
    };
  }, [club.slug]);

  // Rendez-vous d'ouverture : prochaine bascule de la fenêtre DU JOUEUR (abonné ou non).
  // Horloge d'affichage (1 tick/s), posée en effet — jamais de Date.now() au rendu initial
  // (hydration-safe : `clock` démarre à null, rien de daté n'est affiché avant le 1er tick).
  const [clock, setClock] = useState<number | null>(null);
  const [lockedSelected, setLockedSelected] = useState(false);
  const [justOpenedDay, setJustOpenedDay] = useState<string | null>(null);
  // Cible d'ouverture : calculée une fois (au montage / si les paramètres de fenêtre
  // changent), PUIS seulement après avoir été franchie — jamais recalculée à chaque tick
  // d'horloge (nextOpening(now) renvoie TOUJOURS un instant futur ; la recalculer à chaque
  // tick ferait fuir la cible devant `clock` et la bascule ne se déclencherait jamais).
  const [openingTarget, setOpeningTarget] = useState<NextOpening | null>(null);
  const openingTargetRef = useRef<NextOpening | null>(null);
  openingTargetRef.current = openingTarget;
  const lockedSelectedRef = useRef(lockedSelected);
  lockedSelectedRef.current = lockedSelected;

  useEffect(() => {
    setOpeningTarget(nextOpening(new Date(), club.timezone, windowDays, club.bookingReleaseMode, releaseHour));
  }, [club.timezone, windowDays, club.bookingReleaseMode, releaseHour]);

  // Horloge + détection du franchissement : UN SEUL intervalle long-vécu (pas un effet
  // relancé à chaque tick, qui annulerait un jitter en attente sans jamais le reprogrammer).
  useEffect(() => {
    let firing: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const now = Date.now();
      setClock(now);
      const target = openingTargetRef.current;
      if (firing || !target || now < target.opensAtMs) return;
      const openedDay = target.dayKey;
      // Jitter aléatoire 0-3 s : étale la pointe de F5/refetch au lieu que tout le monde
      // tape la même seconde.
      firing = setTimeout(() => {
        firing = null;
        reloadAllRef.current();
        setJustOpenedDay(openedDay);
        if (lockedSelectedRef.current) { setLockedSelected(false); setDate(openedDay); }
        setOpeningTarget(nextOpening(new Date(), club.timezone, windowDays, club.bookingReleaseMode, releaseHour));
      }, Math.round(Math.random() * 3_000));
    };
    tick();
    const id = setInterval(tick, 1_000);
    return () => { clearInterval(id); if (firing) clearTimeout(firing); };
  }, [club.timezone, windowDays, club.bookingReleaseMode, releaseHour]);

  const bannerVisible = openingTarget !== null && clock !== null && !lockedSelected
    && clock < openingTarget.opensAtMs && openingTarget.opensAtMs - clock < 3_600_000;

  // Ce que le panneau d'attente annonce EN PLUS du rendez-vous. La règle de mise en vente du
  // club n'était écrite sur AUCUNE surface joueur (seule l'aide admin la mentionne) : un
  // cadenas sans explication passe pour une panne.
  const openingRule = releaseRuleLabel(club.bookingReleaseMode, windowDays, releaseHour);
  // « 3 terrains de padel » — sur les sports RÉELLEMENT sélectionnés : le sélecteur de sport
  // reste affiché pendant l'attente, le panneau doit dire ce qu'il montre.
  // ⚠️ Aucun prix ici : `Resource.price` est le tarif plein, donc « à partir de » serait
  // annoncé TROP CHER dès qu'une heure creuse ou une promo s'applique — et le prix se lit sur
  // la grille dès l'ouverture. Mémoïsé : ce composant se rend une fois par seconde.
  const openingWhat = useMemo(() => {
    const sel = bookableSports.filter((cs) => selectedSportIds?.includes(cs.id));
    const courts = sel.reduce((n, cs) => n + cs.resources.length, 0);
    if (courts === 0) return null;
    if (sel.length === 1) {
      const noun = (sel[0].sport.resourceNoun || 'terrain').toLowerCase();
      return `${courts} ${pluralNoun(noun, courts)} de ${sel[0].sport.name.toLowerCase()} à réserver ce jour-là.`;
    }
    // Plusieurs sports : le mot de CHACUN (« terrains & simulateurs »), jamais « terrains » pour tous.
    return `${courts} ${resourcesHeading(sel.map((cs) => cs.sport.resourceNoun)).toLowerCase()} à réserver ce jour-là (${sel.map((cs) => cs.sport.name).join(', ')}).`;
  }, [bookableSports, selectedSportIds]);
  // L'avance des abonnés — c'est exactement ce que l'abonnement achète, et le panneau
  // d'attente est le seul moment où l'information a de la valeur. Un FAIT, sans lien : rien
  // ne garantit que le club expose une offre publiquement.
  const openingMemberDays = !isSub && club.memberBookingDays > windowDays ? club.memberBookingDays : null;

  const changeDuration = (clubSportId: string, dur: number) => {
    setDurationBySport((s) => ({ ...s, [clubSportId]: dur }));
    loadSport(clubSportId, dur, date);
  };

  // Consomme le lien profond dès que la section du sport du terrain est chargée : créneau
  // encore libre → pré-ouvre la confirmation (à la durée du sport) ; sinon page normale.
  useEffect(() => {
    if (!deepSlot || !token) return;
    for (const cs of bookableSports) {
      const res = (availBySport[cs.id] ?? []).find((a) => a.resource.id === deepSlot.resourceId);
      const slot = res?.slots.find((s) => s.startTime === deepSlot.start && s.available);
      if (res && slot) {
        // ajoute le sport du créneau ciblé à la sélection courante (sans l'écraser) pour le rendre visible
        setSelectedSportIds((cur) => (cur && cur.includes(cs.id)) ? cur : [...(cur ?? []), cs.id]);
        setBooking({ resourceId: res.resource.id, price: slot.price, slot, duration: durationBySport[cs.id], format: typeof res.resource.attributes?.format === 'string' ? res.resource.attributes.format : undefined, sportKey: cs.sport.key, resourceName: res.resource.name });
        setDeepSlot(null);
        return;
      }
    }
  }, [deepSlot, availBySport, token, bookableSports, durationBySport]);

  const onSlot = (resourceId: string, price: string, slot: TimeSlot, duration: number, format?: string, sportKey?: string, resourceName?: string) => {
    // ⚠️ Anonyme : on EXPLIQUE, on ne renvoie pas. Une redirection sèche vers /login (le
    // comportement d'avant) laissait le visiteur sans un mot sur ce qu'on lui demandait, et
    // surtout lui faisait perdre le créneau qu'il venait de choisir. L'invite porte le lien
    // profond du créneau en `next` : après inscription ou connexion, la confirmation se
    // rouvre exactement dessus (cf. l'effet `deepSlot`).
    if (!token) { setAuthPrompt({ resourceId, startTime: slot.startTime, resourceName }); return; }
    setBooking({ resourceId, price, slot, duration, format, sportKey, resourceName });
  };

  /** `/reserver?resource=…&start=…` — le lien profond que consomme l'effet `deepSlot`. */
  const authNext = authPrompt
    ? encodeURIComponent(`/reserver?resource=${authPrompt.resourceId}&start=${authPrompt.startTime}`)
    : '';

  // Un créneau pris ouvre le choix alerte / liste d’attente avec son intervalle exact.
  const onTakenSlot = useCallback((startIso: string, endIso: string, sportKey?: string) => {
    if (!token) return; // anonyme : pas d'alerte (le bouton n'apparaît pas)
    // Mes demandes adapte ensuite cet intervalle au type de recherche choisi.
    const params = new URLSearchParams({ new: '1', start: startIso, end: endIso, ...(sportKey ? { sport: sportKey } : {}) });
    router.push('/me/demandes?' + params.toString());
  }, [token, router]);

  // Quotas : n'afficher que les classes qui mordent (reste ≤ 1) — sinon c'est du bruit
  // permanent. `quotaStatus` complet reste passé à BookingModal (gate propre au créneau).
  const tightQuota = tightQuotaOnly(quotaStatus);

  return (
    <Screen>
      <div className="reserve-page" style={{ paddingBottom: 40 }}>
        <ReserveStyles />
        <ClubNav club={club} />
        <h1 className="sr-only">Réserver un terrain</h1>

        {tightQuota && (
          // Quotas seuls, et seulement ceux qui mordent (reste ≤ 1) — sinon rien : montrer un
          // compteur confortable en continu est du bruit. Porte-monnaie/carnets et abonnement
          // vivent déjà dans le menu profil (pas de doublon ici — ils restent chargés pour
          // BookingModal : payer avec son solde, couverture abo).
          isDesktop ? (
            // Desktop : rangée défilante, pastilles à largeur naturelle, fondu au bord droit
            // (swipe), suffixe de période dans chaque jauge.
            <div style={{ margin: '14px 0 0', position: 'relative' }}>
              <div data-testid="balances-row" className="sp-scroll-x" style={{ display: 'flex', gap: 10, padding: '0 20px' }}>
                <QuotaStatus status={tightQuota} inline />
              </div>
              <div aria-hidden="true" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: 28, background: `linear-gradient(90deg, ${th.bg}00, ${th.bg})`, pointerEvents: 'none' }} />
            </div>
          ) : (
            // Mobile : deux colonnes égales sur UNE seule ligne (compact) → « Heures pleines » et
            // « Heures creuses » en entier, jamais coupé, suffixe mutualisé dessous.
            <div data-testid="balances-row" style={{ margin: '14px 0 0', padding: '0 20px' }}>
              <QuotaStatus status={tightQuota} compact />
            </div>
          )
        )}

        {confirmed && (
          <div style={{ margin: '14px 20px 0', display: 'flex', alignItems: 'flex-start', gap: 10, background: th.accent, color: th.onAccent, borderRadius: 14, padding: '12px 14px' }}>
            <Icon name="check" size={18} color={th.onAccent} stroke={2.4} />
            <div>
              <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>Réservation confirmée !</span>
              {confirmedNote && (
                <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 500, opacity: 0.92, marginTop: 2 }}>{confirmedNote}</div>
              )}
            </div>
          </div>
        )}

        <>
            <section className="reserve-controls" aria-label="Choisir ses créneaux">
            <div className="reserve-calendar">
              <DateSelector
                value={date}
                onChange={(d) => { setDate(d); setLockedSelected(false); setJustOpenedDay(null); }}
                days={7}
                maxKey={win.maxDayKey}
                lockedKey={openingTarget?.dayKey}
                onSelectLocked={() => setLockedSelected(true)}
                lockedActive={lockedSelected}
              />
            </div>

            {bannerVisible && openingTarget && (
              <div style={{ padding: '10px 20px 0' }}>
                <OpeningBanner dayLabel={fmtDayLabel(openingTarget.dayKey)} opensAtMs={openingTarget.opensAtMs} nowMs={clock!} tz={club.timezone} />
              </div>
            )}
            {justOpenedDay && !lockedSelected && date !== justOpenedDay && (
              <div style={{ padding: '10px 20px 0' }}>
                <OpeningBanner
                  dayLabel={fmtDayLabel(justOpenedDay)}
                  opensAtMs={0} nowMs={1} tz={club.timezone}
                  onGoToDay={() => { setDate(justOpenedDay); setJustOpenedDay(null); }}
                />
              </div>
            )}

            {/* rangée : sélecteur de sport (si plusieurs sports) à gauche, bascule de vue à droite.
                Masquée si le club n'a aucun terrain réservable (rien à afficher/basculer). */}
            {bookableSports.length > 0 && (
              <div className="reserve-toolbar">
                {bookableSports.length > 1 && selectedSportIds !== null ? (
                  <SportPicker
                    variant="reservation"
                    sports={bookableSports.map((cs) => ({ id: cs.id, name: cs.sport.name, icon: cs.sport.icon }))}
                    selectedIds={selectedSportIds}
                    onChange={changeSports}
                  />
                ) : <span aria-hidden="true" />}
                <div className="reserve-toolbar-actions">
                  {token && (
                    // marginRight négatif : FiltersToggle porte son propre padding droit de 20px
                    // (il est conçu pour vivre dans une rangée SANS padding, cf. /parties) — sans
                    // ça il décollerait du bord par rapport à LiveDot et ViewToggle.
                    <div style={{ marginRight: -20 }}>
                      <FiltersToggle count={slotAlerts.length} open={alertsOpen} onToggle={toggleAlerts}
                        controlsId="reserve-alerts-panel" label="Alertes" icon="bell" />
                    </div>
                  )}
                  <LiveDot status={liveStatus} />
                  <ViewToggle value={view} onChange={changeView} />
                </div>
              </div>
            )}
            {token && alertsOpen && (
              <div id="reserve-alerts-panel" style={{ padding: '10px 20px 16px' }}>
                <SlotAlertsPanel alerts={slotAlerts} timezone={club.timezone}
                  highlightId={alertFlash?.id}
                  onDeleteAlert={handleDeleteSlotAlert}
                  onCreateAlert={() => setSlotAlertSheet({ date: todayISO(club.timezone), from: '18:00', to: '21:00' })} />
              </div>
            )}
            </section>
            {!lockedSelected && bookableSports.length > 0 && (
              <div className="reserve-results-head">
                <p className="reserve-day">{fmtDayLabel(date)}</p>
                <div className="reserve-legend" aria-label="Légende des créneaux">
                  <span><i className="reserve-legend-free" aria-hidden="true" />Disponible</span>
                  {selectedSportIds?.some(id => availBySport[id]?.some(item => item.slots.some(s => s.offPeak))) && <span><i className="reserve-offpeak-dot" aria-hidden="true" />Heures creuses</span>}
                  <span><i className="reserve-legend-taken" aria-hidden="true" />Indisponible</span>
                </div>
              </div>
            )}
            {/* grille : une section par sport sélectionné — durée propre + terrains + créneaux libres.
                Remplacée par le compte à rebours plein cadre quand le joueur a choisi le jour verrouillé. */}
            {lockedSelected && openingTarget ? (
              <div style={{ padding: '8px 20px 0' }}>
                <OpeningPanel
                  dayLabel={fmtDayLabel(openingTarget.dayKey)}
                  opensAtMs={openingTarget.opensAtMs} nowMs={clock ?? Date.now()} tz={club.timezone}
                  rule={openingRule} whatOpens={openingWhat} memberDays={openingMemberDays}
                  // Sortie du panneau : il REMPLACE la grille, et l'ouverture peut être à 23 h.
                  // On revient au jour que le joueur regardait (déjà chargé), pas à `maxDayKey`.
                  back={{ dayLabel: fmtDayShort(date), onClick: () => setLockedSelected(false) }}
                />
              </div>
            ) : (
            <div style={{ padding: '8px 20px 0' }}>
              {bookableSports.length === 0 && (
                <div style={{ padding: '20px', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>Aucun terrain disponible pour le moment.</div>
              )}
              {bookableSports.length > 0 && selectedSportIds === null && (
                <div style={{ padding: '20px', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
              )}
              {selectedSportIds !== null && bookableSports.filter((cs) => selectedSportIds.includes(cs.id)).map((cs) => {
                const durations = effectiveDurations(cs.durationsMin, cs.sport.defaultDurationsMin);
                const selDur = durationBySport[cs.id];
                const items = availBySport[cs.id];
                const loading = loadingBySport[cs.id];
                const showLighting = lightingIsInformative((items ?? []).map(({ resource }) => resource));
                // Aujourd'hui, tous les créneaux de tous les terrains ont commencé : un seul panneau au lieu
                // d'un « Plus de créneaux » répété sur chaque terrain.
                const dayOver = date === todayISO(club.timezone) && !!items && items.length > 0
                  && items.every(({ slots }) => slots.length > 0 && slots.every((s) => new Date(s.startTime).getTime() <= nowMs));
                const tomorrow = addDaysToKey(date, 1);
                return (
                  <div key={cs.id} className="reserve-sport">
                    <div className="reserve-sport-head">
                      <div className="reserve-sport-title">
                        <h2>{cs.sport.name}</h2>
                        <span className="reserve-sport-count">{items ? `${items.length} ${resourceWord(cs.sport.resourceNoun, { count: items.length })} · ` : ''}{selDur} min</span>
                      </div>
                      {durations.length > 1 && (
                        <div className="reserve-durations">
                          <span>Durée</span>
                          <PillTabs<number> size="sm" activeBg={th.text} value={selDur} onChange={(d) => changeDuration(cs.id, d)} options={durations.map((d) => ({ value: d, label: durationLabel(d) }))} />
                        </div>
                      )}
                    </div>
                    {items === undefined ? (
                      <div style={{ padding: '20px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
                    ) : errorBySport[cs.id] ? (
                      <div style={{ padding: '12px 0 4px', fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
                        Impossible de charger les disponibilités.
                        <button onClick={() => loadSport(cs.id, selDur, date)}
                          style={{ marginLeft: 10, border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '6px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700 }}>Réessayer</button>
                      </div>
                    ) : items.length === 0 ? (
                      <div style={{ padding: '12px 0 4px', fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>{nounForms(cs.sport.resourceNoun).feminine ? 'Aucune' : 'Aucun'} {resourceWord(cs.sport.resourceNoun)}.</div>
                    ) : dayOver && !dayOverOpen[cs.id] ? (
                      <div className="reserve-dayover">
                        <div className="reserve-dayover-icon" aria-hidden="true">🌙</div>
                        <h3>La journée est terminée</h3>
                        <p>Plus aucun créneau aujourd&apos;hui sur {items.length > 1 ? `les ${items.length} ${resourceWord(cs.sport.resourceNoun, { count: items.length })}` : `le ${resourceWord(cs.sport.resourceNoun)}`}.</p>
                        {tomorrow <= win.maxDayKey && (
                          <button type="button" className="reserve-dayover-next" onClick={() => { setDate(tomorrow); setLockedSelected(false); setJustOpenedDay(null); }}>
                            Voir demain · {fmtDayShort(tomorrow)} →
                          </button>
                        )}
                        <button type="button" className="reserve-dayover-past" onClick={() => setDayOverOpen((m) => ({ ...m, [cs.id]: true }))}>
                          Revoir les créneaux passés
                        </button>
                      </div>
                    ) : view === 'grid' ? (
                    <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }}>
                      <SportGrid
                        items={items}
                        nowMs={nowMs}
                        timezone={club.timezone}
                        slotAllowed={win.slotAllowed}
                        onSlot={onSlot}
                        sportKey={cs.sport.key}
                        duration={selDur}
                        onTakenSlot={token ? (a, b) => onTakenSlot(a, b, cs.sport.key) : undefined}
                        onInfo={setCourtSheetId}
                      />
                    </div>
                    ) : (
                    <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {items.map(({ resource, slots }) => {
                        const ct = coverageType(resource.attributes?.coverage);
                        return (
                          <article key={resource.id} className="reserve-court">
                            <div className="reserve-court-head">
                              <div className="reserve-court-identity">
                                <div className="reserve-court-title">
                                  <h3>{resource.name}</h3>
                                  {resource.hasProfile && <CourtProfileLink name={resource.name} onClick={() => setCourtSheetId(resource.id)} />}
                                </div>
                                <div className="reserve-court-meta">
                                  {hasCourtAttributes(cs.sport.key) && <span className={ct.icon === 'sun' ? 'is-outdoor' : undefined}><Icon name={ct.icon} size={13} />{ct.label}</span>}
                                  {showLighting && resource.attributes?.lighting === true && <span><Icon name={LIGHTING_BADGE.icon} size={13} />{LIGHTING_BADGE.label}</span>}
                                  {courtFormat(typeof resource.attributes?.format === 'string' ? resource.attributes.format : undefined) && <span>Single</span>}
                                  {typeof resource.attributes?.surface === 'string' && resource.attributes.surface && <span title="Surface">{resource.attributes.surface}</span>}
                                </div>
                              </div>
                              <div className="reserve-court-price">
                                <strong>{Number(resource.price)} €</strong>
                                <small>par créneau</small>
                                {resource.offPeakPrice && <small className="reserve-offpeak-price"><i className="reserve-offpeak-dot" aria-hidden="true" />{Number(resource.offPeakPrice)} € en heures creuses</small>}
                              </div>
                            </div>
                            {slots.length === 0 ? (
                              <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint }}>Aucun créneau ce jour.</div>
                            ) : (() => {
                              const { past, rest } = splitPastSlots(slots, nowMs);
                              const showPast = expandedPast[resource.id] === true;
                              const bookableCount = rest.filter((s) => s.available && win.slotAllowed(s.startTime)).length;
                              const scarcity = scarcityLabel(bookableCount, date === todayISO(club.timezone));
                              // Le prix reste dans le bouton ; le point ambre repère les heures creuses.
                              const renderSlot = (s: TimeSlot, forcePast?: boolean) => {
                                const isPast = forcePast ?? (new Date(s.startTime).getTime() <= nowMs);
                                const canAlert = !isPast && !!token && !s.available;
                                return (s.available && !isPast && win.slotAllowed(s.startTime)) ? (
                                  <button key={s.startTime} type="button" className={`reserve-slot${s.offPeak ? ' is-offpeak' : ''}`} onClick={() => onSlot(resource.id, s.price, s, selDur, typeof resource.attributes?.format === 'string' ? resource.attributes.format : undefined, cs.sport.key, resource.name)} title={s.offPeak ? 'Heures creuses' : undefined}>
                                    <span className="reserve-slot-time">{formatHour(s.startTime, club.timezone)}</span>
                                    <span className="reserve-slot-price">{s.offPeak && <i className="reserve-offpeak-dot" aria-hidden="true" />}{Number(s.price)} €</span>
                                  </button>
                                ) : canAlert ? (
                                  <button key={s.startTime} type="button" className="reserve-slot is-unavailable" title="Créneau pris — alerte ou liste d’attente" onClick={() => onTakenSlot(s.startTime, s.endTime, cs.sport.key)}>
                                    <span className="reserve-slot-time">{formatHour(s.startTime, club.timezone)}</span>
                                    <span className="reserve-slot-note"><Icon name="bell" size={10} />Alerte</span>
                                  </button>
                                ) : (
                                  <span key={s.startTime} className="reserve-slot is-unavailable" aria-disabled="true" title={isPast ? 'Passé' : 'Réservé'}>
                                    <span className="reserve-slot-time">{formatHour(s.startTime, club.timezone)}</span>
                                    <span className="reserve-slot-note">{isPast ? 'Passé' : 'Indisponible'}</span>
                                  </span>
                                );
                              };
                              return (
                                <>
                                  <div className="reserve-slots">
                                    {past.length > 0 && (
                                      <button type="button" className="reserve-slot reserve-past" aria-label={showPast ? 'Masquer les créneaux passés' : 'Afficher les créneaux passés'} onClick={() => setExpandedPast((m) => ({ ...m, [resource.id]: !showPast }))}>
                                        {showPast ? '›' : '‹'} {past.length} passé{past.length > 1 ? 's' : ''}
                                      </button>
                                    )}
                                    {showPast && past.map((s) => renderSlot(s, true))}
                                    {rest.map((s) => renderSlot(s))}
                                  </div>
                                  {rest.length === 0 && past.length > 0 && (
                                    <div style={{ marginTop: 8, fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
                                      Plus de créneaux aujourd&apos;hui — essayez un autre jour.
                                    </div>
                                  )}
                                  {scarcity && (
                                    <div className="reserve-scarcity">{scarcity}</div>
                                  )}
                                </>
                              );
                            })()}
                          </article>
                        );
                      })}
                    </div>
                    )}
                  </div>
                  );
                })}
            </div>
            )}
          </>
      </div>

      {booking && (
        <BookingModal
          slot={booking.slot}
          resourceId={booking.resourceId}
          price={booking.price}
          duration={booking.duration}
          token={token ?? ''}
          timezone={club.timezone}
          slug={club.slug}
          maxPlayers={playerCount(booking.format)}
          sportKey={booking.sportKey}
          soldWhole={bookableSports.find((cs) => cs.sport.key === booking.sportKey)?.sport.soldWhole === true}
          format={booking.format}
          resourceName={booking.resourceName}
          packages={myPackages}
          subscriptions={mySubs}
          quotaStatus={quotaStatus}
          clubId={club.id}
          requireOnlinePayment={club.requireOnlinePayment}
          requireCardFingerprint={club.requireCardFingerprint}
          hasCardOnFile={hasCardOnFile}
          stripeActive={clubStripeActive(club)}
          viewerPlayingSide={mySide}
          cancellationCutoffHours={club.cancellationCutoffHours}
          refundOnCancelWithinCutoff={club.refundOnCancelWithinCutoff}
          onClose={() => setBooking(null)}
          onConfirmed={(_res, paid) => {
            setBooking(null);
            setConfirmed(true);
            setConfirmedNote(paid?.label ?? null);
            if (token) { api.getMyClubPackages(club.slug, token).then(setMyPackages).catch(() => {}); }
            refreshQuota();
            reloadAll();
          }}
        />
      )}

      {slotAlertSheet && token && (
        <SlotAlertSheet club={club} token={token} initial={slotAlertSheet} sportKey={slotAlertSheet.sportKey}
          onClose={() => setSlotAlertSheet(null)}
          onCreated={(alert) => {
            setSlotAlertSheet(null);
            loadSlotAlerts();
            announceAlert(alert.id, slotAlertRowLabel(alert, club.timezone).main);
          }}
          // Repli vers l'alerte de PARTIE, avec la MÊME fenêtre : les deux familles appliquent
          // désormais la même règle (l'objet doit y COMMENCER), donc rien à recalculer.
          onSwitchToMatchAlert={() => {
            setAlertSheet({ date: slotAlertSheet.date, from: slotAlertSheet.from, to: slotAlertSheet.to });
            setSlotAlertSheet(null);
          }} />
      )}

      {alertSheet && token && (
        <MatchAlertSheet club={club} token={token} initial={alertSheet}
          onClose={() => setAlertSheet(null)}
          /* Alerte de PARTIE : son panneau vit sur /parties, pas ici — on ne peut donc que
             l'annoncer, en disant où elle est retrouvable. */
          onCreated={(alert) => {
            setAlertSheet(null);
            setAlertFlash({ id: alert.id, label: `${alertRowLabel(alert, club.timezone, false).main} — à retrouver dans Parties` });
          }} />
      )}

      {alertFlash && (
        <Snackbar onClose={() => setAlertFlash(null)}>{`Alerte créée · ${alertFlash.label}`}</Snackbar>
      )}

      {authPrompt && (
        <AuthPromptDialog
          title="Réserver ce créneau"
          message="Créez un compte (ou connectez-vous) pour réserver — vous reviendrez directement sur ce créneau."
          detail={[authPrompt.resourceName, slotWhenLabel(authPrompt.startTime, club.timezone)].filter(Boolean).join(' · ')}
          onRegister={() => router.push(`/register?next=${authNext}`)}
          onLogin={() => router.push(`/login?next=${authNext}`)}
          onClose={() => setAuthPrompt(null)}
        />
      )}

      {courtSheetId && (
        <CourtSheet resourceId={courtSheetId} onClose={() => setCourtSheetId(null)} />
      )}
    </Screen>
  );
}
