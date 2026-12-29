'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useState, useEffect, useCallback, useRef, CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import { api, AdminResource, ClubReservation, ReservationType, OffPeakHours, Member, CreateMemberBody, Coach, LessonStudent, PaymentMethod, MemberPackage, Payment, CaissePayment, ClubAdminDetail, ExclusionPeriod, AddPaymentBody, AdminPlayerRef, CourtBlockConflict, SeriesPreviewPlan } from '@/lib/api';
import { capacityLabel, splitCoachName } from '@/lib/events/lessons';
import { indexPackagesByUser } from '@/lib/caisse/packages';
import { courtFormat, placesOf, SINGLE_COLOR } from '@/lib/booking/courtType';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { toCents, dueCents, fmtEuros, PopoverAnchor, DEFAULT_QUICK_METHODS, applyOptimisticPayment, applyOptimisticRefund, PaymentIntent } from '@/lib/caisse/caisse';
import { participantPastilles, PastillesModel } from '@/lib/caisse/caisseRegister';
import { endTimeFrom } from '@/lib/booking/duration';
import { localMinutesOfDay, weekdayOf, fromMinutes, toMinutes, findOverlap, pxToMinutes, BusySlot } from '@/lib/admin/planningTime';
import { moveTarget, resizeTarget, createTarget } from '@/lib/admin/planningDrag';
import { TYPE_META, TYPE_ORDER, typeLabel } from '@/lib/booking/reservationType';
import { nounForms, resourceWord, resourcesHeading } from '@/lib/booking/resourceNoun';

import { PaymentInitials } from '@/components/admin/PaymentInitials';
import { TilePaymentPopover } from '@/components/admin/planning/TilePaymentPopover';
import { PlayerPicker } from '@/components/admin/PlayerPicker';
import { CoachPicker } from '@/components/admin/planning/CoachPicker';
import { CollectPanel } from '@/components/admin/CollectPanel';
import { CashRegister } from '@/components/admin/caisse/CashRegister';
import { Receipt } from '@/components/admin/Receipt';
import { PaymentsLedger } from '@/components/admin/PaymentsLedger';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useClubDay } from '@/lib/useClubDay';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, gaugeTrack, dangerBanner, SETTLED_TINT } from '@/lib/theme/theme';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { useAdminChrome } from '../layout';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { Btn } from '@/components/ui/atoms';
import NoShowChargeModal from '@/components/admin/NoShowChargeModal';
import { NoShowRepeatChip } from '@/components/admin/NoShowRepeatChip';
import { DateField } from '@/components/ui/DateField';
import { periodLabel, resolveExclusionPeriod } from '@/components/admin/ExclusionPeriodsField';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CreateEventModal, CreateEventFormState, CreateEventPrefill } from '@/components/admin/planning/CreateEventModal';
import { visibilityErrMsg } from '@/components/reservations/MatchSegments';
import type { SeatValue } from '@/components/admin/planning/CreatePlayersBlock';
import { dayHours, resolveWeeklyHours } from '@/lib/booking/openingHours';
import { humanError } from '@/lib/errors';

const STATUS_LABEL: Record<string, string> = { PENDING: 'En attente', CONFIRMED: 'Confirmée', CANCELLED: 'Annulée' };
// Refus du serveur au déplacement d'un bloc : sans traduction, le club lit le code brut.
const RESCHEDULE_ERRORS: Record<string, string> = {
  RESERVATION_NOT_CONFIRMED: 'Cette réservation est en train d’être payée par un joueur : impossible de la déplacer. Elle se libérera seule si le paiement n’aboutit pas.',
  SLOT_NOT_AVAILABLE: 'Ce créneau est déjà occupé.',
  ALREADY_CANCELLED: 'Cette réservation est annulée.',
};
// Les libellés et icônes des moyens de paiement vivent avec la liste qui les rend (PaymentsLedger).
// Règlements « sans encaissement » (débités au joueur : coffre, offres, abonnement) : enregistrés
// en MEMBER (hors totaux caisse) avec la note = libellé. Affichés en boutons 1 clic dans la modale.
const SETTLEMENT_PRESETS = [
  { label: 'Coffre', note: 'Coffre' },
  { label: 'Offres', note: 'Offres' },
  { label: 'Abonnement', note: 'Abonnement' },
];

// Adapte un paiement de réservation au format attendu par le reçu (Receipt).
function toCaissePayment(p: Payment, rv: ClubReservation): CaissePayment {
  return {
    ...p,
    reservation: { id: rv.id, startTime: rv.startTime, endTime: rv.endTime, resource: { name: rv.resource.name }, user: rv.user ? { firstName: rv.user.firstName, lastName: rv.user.lastName } : null },
    memberPackage: null,
  };
}
// Dimensions de la grille verticale (terrains en colonnes, heures en lignes).
const HOUR_H = 68, TIME_W = 56, COL_MIN_W = 120, HEADER_H = 52;
// Seuil (px) sous lequel un mousedown+mouseup vaut clic simple, pas un drag.
const DRAG_THRESHOLD_PX = 5;

// État du drag & drop de la grille — DELTA-based (lib/admin/planningDrag), la colonne (terrain)
// survolée est résolue en DOM (document.elementFromPoint) pendant le déplacement.
type DragState =
  | { kind: 'move'; reservationId: string; durationMin: number; originResourceId: string; originStartMin: number; targetResourceId: string; targetStartMin: number; conflict: boolean }
  | { kind: 'resize'; reservationId: string; resourceId: string; startMin: number; originEndMin: number; targetEndMin: number; conflict: boolean }
  | { kind: 'create'; resourceId: string; anchorMin: number; targetEndMin: number }
  | null;

interface RescheduleToast {
  reservationId: string;
  label: string;
  previous: { resourceId: string; date: string; startTime: string; endTime: string };
}

// Ghost visuel d'un drag pour UNE colonne donnée (null si le drag ne concerne pas ce terrain).
function dragGhostFor(drag: DragState, resourceId: string): { startMin: number; endMin: number; conflict: boolean } | null {
  if (!drag) return null;
  if (drag.kind === 'move')   return drag.targetResourceId === resourceId ? { startMin: drag.targetStartMin, endMin: drag.targetStartMin + drag.durationMin, conflict: drag.conflict } : null;
  if (drag.kind === 'resize') return drag.resourceId === resourceId       ? { startMin: drag.startMin, endMin: drag.targetEndMin, conflict: drag.conflict } : null;
  return drag.resourceId === resourceId ? { startMin: drag.anchorMin, endMin: drag.targetEndMin, conflict: false } : null;
}


function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function fmtDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const raw = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function nowMinutes(tz: string): number {
  const f = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date());
  const [h, m] = f.split(':').map(Number);
  return h * 60 + m;
}

function fmtHM(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}

export default function AdminPlanningPage() {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const today = useClubDay(club?.timezone);
  const { collapsed, setCollapsed } = useAdminChrome();
  // Miroir front de requireClubMember('ADMIN') sur `no-show-charge` : le débit d'absence est
  // le seul geste du planning qui prélève sur la carte d'un joueur. Un STAFF ne doit pas voir
  // un bouton qui lui répondrait 403.
  const adminRank = isClubAdmin(useAdminRole());
  const clubId = club?.id;
  // Étiquette d'une entrée : l'intitulé s'il existe, sinon le nom du joueur, sinon le coach
  // pour un cours encadré (identité immédiatement lisible sur la grille), sinon « Événement ».
  const labelOf = (r: ClubReservation) =>
    r.title?.trim()
      ? r.title
      : r.user
        ? `${r.user.firstName} ${r.user.lastName}`
        : r.lesson
          ? `Cours · ${r.lesson.coach.name}`
          : 'Événement';
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [tz, setTz]               = useState('Europe/Paris');
  const [peak, setPeak]           = useState<OffPeakHours | null>(null);
  const [quickMethods, setQuickMethods] = useState<PaymentMethod[]>(DEFAULT_QUICK_METHODS);   // moyens standards cochés par le club
  const [customMethods, setCustomMethods] = useState<string[]>([]);                            // moyens nommés par le club
  const [packagesByUser, setPackagesByUser] = useState<Record<string, MemberPackage[]>>({});
  const [resources, setResources] = useState<AdminResource[]>([]);
  const [reservations, setRes]    = useState<ClubReservation[]>([]);
  const [date, setDate]           = useState(today);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);
  const [hidden, setHidden]       = useState<Set<ReservationType>>(new Set());
  const [selected, setSelected]   = useState<ClubReservation | null>(null);
  const [clubDetail, setClubDetail] = useState<ClubAdminDetail | null>(null);   // nom/adresse pour les reçus
  const [receiptTarget, setReceiptTarget] = useState<{ payment: Payment; rv: ClubReservation } | null>(null);
  const [subscribedIds, setSubscribedIds] = useState<Set<string>>(new Set());   // joueurs de la résa ouverte avec un abonnement ACTIF
  const [busy, setBusy]           = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pendingCancelSeries, setPendingCancelSeries] = useState(false);
  const [excludingPeriod, setExcludingPeriod] = useState(false);
  const [seriesExcludedDates, setSeriesExcludedDates] = useState<ExclusionPeriod[] | null>(null);
  const [excludeStart, setExcludeStart] = useState('');
  const [excludeEnd, setExcludeEnd] = useState('');
  const [noShowTarget, setNoShowTarget] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);   // modale « Détails / options » (CollectPanel avancé) au-dessus de la caisse
  const optSeq = useRef(0);                                 // ids uniques des encaissements optimistes (CashRegister)
  const [isFs, setIsFs]           = useState(false);

  // Drag & drop de la grille (déplacer / étirer / créer en glissant).
  const [drag, setDragState] = useState<DragState>(null);
  const dragRef = useRef<DragState>(null);         // valeur "vive" lue au mouseup (setDragState est asynchrone)
  const dragOriginY = useRef(0);                   // clientY au mousedown (référence du delta)
  const draggedRef = useRef(false);                // un vrai drag a eu lieu → le clic de fin est ignoré
  const setDrag = (next: DragState) => { dragRef.current = next; setDragState(next); };
  const [toast, setToast] = useState<RescheduleToast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Panneau de paiement au survol (~400 ms) d'un bloc COURT payant : nom + montants par joueur.
  const [hover, setHover] = useState<{ id: string; anchor: PopoverAnchor; model: PastillesModel } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);
  const clearHoverTimer = () => { if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; } };
  const scheduleHover = (rv: ClubReservation, model: PastillesModel, el: HTMLElement) => {
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => {
      const r = el.getBoundingClientRect();
      setHover({ id: rv.id, model, anchor: { left: r.left, right: r.right, top: r.top } });
    }, 400);
  };
  const cancelHover = (id: string) => {
    clearHoverTimer();
    setHover((cur) => (cur?.id === id ? null : cur));
  };

  const [members, setMembers]   = useState<Member[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createPrefill, setCreatePrefill] = useState<CreateEventPrefill | undefined>(undefined);
  // Le compte rendu du dernier envoi : ce qui a été posé, et ce que le serveur a NOMMÉ comme
  // déjà pris. null = rien à signaler.
  const [createReport, setCreateReport] = useState<{ created: number; skipped: CourtBlockConflict[] } | null>(null);
  const [coaches, setCoaches]               = useState<Coach[]>([]);
  const [students, setStudents]             = useState<LessonStudent[]>([]);
  const [coachPickOpen, setCoachPickOpen]   = useState(false);   // sélecteur « Changer » de coach dans la modale

  // Couverture automatique par abonnement (Planning) : balaie le jour affiché avant de charger —
  // best-effort, ne bloque jamais l'encaissement manuel si ça échoue.
  const autoApplySubscriptions = useCallback(async () => {
    if (!token || !clubId || !date) return;
    try { await api.adminAutoApplySubscriptions(clubId, date, token); } catch { /* ignore */ }
  }, [token, clubId, date]);

  const load = useCallback(async (): Promise<ClubReservation[]> => {
    if (!token || !clubId) return [] as ClubReservation[];
    setLoading(true);
    try {
      setError(null);
      await autoApplySubscriptions();
      const [c, res, resv, mem, pkgs] = await Promise.all([
        api.adminGetClub(clubId, token),
        api.adminGetResources(clubId, token),
        api.adminGetReservations(clubId, { date }, token),
        api.adminGetMembers(clubId, token),
        api.adminGetActivePackages(clubId, token),
      ]);
      setClubDetail(c);
      setTz(c.timezone);
      setPeak(c.offPeakHours ?? null);
      setQuickMethods(c.quickPaymentMethods?.length ? c.quickPaymentMethods : DEFAULT_QUICK_METHODS);
      setCustomMethods(c.customPaymentMethods ?? []);
      setResources(res.filter((r) => r.isActive));
      setRes(resv.reservations);
      setMembers(mem);
      setPackagesByUser(indexPackagesByUser(pkgs));
      api.adminListCoaches(clubId, token).then((cs) => setCoaches(cs.filter((c) => c.isActive))).catch(() => {});
      return resv.reservations;
    } catch (e) { setError(humanError(e)); return [] as ClubReservation[]; }
    finally { setLoading(false); }
  }, [token, clubId, date, autoApplySubscriptions]);

  // Rechargement LÉGER des réservations après un encaissement (pas de setLoading → la
  // modale ne se démonte pas ; une seule requête au lieu des quatre de `load`).
  const reloadReservations = useCallback(async (): Promise<ClubReservation[]> => {
    if (!token || !clubId) return [];
    try {
      await autoApplySubscriptions();
      const resv = await api.adminGetReservations(clubId, { date }, token);
      setRes(resv.reservations);
      return resv.reservations;
    } catch (e) { setError(humanError(e)); return []; }
  }, [token, clubId, date, autoApplySubscriptions]);

  // Recharge les soldes prépayés (après un règlement carnet/porte-monnaie). Best-effort.
  const reloadPackages = useCallback(async () => {
    if (!token || !clubId) return;
    try { setPackagesByUser(indexPackagesByUser(await api.adminGetActivePackages(clubId, token))); }
    catch { /* ignore */ }
  }, [token, clubId]);

  // Remplace UNE réservation dans la grille sans requête (mutation qui renvoie la résa à jour).
  const patchReservation = useCallback((updated: ClubReservation) => {
    setRes((cur) => cur.map((r) => (r.id === updated.id ? updated : r)));
  }, []);

  // Mutation d'encaissement/joueur réussie : patch (grille + modale) si la résa à jour est
  // fournie (association/retrait/remplacement), sinon rechargement léger + re-synchro de la modale.
  const onCollected = useCallback(async (updated?: ClubReservation) => {
    if (updated) { patchReservation(updated); setSelected((cur) => (cur && cur.id === updated.id ? updated : cur)); return; }
    const [list] = await Promise.all([reloadReservations(), reloadPackages()]);
    setSelected((cur) => (cur ? list.find((r) => r.id === cur.id) ?? cur : cur));
  }, [patchReservation, reloadReservations, reloadPackages]);

  // Encaissement OPTIMISTE (CashRegister) : reflète le paiement DÈS le clic dans la modale ET la
  // grille, et renvoie l'id synthétique (sert au toast « Annuler » avant réconciliation serveur).
  const applyPaymentLocally = useCallback((reservationId: string, intent: PaymentIntent): string => {
    const id = `opt:${(optSeq.current += 1)}`;
    const iso = new Date().toISOString();
    setSelected((cur) => (cur && cur.id === reservationId ? applyOptimisticPayment(cur, intent, id, iso) : cur));
    setRes((cur) => cur.map((r) => (r.id === reservationId ? applyOptimisticPayment(r, intent, id, iso) : r)));
    return id;
  }, []);
  const applyRefundLocally = useCallback((reservationId: string, paymentIds: string[]) => {
    setSelected((cur) => (cur && cur.id === reservationId ? applyOptimisticRefund(cur, paymentIds) : cur));
    setRes((cur) => cur.map((r) => (r.id === reservationId ? applyOptimisticRefund(r, paymentIds) : r)));
  }, []);


  // Annule (rembourse) un encaissement depuis la liste — couvre aussi les paiements ANONYMES
  // (réservation entière / place vide / préréglé Coffre-Offres-Abonnement / « Autre ») qui ne
  // s'accrochent à aucune ligne joueur du CollectPanel.
  const cancelPayment = async (p: Payment) => {
    if (!token || !clubId || busy) return;
    const rem = toCents(p.amount) - toCents(p.refundedAmount ?? '0');
    if (rem <= 0) return;
    setBusy(true);
    try { setError(null); await api.refundPayment(clubId, p.id, { amount: rem / 100, reason: 'Annulation au comptoir' }, token); await onCollected(); }
    catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  useEffect(() => { if (ready && token && clubId) load(); }, [ready, token, clubId, load]);

  const loadStudents = useCallback((lessonId: string) => {
    if (!token || !clubId) return;
    api.adminListLessonStudents(clubId, lessonId, token).then(setStudents).catch(() => setStudents([]));
  }, [token, clubId]);

  // Charge la liste des élèves quand la modale de détail s'ouvre sur un cours.
  useEffect(() => {
    setCoachPickOpen(false);
    if (selected?.lesson?.id) {
      loadStudents(selected.lesson.id);
    } else {
      setStudents([]);
    }
  }, [selected?.lesson?.id, loadStudents]);

  // Abonnements ACTIFS des joueurs de la réservation ouverte (titulaire + participants) → garde des
  // règlements « sans encaissement ». Le carnet/porte-monnaie vient déjà de packagesByUser. Chargé à
  // l'ouverture (et si les joueurs changent). Un abonnement suffit sur au moins un joueur ciblable.
  const subsSig = selected ? [selected.user?.id, ...(selected.participants ?? []).map((p) => p.userId)].filter(Boolean).join(',') : '';
  useEffect(() => {
    if (!token || !clubId || !subsSig) { setSubscribedIds(new Set()); return; }
    const ids = [...new Set(subsSig.split(','))];
    let alive = true;
    Promise.all(ids.map((uid) =>
      api.adminGetMemberSubscriptions(clubId, uid, token)
        .then((subs) => (subs.some((s) => s.status === 'ACTIVE' && new Date(s.expiresAt).getTime() > Date.now()) ? uid : null))
        .catch(() => null),
    )).then((rows) => { if (alive) setSubscribedIds(new Set(rows.filter(Boolean) as string[])); });
    return () => { alive = false; };
  }, [token, clubId, subsSig]);

  // Suivi de l'état plein écran.
  useEffect(() => {
    const onFs = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFs = () => {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    rootRef.current?.requestFullscreen?.();
  };

  // Les horaires varient d'un jour de semaine à l'autre : la grille se borne sur le JOUR AFFICHÉ.
  // Le jour de la semaine d'une date calendaire ne dépend d'aucun fuseau — midi évite les bords.
  const weekdayShown = ((new Date(`${date}T12:00:00`).getDay() + 6) % 7) + 1;
  /** Plage d'ouverture de ce terrain ce jour-là, en heures décimales — null s'il est fermé.
   *  ⚠️ `resolveWeeklyHours`, jamais `effectiveWeeklyHours` : le repli sur les heures entières du
   *  terrain est ce que le SERVEUR applique. Sans lui, une semaine vide (base migrée mais pas
   *  encore remplie, ou club neuf — aucun des deux chemins de création ne pose `weeklyHours`)
   *  barre les sept jours « fermé » pendant que la grille joueur vend les créneaux. */
  const dayRangeOn = (r: AdminResource, weekday: number): { open: number; close: number } | null => {
    const weekly = resolveWeeklyHours(clubDetail?.weeklyHours ?? null, r.weeklyHours, {
      openHour: Number(r.openHour), closeHour: Number(r.closeHour),
    });
    const h = dayHours(weekly, weekday);
    return h ? { open: h.openMin / 60, close: h.closeMin / 60 } : null;
  };
  const dayRangeOf = (r: AdminResource) => dayRangeOn(r, weekdayShown);
  /**
   * La plage d'un terrain à une DATE quelconque — la modale de création peut viser un autre jour
   * que celui affiché.
   * ⚠️ Elle est calculée ICI et passée en prop : la modale ne doit jamais refaire ce calcul.
   * Elle lisait `openHour`/`closeHour`, l'héritage que `AdminResource` annote pourtant « plus lu
   * par la grille » — un club ouvert jusqu'à minuit ne pouvait pas créer un créneau de 23 h, et
   * `endTimeFrom` rabotait la fin en silence.
   */
  const dayRangeAt = (resourceId: string, dateISO: string) => {
    // ⚠️ `resources.find`, pas `resById` : cette map est déclarée plus bas dans le composant, et
    // s'appuyer dessus ici ne tient que tant que personne n'appelle cette fonction au montage.
    const r = resources.find((x) => x.id === resourceId);
    if (!r) return null;
    const wd = ((new Date(`${dateISO}T12:00:00`).getDay() + 6) % 7) + 1;
    return dayRangeOn(r, wd);
  };
  const openRanges = resources.map(dayRangeOf).filter((v): v is { open: number; close: number } => v !== null);
  // Axe en heures ENTIÈRES (une ouverture à 8h30 doit rester visible) ; les bandes hachurées,
  // elles, marquent la plage réelle à la minute près.
  const minOpen = openRanges.length ? Math.floor(Math.min(...openRanges.map((v) => v.open))) : 8;
  const maxClose = openRanges.length ? Math.ceil(Math.max(...openRanges.map((v) => v.close))) : 22;
  const hours: number[] = [];
  for (let h = minOpen; h < maxClose; h++) hours.push(h);

  const shown = reservations.filter((rv) => rv.status !== 'CANCELLED' && !hidden.has(rv.type));

  // Réservations visibles regroupées par terrain.
  const byResource = new Map<string, ClubReservation[]>();
  for (const rv of shown) {
    const arr = byResource.get(rv.resource.id) ?? [];
    arr.push(rv);
    byResource.set(rv.resource.id, arr);
  }

  // Terrains par id (format single/double, tarifs) ; nb de joueurs et montant dû
  // (= plafond d'encaissement, prix de la résa ou tarif heures pleines/creuses).
  const resById = new Map(resources.map((r) => [r.id, r]));
  // Le mot des ressources du club (« terrain », « simulateur »…) — jamais « terrain » en dur.
  const clubNouns = resources.map((r) => r.clubSport?.sport?.resourceNoun);
  const nounOfRes = (id: string) => resById.get(id)?.clubSport?.sport?.resourceNoun;
  const playersOf = (rv: ClubReservation) => {
    const r = resById.get(rv.resource.id);
    // Nombre de PLACES (capacité du sport, 1 si loué en entier) — cf. `placesOf`.
    return placesOf(r, rv.playFormat ?? null);
  };
  const dueOf = (rv: ClubReservation) => dueCents(rv, resById.get(rv.resource.id), peak, tz);

  // Créneaux occupés (tous terrains, résas non annulées) — conflits pendant un drag ET dans la
  // modale de création (chips/avertissement).
  const allBusySlots: BusySlot[] = reservations
    .filter((rv) => rv.status !== 'CANCELLED')
    .map((rv) => {
      const s = localMinutesOfDay(rv.startTime, tz);
      let e = localMinutesOfDay(rv.endTime, tz);
      if (e <= s) e = 24 * 60;
      return { id: rv.id, resourceId: rv.resource.id, startMin: s, endMin: e };
    });

  // Applique un nouveau terrain/horaire à une résa SANS appel réseau (patch optimiste) : le
  // delta en minutes (même jour affiché, même fuseau) est appliqué aux Date déjà correctes —
  // plus sûr qu'une reconstruction manuelle tz-aware, suffisant en attendant la réconciliation.
  const applyScheduleLocally = (rv: ClubReservation, resourceId: string, startMin: number, endMin: number): ClubReservation => {
    const startDeltaMin = startMin - localMinutesOfDay(rv.startTime, tz);
    const endDeltaMin = endMin - localMinutesOfDay(rv.endTime, tz);
    const newStartIso = new Date(new Date(rv.startTime).getTime() + startDeltaMin * 60_000).toISOString();
    const newEndIso = new Date(new Date(rv.endTime).getTime() + endDeltaMin * 60_000).toISOString();
    const targetRes = resById.get(resourceId);
    return { ...rv, resource: { ...rv.resource, id: resourceId, name: targetRes?.name ?? rv.resource.name }, startTime: newStartIso, endTime: newEndIso };
  };

  const armRescheduleToast = (t: RescheduleToast) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };

  // Déplacement/étirement confirmé (drag relâché sans conflit) : optimiste + appel serveur +
  // toast « Annuler ». Un échec réseau revert le patch optimiste (pas de toast à annuler).
  const commitReschedule = async (rv: ClubReservation, targetResourceId: string, startMin: number, endMin: number, label: string) => {
    if (!token || !clubId) return;
    const previous = {
      resourceId: rv.resource.id, date,
      startTime: fromMinutes(localMinutesOfDay(rv.startTime, tz)),
      endTime: fromMinutes(localMinutesOfDay(rv.endTime, tz)),
    };
    patchReservation(applyScheduleLocally(rv, targetResourceId, startMin, endMin));
    armRescheduleToast({ reservationId: rv.id, label, previous });
    try {
      await api.adminRescheduleReservation(clubId, rv.id, { resourceId: targetResourceId, date, startTime: fromMinutes(startMin), endTime: fromMinutes(endMin) }, token);
    } catch (e) {
      patchReservation(rv); // revert
      setToast(null);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      const code = (e as Error).message;
      setError(RESCHEDULE_ERRORS[code] ?? code);
    }
  };

  const undoReschedule = async () => {
    if (!toast || !token || !clubId) return;
    const { reservationId, previous } = toast;
    setToast(null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    const rv = reservations.find((r) => r.id === reservationId);
    if (!rv) return;
    patchReservation(applyScheduleLocally(rv, previous.resourceId, toMinutes(previous.startTime), toMinutes(previous.endTime)));
    try {
      await api.adminRescheduleReservation(clubId, reservationId, previous, token);
    } catch (e) { setError(humanError(e)); }
  };

  // Démarre un drag « déplacer » (corps du bloc) ou « étirer » (poignée basse). Le bloc reste
  // un <button> (contrat des tests existants) ; la poignée fait stopPropagation pour ne pas
  // déclencher aussi le déplacement du bloc parent.
  const startBlockDrag = (evt: ReactMouseEvent, rv: ClubReservation, kind: 'move' | 'resize', startMin: number, endMin: number) => {
    if (rv.status === 'CANCELLED' || busy) return;
    cancelHover(rv.id);
    evt.preventDefault();
    draggedRef.current = false;
    dragOriginY.current = evt.clientY;
    if (kind === 'move') {
      setDrag({ kind: 'move', reservationId: rv.id, durationMin: endMin - startMin, originResourceId: rv.resource.id, originStartMin: startMin, targetResourceId: rv.resource.id, targetStartMin: startMin, conflict: false });
    } else {
      setDrag({ kind: 'resize', reservationId: rv.id, resourceId: rv.resource.id, startMin, originEndMin: endMin, targetEndMin: endMin, conflict: false });
    }
  };

  // Démarre un drag « créer en glissant » sur une case vide (départ aligné 30 min).
  const startCreateDrag = (evt: ReactMouseEvent, resourceId: string) => {
    if ((evt.target as HTMLElement).closest('button') || busy) return;
    const rect = (evt.currentTarget as HTMLDivElement).getBoundingClientRect();
    const raw = pxToMinutes(evt.clientY - rect.top, HOUR_H, minOpen * 60, 30);
    const anchorMin = Math.min(Math.max(raw, minOpen * 60), maxClose * 60 - 30);
    evt.preventDefault();
    draggedRef.current = false;
    dragOriginY.current = evt.clientY;
    setDrag({ kind: 'create', resourceId, anchorMin, targetEndMin: anchorMin + 30 });
  };

  // Suivi global (souris) du drag en cours : ghost + conflit en direct, résolution au relâché.
  useEffect(() => {
    if (!drag) return;
    const onMove = (evt: MouseEvent) => {
      const deltaPx = evt.clientY - dragOriginY.current;
      if (Math.abs(deltaPx) > DRAG_THRESHOLD_PX) draggedRef.current = true;
      const overEl = document.elementFromPoint(evt.clientX, evt.clientY) as HTMLElement | null;
      const hoveredResourceId = overEl?.closest('[data-resource-id]')?.getAttribute('data-resource-id') ?? null;
      const cur = dragRef.current;
      if (!cur) return;
      if (cur.kind === 'move') {
        const targetResourceId = hoveredResourceId ?? cur.targetResourceId;
        const targetRes = resById.get(targetResourceId);
        const tgt = targetRes ? dayRangeOf(targetRes) : null;
        const rOpen = (tgt?.open ?? minOpen) * 60;
        const rClose = (tgt?.close ?? maxClose) * 60;
        const { startMin } = moveTarget(cur.originStartMin, cur.durationMin, deltaPx, HOUR_H, rOpen, rClose);
        const conflict = !!findOverlap(allBusySlots, targetResourceId, startMin, cur.durationMin, cur.reservationId);
        setDrag({ ...cur, targetResourceId, targetStartMin: startMin, conflict });
      } else if (cur.kind === 'resize') {
        const r = resById.get(cur.resourceId);
        const rClose = ((r ? dayRangeOf(r) : null)?.close ?? maxClose) * 60;
        const targetEndMin = resizeTarget(cur.startMin, cur.originEndMin, deltaPx, HOUR_H, rClose);
        const conflict = !!findOverlap(allBusySlots, cur.resourceId, cur.startMin, targetEndMin - cur.startMin, cur.reservationId);
        setDrag({ ...cur, targetEndMin, conflict });
      } else {
        const r = resById.get(cur.resourceId);
        const rClose = ((r ? dayRangeOf(r) : null)?.close ?? maxClose) * 60;
        const targetEndMin = createTarget(cur.anchorMin, deltaPx, HOUR_H, rClose);
        setDrag({ ...cur, targetEndMin });
      }
    };
    const onUp = () => {
      const cur = dragRef.current;
      setDrag(null);
      if (!cur) return;
      if (cur.kind === 'create') {
        if (draggedRef.current) {
          openCreate({ resourceId: cur.resourceId, startTime: fromMinutes(cur.anchorMin), durationMin: cur.targetEndMin - cur.anchorMin });
        }
        return;
      }
      if (!draggedRef.current || cur.conflict) return;
      const rv = reservations.find((r) => r.id === cur.reservationId);
      if (!rv) return;
      if (cur.kind === 'move') {
        if (cur.targetResourceId === cur.originResourceId && cur.targetStartMin === cur.originStartMin) return;
        commitReschedule(rv, cur.targetResourceId, cur.targetStartMin, cur.targetStartMin + cur.durationMin, 'Déplacé');
      } else {
        if (cur.targetEndMin === cur.originEndMin) return;
        commitReschedule(rv, cur.resourceId, cur.startMin, cur.targetEndMin, 'Étiré');
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.kind]);

  // Stats (sur les réservations affichées).
  let openMin = 0, bookedMin = 0, outstandingCents = 0;
  // ⚠️ Un terrain fermé ce jour-là compte ZÉRO minute ouvrable — sinon le taux d'occupation
  // divise par une durée qui n'existe pas.
  for (const r of resources) {
    const range = dayRangeOf(r);
    if (range) openMin += (range.close - range.open) * 60;
  }
  for (const rv of shown) {
    const r = resources.find((x) => x.id === rv.resource.id);
    const range = r ? dayRangeOf(r) : null;
    if (r && range) {
      const s = Math.max(localMinutesOfDay(rv.startTime, tz), range.open * 60);
      const e = Math.min(localMinutesOfDay(rv.endTime, tz), range.close * 60);
      if (e > s) bookedMin += e - s;
    }
    outstandingCents += Math.max(0, dueOf(rv) - toCents(rv.paidAmount));
  }
  const occupancy = openMin > 0 ? Math.round((bookedMin / openMin) * 100) : 0;

  const nm = nowMinutes(tz);
  const nowVisible = date === today && resources.length > 0 && nm >= minOpen * 60 && nm <= maxClose * 60;
  const nowTop = ((nm - minOpen * 60) / 60) * HOUR_H;

  // Le jour J, ouvre la grille positionnée un peu au-dessus de l'heure courante.
  useEffect(() => {
    if (loading || date !== today || !gridRef.current) return;
    gridRef.current.scrollTop = Math.max(0, ((nowMinutes(tz) - minOpen * 60) / 60) * HOUR_H - 2 * HOUR_H);
  }, [loading, date, tz, minOpen, today]);

  const tint = (hex: string) => (th.mode === 'floodlit' ? `${hex}2e` : `${hex}24`);
  const hatch = `repeating-linear-gradient(135deg, ${th.line} 0 5px, transparent 5px 11px)`;

  const arrow: CSSProperties = {
    width: 34, height: 34, borderRadius: 10, border: `1px solid ${th.line}`, background: 'transparent',
    color: th.textMute, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, lineHeight: 1, flexShrink: 0,
  };
  const chromeBtn: CSSProperties = {
    border: `1px solid ${th.line}`, background: th.surface, color: th.text, borderRadius: 10, padding: '8px 12px',
    cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6,
  };

  const stat = (label: string, value: string) => (
    <div>
      <div style={{ fontFamily: th.fontMono, fontSize: 10, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textFaint }}>{label}</div>
      <div style={{ fontFamily: th.fontDisplay, fontSize: 19, fontWeight: 600, color: th.text }}>{value}</div>
    </div>
  );

  // Échap ferme la fiche du créneau. ⚠️ Une fenêtre posée par-dessus passe d'abord, et une
  // saisie en cours n'est jamais jetée par un Échap destiné au champ.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target instanceof HTMLElement && e.target.matches('input, select, textarea')) return;
      if (noShowTarget || pendingCancelSeries || document.querySelectorAll('[role="dialog"]').length > 1) return;
      if (receiptTarget) setReceiptTarget(null);
      else if (detailsOpen) setDetailsOpen(false);
      else setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, noShowTarget, pendingCancelSeries, receiptTarget, detailsOpen]);

  // --- Actions modale ---
  const openRes = (rv: ClubReservation) => {
    setSelected(rv); setConfirmCancel(false); setError(null);
    setExcludingPeriod(false); setSeriesExcludedDates(null); setExcludeStart(''); setExcludeEnd('');
  };

  // ⚠️ Pas de reclassement depuis cette modale — retiré le 2026-08-24, décision d'Emil.
  // `setReservationType` n'écrit QUE la colonne : passer une réservation en COACHING ne crée
  // aucun cours (ni coach, ni capacité, ni élèves — le bloc de la modale est monté sur
  // `selected.lesson`, qui reste null), mais fait perdre l'encaissement à la part (`isCourt`
  // gate tout le découpage de `CashRegister`), le balayage d'abonnements, les quotas d'abonné,
  // la saisie de score et la relance « résultats à saisir ». Ça fabriquait un état qu'AUCUN
  // chemin de création ne produit. Le bon geste est « Ajouter » (+ « Cours encadré » pour un
  // vrai cours). Le type reste LU dans l'en-tête de la modale (pastille).

  // Change le coach du cours ouvert (les élèves ne bougent pas) ; le pavé de la grille
  // affiche « Cours · <coach> » → rechargement léger pour le resynchroniser.
  const changeCoach = async (c: Coach) => {
    if (!token || !clubId || !selected?.lesson) return;
    setBusy(true);
    try {
      setError(null);
      await api.adminSetLessonCoach(clubId, selected.lesson.id, c.id, token);
      setSelected({ ...selected, lesson: { ...selected.lesson, coach: { name: c.name, photoUrl: c.photoUrl } } });
      setCoachPickOpen(false);
      await reloadReservations();
    } catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  const doCancel = async () => {
    if (!token || !clubId || !selected) return;
    setBusy(true);
    try { setError(null); await api.adminCancelReservation(clubId, selected.id, token); setSelected(null); await load(); }
    catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  const cancelSeries = async () => {
    if (!token || !clubId || !selected?.seriesId) return;
    setBusy(true);
    try {
      setError(null);
      const res = await api.adminCancelSeries(clubId, selected.seriesId, token);
      alert(`${res.cancelled} séance(s) future(s) annulée(s).`);
      setSelected(null);
      await load();
    } catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  // Charge les périodes déjà exclues de la série à l'ouverture du panneau (purement informatif —
  // le back a son propre garde-fou anti-doublon, donc un échec de fetch ici n'a pas besoin du
  // traitement plus lourd de SeriesManageDialog, qui distingue « échec » de « rien d'exclu »).
  useEffect(() => {
    if (!excludingPeriod || !token || !clubId || !selected?.seriesId) { setSeriesExcludedDates(null); return; }
    api.adminGetSeries(clubId, selected.seriesId, token).then((d) => setSeriesExcludedDates(d.excludedDates)).catch(() => setSeriesExcludedDates([]));
  }, [excludingPeriod, token, clubId, selected?.seriesId]);

  const excludeSeriesPeriod = async () => {
    if (!token || !clubId || !selected?.seriesId) return;
    const period = resolveExclusionPeriod(excludeStart, excludeEnd);
    if (!period) return;
    setBusy(true);
    try {
      setError(null);
      const res = await api.adminExcludeSeriesPeriod(clubId, selected.seriesId, period, token);
      alert(`${res.cancelled} séance(s) future(s) annulée(s).`);
      setExcludingPeriod(false); setExcludeStart(''); setExcludeEnd('');
      setSelected(null);
      await load();
    } catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  // Création à la volée + sélection (formulaire de création de résa) — la modale sélectionne
  // elle-même le membre créé via le champ `member` du résultat. Le back renvoie directement la
  // ligne membre : plus de `adminGetMembers` complet pour la retrouver par email.
  const createForResa = async (body: CreateMemberBody) => {
    if (!token || !clubId) return { tempPassword: null, existed: false };
    const r = await api.adminCreateMember(clubId, body, token);
    setMembers((cur) => [...cur, r.member]);
    return r;
  };

  const openCreate = (prefill?: CreateEventPrefill) => {
    setCreatePrefill(prefill);
    setError(null);
    setCreateOpen(true);
  };

  // Charge les résas d'un jour ≠ `date` (jour affiché sur la grille), pour que la modale garde
  // conflits/chips justes quand l'utilisateur choisit un autre jour dans le sélecteur.
  const loadReservationsForDate = useCallback(async (dateISO: string): Promise<ClubReservation[]> => {
    if (!token || !clubId) return [];
    const resv = await api.adminGetReservations(clubId, { date: dateISO }, token);
    return resv.reservations;
  }, [token, clubId]);

  // Une place devient un userId : l'invité a déjà été créé par le sélecteur, le serveur ne
  // connaît que des comptes. ⚠️ Une seule porte d'écriture côté serveur (`applyAddParticipant`),
  // qui tient capacité, genre, parts et côté déclaré.
  const seatRef = (s: SeatValue): AdminPlayerRef => s.userId;

  /**
   * Ce que la série VA produire, date par date — sans rien écrire.
   * ⚠️ Les dates viennent du SERVEUR, du MÊME moteur que la création : un aperçu qui
   * calculerait les siennes serait le jumeau divergent de ce qu’on écrit ensuite.
   */
  const previewSeries = async ({ resourceId, ...plan }: SeriesPreviewPlan & { resourceId: string }) => {
    if (!token || !clubId) throw new Error('Session expirée.');
    return api.adminPreviewSeries(clubId, { resourceId, plan }, token);
  };

  const submitCreate = async (form: CreateEventFormState) => {
    if (!token || !clubId) return;
    if (form.resourceIds.length === 0) { setError(`Choisis au moins ${nounForms(clubNouns[0]).feminine ? 'une' : 'un'} ${resourceWord(clubNouns[0])}.`); return; }
    // Le PREMIER terrain porte l'heure de fermeture ; les autres reçoivent le même créneau.
    const target = resById.get(form.resourceIds[0]);
    const closeHour = (target ? dayRangeOf(target) : null)?.close ?? maxClose;
    const endTime = endTimeFrom(form.startTime, form.durationMin, closeHour);
    if (endTime <= form.startTime) { setError("La durée doit produire une fin après le début."); return; }
    setBusy(true);
    try {
      setError(null);
      const courseParams = (form.isCourse && form.type === 'COACHING')
        ? { coachId: form.coachId, capacity: Number(form.capacity), lessonKind: (Number(form.capacity) <= 1 ? 'INDIVIDUAL' : 'COLLECTIVE') as 'INDIVIDUAL' | 'COLLECTIVE', allowSelfEnroll: form.allowSelfEnroll }
        : null;
      if (form.recurring) {
        const r = form.recurrence;
        if (r.endMode === 'DATE' && r.endDate < form.date) { setError('La date de fin doit être après la date de début.'); setBusy(false); return; }
        const res = await api.adminCreateSeries(clubId, {
          // ⚠️ La récurrence reste MONO-terrain : `adminCreateSeries` ne connaît qu’un
          // `resourceId`. Poser N séries d’un coup reste à faire.
          resourceId: form.resourceIds[0],
          type: form.type,
          title: form.title.trim() || undefined,
          // ⚠️ `weekday` est DÉRIVÉ de `weekdays` côté serveur aussi : on ne le saisit jamais
          // à part. Il est ici parce que le corps historique l’exige encore.
          weekday: r.weekdays[0] ?? weekdayOf(form.date),
          weekdays: r.weekdays,
          freq: r.freq,
          startLocal: form.startTime,
          durationMin: form.durationMin,
          startDate: form.date,
          // ⚠️ Une fin par NOMBRE ne fournit AUCUNE date : le serveur la dérive de la dernière
          // occurrence réellement calculée. En envoyer une ici serait un chiffre inventé.
          endDate: r.endMode === 'COUNT' ? '' : r.endDate,
          ...(r.endMode === 'COUNT' ? { endCount: r.endCount } : {}),
          skipDates: r.skipDates,
          excludedPeriods: r.excludedPeriods,
          // La location fixe à l’année : titulaire, prix et note reportés sur chaque séance.
          holder: form.holder ? seatRef(form.holder) : undefined,
          price: form.free ? undefined : (form.price ? Number(form.price) : undefined),
          free: form.free ?? undefined,
          notes: form.notes.trim() || undefined,
          ...(courseParams ? { ...courseParams, enrollmentMode: form.enrollMode } : {}),
        }, token);
        if (res.skipped.length > 0) {
          const conflicts = res.skipped.filter((s) => s.reason === 'SLOT_NOT_AVAILABLE').length;
          const excluded = res.skipped.filter((s) => s.reason === 'EXCLUDED_PERIOD').length;
          const parts: string[] = [];
          if (conflicts > 0) parts.push(`${conflicts} ignorée(s) (créneau déjà pris)`);
          if (excluded > 0) parts.push(`${excluded} exclue(s) (période)`);
          // ⚠️ Ce compte rendu d’après-coup est le RESTE de l’ancien geste : depuis l’aperçu,
          // le club a déjà lu et arbitré ces dates avant de créer. Il ne sert plus que de
          // filet quand un créneau a été pris entre l’aperçu et la validation.
          // ⚠️ APRÈS le rechargement : `load()` commence par `setError(null)`, donc un message
          // posé avant serait effacé dans la seconde — le geste paraîtrait muet.
          await load();
          setError(`${res.created} séance(s) créée(s). ${parts.join('. ')}.`);
          return;
        }
      } else {
        const result = await api.adminCreateReservation(clubId, {
          resourceIds: form.resourceIds, date: form.date, startTime: form.startTime, endTime,
          type: form.type,
          title: form.title.trim() || undefined,
          notes: form.notes.trim() || undefined,
          holder: form.holder ? seatRef(form.holder) : undefined,
          players: form.players.map(seatRef),
          // « Offert » et un prix sont exclusifs côté serveur (VALIDATION_ERROR si les deux).
          price: form.free ? undefined : (form.price ? Number(form.price) : undefined),
          free: form.free ?? undefined,
          notify: form.notify,
          ...(form.playFormat ? { playFormat: form.playFormat } : {}),
          // Ouvrir les places restantes. Le service passe par `setReservationVisibility` :
          // garde de genre et refige des parts compris, jamais une écriture de `visibility`.
          ...(form.openMatch ? { openMatch: {
            targetLevelMin: form.openMatch.level ? form.openMatch.level[0] : null,
            targetLevelMax: form.openMatch.level ? form.openMatch.level[1] : null,
            matchGender: form.openMatch.gender,
          } } : {}),
          ...(courseParams ? { lessonParams: courseParams } : {}),
        }, token);

        // Le serveur rend un compte rendu (`created` / `skipped`), le même quel que soit le
        // nombre de terrains. L'encaissement, lui, ne vaut que pour un terrain (le serveur
        // refuse la combinaison au-delà) : c'est le premier créé.
        const created = result.created[0];

        // ⚠️ Un succès PARTIEL garde la modale ouverte, avec la liste de ce qui n'a pas pu être
        // posé. Fermer et recharger laisserait le club croire qu'il a ses six terrains alors
        // qu'il en a quatre — et le serveur a pris la peine de NOMMER les deux manquants.
        if (result.skipped.length > 0) {
          setCreateReport({ created: result.created.length, skipped: result.skipped });
          await load();
          return;
        }
        setCreateReport(null);

        // ⚠️ L'encaissement reste un 2ᵉ appel : un seul chemin d'écriture de paiement
        // (`addPayment`, avec ses plafonds), et un échec de caisse ne doit pas défaire une
        // réservation déjà créée.
        if (form.payMethod && created?.id) {
          const amount = dueCents(created, resById.get(created.resource.id), peak, tz) / 100;
          if (amount > 0) {
            try {
              const body: AddPaymentBody = { amount, method: form.payMethod };
              if (form.payNote) body.note = form.payNote;
              await api.adminAddPayment(clubId, created.id, body, token);
            } catch (e) {
              setError(`Réservation créée, mais l'encaissement a échoué : ${humanError(e)}. À reprendre depuis la caisse.`);
            }
          }
        }

        // ⚠️ Ce que la création n'a pas pu faire SANS se défaire — un joueur refusé, des places
        // non ouvertes — est rendu par le serveur et doit se LIRE : on garde donc la modale
        // ouverte, comme pour un succès partiel multi-terrains. Fermer sur un compte rendu que
        // personne n'aura lu revient à ne rien dire.
        // ⚠️ Les libellés passent par `visibilityErrMsg`, la porte UNIQUE des refus d'ouverture
        // (`VISIBILITY_ERR`) — un second dictionnaire ici finirait par diverger du premier.
        const refus: string[] = [];
        if (created?.openMatchError) refus.push(`les places n'ont pas été ouvertes : ${visibilityErrMsg(created.openMatchError)}`);
        const rejetes = created?.rejectedPlayers ?? [];
        if (rejetes.length > 0) refus.push(`${rejetes.length === 1 ? 'un joueur n’a' : `${rejetes.length} joueurs n’ont`} pas pu être posé (${visibilityErrMsg(rejetes[0].reason)})`);
        if (refus.length > 0) {
          // ⚠️ APRÈS le rechargement : `load()` commence par `setError(null)`, donc un message
          // posé avant serait effacé dans la seconde — le geste paraîtrait muet.
          await load();
          setError(`Le créneau est créé, mais ${refus.join(' et ')}.`);
          return;
        }
        // Enchaîner : la modale reste ouverte sur le créneau SUIVANT du même terrain.
        if (form.chain) {
          setCreatePrefill({ resourceId: form.resourceIds[0], startTime: endTime, durationMin: form.durationMin });
          await load();
          return;
        }
      }
      setCreateOpen(false);
      await load();
    } catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  // La modale détail affiche déjà, via CashRegister, le jour/l'heure/le terrain/l'organisateur+jauge —
  // le sous-titre du header ferait doublon juste au-dessus (surtout coûteux sur mobile, cf. showRegister ci-dessous).
  const showRegister = !!selected && selected.status !== 'CANCELLED' && (selected.type === 'COURT' || dueOf(selected) > 0);

  return (
    <div ref={rootRef} style={isFs ? { background: th.bg, padding: '22px 26px', minHeight: '100vh', overflow: 'auto' } : undefined}>
      <AdminPageHeader style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px', flexWrap: 'wrap' }}>
        <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: 0, color: th.text }}>Planning du jour</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn type="button" icon="plus" onClick={() => openCreate()}>Ajouter</Btn>
          <button type="button" onClick={() => setCollapsed(!collapsed)} style={chromeBtn}>{collapsed ? 'Afficher le menu' : 'Masquer le menu'}</button>
          <button type="button" onClick={toggleFs} style={chromeBtn}>⛶ {isFs ? 'Quitter' : 'Plein écran'}</button>
        </div>
      </AdminPageHeader>

      {/* barre : navigation jour + statistiques */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" onClick={() => setDate(shiftDate(date, -1))} aria-label="Jour précédent" style={arrow}>‹</button>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 17, color: th.text, lineHeight: 1.1 }}>{fmtDay(date)}</span>
            <div style={{ marginTop: 4 }}><DateField value={date} onChange={setDate} size="sm" /></div>
          </div>
          <button type="button" onClick={() => setDate(shiftDate(date, 1))} aria-label="Jour suivant" style={arrow}>›</button>
          {date !== today && (
            <button type="button" onClick={() => setDate(today)} style={{ border: 'none', background: th.surface2, color: th.text, borderRadius: 999, padding: '6px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>Aujourd&apos;hui</button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 24 }}>
          {stat('Occupation', `${occupancy}%`)}
          {stat('Réservations', String(shown.length))}
          {stat('Reste dû', fmtEuros(outstandingCents))}
        </div>
      </div>

      {/* filtres par type (cliquer pour masquer/afficher) */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {TYPE_ORDER.map((t) => {
          const off = hidden.has(t);
          const c = TYPE_META[t].color;
          return (
            <button key={t} type="button"
              onClick={() => setHidden((prev) => { const n = new Set(prev); if (n.has(t)) n.delete(t); else n.add(t); return n; })}
              style={{
                display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer',
                border: `1px solid ${off ? th.line : c}`, background: off ? 'transparent' : tint(c),
                borderRadius: 999, padding: '5px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                color: off ? th.textFaint : th.text, opacity: off ? 0.6 : 1,
              }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: c }} />
              {typeLabel(t, clubNouns)}
            </button>
          );
        })}
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 4, fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
          <span style={{ width: 14, height: 14, borderRadius: 4, border: `1px dashed ${th.textMute}` }} /> en attente
        </span>
      </div>

      {/* ⚠️ Le bandeau de page se TAIT tant que la modale de création est ouverte : elle porte
          déjà le même `error` dans son pied, et derrière le voile le bandeau est de toute façon
          invisible. Sans cette garde, le même message est écrit DEUX fois — c’est ce que
          `formError`/`pageError` sépare sur les pages tournois et events. */}
      {error && !createOpen && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}

      {loading ? (
        <div style={{ padding: '32px 0', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
      ) : resources.length === 0 ? (
        <div style={{ padding: '24px 0', fontFamily: th.fontUI, color: th.textMute }}>{`Aucun ${resourceWord(clubNouns[0])} actif.`}</div>
      ) : (
        <>
        <div ref={gridRef} style={{ borderRadius: 18, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}`, overflow: 'auto', maxHeight: isFs ? 'calc(100vh - 190px)' : 'calc(100vh - 300px)' }}>
          <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: `${TIME_W}px repeat(${resources.length}, minmax(${COL_MIN_W}px, 1fr))`, minWidth: '100%' }}>
            {/* coin + en-têtes terrains (sticky en haut) */}
            <div style={{ position: 'sticky', top: 0, left: 0, zIndex: 11, background: th.surface, height: HEADER_H, boxSizing: 'border-box', borderBottom: `1px solid ${th.line}` }} />
            {resources.map((r) => (
              <div key={r.id} style={{ position: 'sticky', top: 0, zIndex: 10, background: th.surface, height: HEADER_H, boxSizing: 'border-box', borderLeft: `1px solid ${th.line}`, borderBottom: `1px solid ${th.line}`, padding: '0 10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1 }}>
                <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.name}
                  {courtFormat(typeof r.attributes?.format === 'string' ? r.attributes.format : undefined) && (
                    <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: SINGLE_COLOR }}>Single</span>
                  )}
                </span>
                <span style={{ fontFamily: th.fontUI, fontSize: 11, color: th.textMute }}>{Number(r.price)}€ / créneau</span>
              </div>
            ))}

            {/* gouttière des heures (sticky à gauche) */}
            <div style={{ position: 'sticky', left: 0, zIndex: 5, background: th.surface, height: hours.length * HOUR_H }}>
              {hours.map((h, i) => (
                <div key={h} style={{ position: 'absolute', top: i * HOUR_H + 4, right: 8, fontFamily: th.fontMono, fontSize: 11, color: th.textFaint }}>{String(h).padStart(2, '0')}:00</div>
              ))}
            </div>

            {/* une colonne par terrain */}
            {resources.map((r) => {
              const ghost = dragGhostFor(drag, r.id);
              return (
              <div key={r.id} data-resource-id={r.id}
                onMouseDown={(e) => startCreateDrag(e, r.id)}
                onClick={(e) => {
                  if (draggedRef.current) { draggedRef.current = false; return; }
                  if ((e.target as HTMLElement).closest('button')) return; // ne crée pas si on clique une réservation
                  const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                  const h = Math.floor((e.clientY - rect.top) / HOUR_H) + minOpen;
                  openCreate({ resourceId: r.id, startHour: h });
                }}
                style={{ position: 'relative', height: hours.length * HOUR_H, boxSizing: 'border-box', borderLeft: `1px solid ${th.line}`, cursor: 'copy' }}>
                {hours.map((h, i) => i > 0 && (
                  <div key={h} style={{ position: 'absolute', left: 0, right: 0, top: i * HOUR_H, height: 1, background: th.line }} />
                ))}
                {/* Terrain FERMÉ ce jour-là : hachuré de bout en bout, un seul bloc. */}
                {dayRangeOf(r) === null ? (
                  <div style={{ position: 'absolute', left: 0, right: 0, zIndex: 1, top: 0, height: hours.length * HOUR_H, background: th.takenBg, backgroundImage: hatch }} />
                ) : (
                  <>
                    {dayRangeOf(r)!.open > minOpen && (
                      <div style={{ position: 'absolute', left: 0, right: 0, zIndex: 1, top: 0, height: (dayRangeOf(r)!.open - minOpen) * HOUR_H, background: th.takenBg, backgroundImage: hatch }} />
                    )}
                    {dayRangeOf(r)!.close < maxClose && (
                      <div style={{ position: 'absolute', left: 0, right: 0, zIndex: 1, top: (dayRangeOf(r)!.close - minOpen) * HOUR_H, height: (maxClose - dayRangeOf(r)!.close) * HOUR_H, background: th.takenBg, backgroundImage: hatch }} />
                    )}
                  </>
                )}
                {(byResource.get(r.id) ?? []).map((rv) => {
                  const s = Math.max(localMinutesOfDay(rv.startTime, tz), minOpen * 60);
                  let e = Math.min(localMinutesOfDay(rv.endTime, tz), maxClose * 60);
                  if (e <= s) e = maxClose * 60; // résa finissant après minuit : clampe à la fermeture
                  const top = ((s - minOpen * 60) / 60) * HOUR_H;
                  const height = Math.max(((e - s) / 60) * HOUR_H - 4, 26);
                  const small = height < 46;
                  const pend = rv.status === 'PENDING';
                  const cancelled = rv.status === 'CANCELLED';
                  const dragging = drag?.kind === 'move' && drag.reservationId === rv.id;
                  const c = TYPE_META[rv.type].color;
                  const due = dueOf(rv);
                  const dots = participantPastilles(rv, playersOf(rv), due);
                  return (
                    <button key={rv.id} type="button"
                      onMouseDown={(evt) => startBlockDrag(evt, rv, 'move', s, e)}
                      onMouseEnter={(evt) => { if (dots) scheduleHover(rv, dots, evt.currentTarget); }}
                      onMouseLeave={() => cancelHover(rv.id)}
                      onClick={() => { if (draggedRef.current) { draggedRef.current = false; return; } openRes(rv); }}
                      title={dots ? undefined : `${labelOf(rv)} · ${typeLabel(rv.type, nounOfRes(rv.resource.id))} · ${fmtHM(rv.startTime, tz)}–${fmtHM(rv.endTime, tz)}`}
                      style={{
                        position: 'absolute', top: top + 2, left: 3, right: 3, height, boxSizing: 'border-box',
                        borderRadius: 9, padding: small ? '3px 8px' : '5px 8px', overflow: 'hidden', zIndex: 2, textAlign: 'left',
                        cursor: cancelled ? 'pointer' : 'grab',
                        background: tint(c), boxShadow: `inset 3px 0 0 ${c}`,
                        border: pend ? `1px dashed ${c}` : '1px solid transparent', opacity: dragging ? 0.3 : (pend ? 0.85 : 1),
                        display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', gap: 2,
                      }}>
                      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text, lineHeight: 1.15, display: '-webkit-box', WebkitLineClamp: small ? 1 : 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' }}>{labelOf(rv)}</span>
                      {!small && <span style={{ fontFamily: th.fontMono, fontSize: 10, color: th.textMute, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pend ? 'attente · ' : ''}{fmtHM(rv.startTime, tz)}–{fmtHM(rv.endTime, tz)}</span>}
                      {dots && !small && <span style={{ marginTop: 'auto', display: 'flex' }}><PaymentInitials model={dots} /></span>}
                      {dots && small && (dots.settled
                        ? <span style={{ position: 'absolute', right: 5, bottom: 3, fontSize: 9, fontWeight: 700, color: th.settled, lineHeight: 1 }}>✓</span>
                        : dots.seats.some(Boolean) && <span style={{ position: 'absolute', right: 6, bottom: 4 }}><PaymentInitials model={dots} compact /></span>)}
                      {rv.hasCardFingerprint && (
                        <span title="Empreinte bancaire enregistrée" style={{ fontSize: 11, position: 'absolute', right: small ? 5 : 8, top: small ? 2 : 4 }}>💳</span>
                      )}
                      {!cancelled && !pend && (
                        <div aria-label="Étirer la durée"
                          onMouseDown={(evt) => { evt.stopPropagation(); startBlockDrag(evt, rv, 'resize', s, e); }}
                          onClick={(evt) => evt.stopPropagation()}
                          style={{ position: 'absolute', left: '25%', right: '25%', bottom: -3, height: 8, cursor: 'ns-resize' }} />
                      )}
                    </button>
                  );
                })}
                {ghost && (
                  <div style={{
                    position: 'absolute', zIndex: 3, pointerEvents: 'none', borderRadius: 9,
                    top: ((ghost.startMin - minOpen * 60) / 60) * HOUR_H + 2, left: 3, right: 3,
                    height: Math.max(((ghost.endMin - ghost.startMin) / 60) * HOUR_H - 4, 20),
                    background: ghost.conflict ? 'rgba(224,90,78,0.16)' : `${th.accent}26`,
                    boxShadow: `inset 0 0 0 2px ${ghost.conflict ? '#e05a4e' : th.accent}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <span style={{ fontFamily: th.fontMono, fontSize: 11, fontWeight: 800, color: ghost.conflict ? '#e05a4e' : th.accentInk }}>
                      {fromMinutes(ghost.startMin)}–{fromMinutes(ghost.endMin)}
                    </span>
                  </div>
                )}
              </div>
              );
            })}

            {/* barre d'heure courante */}
            {nowVisible && (
              <div style={{ position: 'absolute', top: HEADER_H + nowTop, left: TIME_W, right: 0, height: 2, background: ACCENTS.coral, zIndex: 6, pointerEvents: 'none' }}>
                <div style={{ position: 'absolute', top: -3, left: -3, width: 8, height: 8, borderRadius: 4, background: ACCENTS.coral }} />
              </div>
            )}
          </div>
        </div>
        <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>{resources.length} {resources.length > 1 ? resourcesHeading(clubNouns).toLowerCase() : resourceWord(clubNouns[0])} · {shown.length} réservation{shown.length > 1 ? 's' : ''} affichée{shown.length > 1 ? 's' : ''}</div>
        </>
      )}

      {hover && !drag && <TilePaymentPopover model={hover.model} anchor={hover.anchor} />}

      {/* modale détail réservation — desktop : carte centrée sur fond obscurci ; mobile : feuille
          plein écran (même traitement que la caisse express mobile) pour ne pas rogner les
          boutons d'encaissement sous 90vh + rembourrage de backdrop. */}
      {selected && (
        <div onClick={isDesktop ? () => setSelected(null) : undefined}
          style={isDesktop
            ? { position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }
            : { position: 'fixed', inset: 0, zIndex: 50, background: th.bg }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Créneau · ${selected.resource.name}`}
            style={isDesktop
              ? { width: '100%', maxWidth: 880, background: th.surface, borderRadius: 18, boxShadow: th.shadow, padding: 24, fontFamily: th.fontUI, maxHeight: '90vh', overflow: 'auto' }
              : { width: '100%', height: '100%', boxSizing: 'border-box', fontFamily: th.fontUI, overflowY: 'auto', padding: '14px 14px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                {/* Le type est LU ici (pastille), jamais choisi : le changer touche le montant dû,
                    la couverture par abonnement, les quotas et la saisie de score — il vit donc en
                    bas de modale, replié. Posé sur la ligne du TITRE et pas sur le sous-titre :
                    celui-ci disparaît sur mobile dès que la caisse est montée (`showRegister`),
                    et l'en-tête de la caisse ne nomme pas le type. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: isDesktop ? 22 : 19, color: th.text, lineHeight: 1.15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.resource.name}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0, borderRadius: 999, padding: '3px 9px', background: tint(TYPE_META[selected.type].color), fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: th.text }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2.5, background: TYPE_META[selected.type].color }} />
                    {typeLabel(selected.type, nounOfRes(selected.resource.id))}
                  </span>
                </div>
                {(isDesktop || !showRegister) && (
                  <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 2 }}>
                    <span style={{ fontFamily: th.fontMono }}>{fmtHM(selected.startTime, tz)} – {fmtHM(selected.endTime, tz)}</span> · {STATUS_LABEL[selected.status]} · <span style={{ color: th.text, fontWeight: 600 }}>{labelOf(selected)}</span>
                  </div>
                )}
              </div>
              <button onClick={() => setSelected(null)} aria-label="Fermer" style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 9, width: 30, height: 30, color: th.textMute, fontSize: 16, flexShrink: 0 }}>✕</button>
            </div>

            {error && (
              <div style={{ ...dangerBanner(th), marginTop: 10 }}>{error}</div>
            )}
            {/* Bandeau d'état — reste à encaisser / soldé. Pour une résa active, l'en-tête de la
                caisse (CashRegister) l'affiche déjà → on ne le garde que pour une résa annulée. */}
            {selected.status === 'CANCELLED' && (() => {
              const dueC = dueOf(selected);
              const paidC = toCents(selected.paidAmount);
              const restC = Math.max(0, dueC - paidC);
              const pct = dueC > 0 ? Math.min(100, Math.round((paidC / dueC) * 100)) : 0;
              const done = dueC > 0 && restC <= 0;
              const tariff = toCents(selected.totalPrice) <= 0 && dueC > 0;
              return (
                <div style={{ marginTop: 10, borderRadius: 12, padding: '9px 13px',
                  background: done ? 'rgba(52,184,136,0.10)' : th.surface2,
                  boxShadow: `inset 0 0 0 1px ${done ? 'rgba(52,184,136,0.30)' : th.line}` }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
                        {dueC <= 0 ? 'Réglé' : done ? 'Statut' : 'Reste'}
                      </span>
                      {dueC <= 0 ? (
                        <span style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 22, letterSpacing: -0.5, lineHeight: 1, color: th.text }}>{fmtEuros(paidC)}</span>
                      ) : done ? (
                        <span style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 19, lineHeight: 1, color: th.settled }}>✓ Soldé</span>
                      ) : (
                        <span style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 24, letterSpacing: -0.5, lineHeight: 1, color: th.due }}>{fmtEuros(restC)}</span>
                      )}
                    </div>
                    {dueC > 0 && (
                      <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, whiteSpace: 'nowrap' }}>
                        Payé <b style={{ color: th.text }}>{fmtEuros(paidC)}</b> / {fmtEuros(dueC)}{tariff ? <span style={{ color: th.textFaint }}> (tarif)</span> : null}
                      </span>
                    )}
                  </div>
                  {dueC > 0 && (
                    <div style={{ marginTop: 7, ...gaugeTrack(th, 5, 999, th.surfaceHi) }}>
                      <div style={{ height: '100%', width: `${pct}%`, borderRadius: 999, background: SETTLED_TINT, transition: 'width .35s ease' }} />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* cours encadré : identité du coach + élèves — AVANT l'encaissement : c'est le
                contenu utile d'un cours (la caisse en tête reléguait les élèves sous le pli). */}
            {selected.lesson?.id && selected.status !== 'CANCELLED' && (
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
                {/* Coach — identité immédiatement visible, avant la liste des élèves ; « Changer »
                    bascule sur le CoachPicker (recherche), qui referme sur sélection réussie. */}
                {coachPickOpen ? (
                  <div style={{ marginBottom: 16 }}>
                    <CoachPicker coaches={coaches} value={null} onSelect={changeCoach} onClear={() => setCoachPickOpen(false)} />
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                    <Avatar
                      firstName={splitCoachName(selected.lesson.coach.name).first}
                      lastName={splitCoachName(selected.lesson.coach.name).last}
                      avatarUrl={selected.lesson.coach.photoUrl}
                      size={34}
                      color={colorForSeed(selected.lesson.id)}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>Coach</div>
                      <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.lesson.coach.name}</div>
                    </div>
                    <button type="button" onClick={() => setCoachPickOpen(true)}
                      style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 8, padding: '5px 10px', color: th.textMute, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                      Changer
                    </button>
                  </div>
                )}

                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: th.textMute, marginBottom: 8 }}>
                  Élèves {capacityLabel(students.filter((s) => s.status === 'CONFIRMED').length, selected.lesson.capacity)}
                </div>
                {students.length === 0 && (
                  <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginBottom: 8 }}>Aucun élève inscrit.</div>
                )}
                {students.filter((s) => s.status !== 'CANCELLED').map((s) => (
                  <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '6px 10px', borderRadius: 9, background: th.surface2 }}>
                    <Avatar firstName={s.firstName} lastName={s.lastName} avatarUrl={s.avatarUrl} size={26} color={colorForSeed(s.id)} />
                    <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text, flex: 1 }}>
                      {s.firstName} {s.lastName}
                      {s.status === 'WAITLISTED' && (
                        <span style={{ color: th.textMute }}> · attente {s.waitlistPosition}</span>
                      )}
                    </span>
                    {s.status === 'WAITLISTED' && (
                      <button type="button" disabled={busy}
                        onClick={() => { setBusy(true); api.adminPromoteStudent(clubId!, selected.lesson!.id, s.id, token!).then(() => loadStudents(selected.lesson!.id)).catch(() => {}).finally(() => setBusy(false)); }}
                        style={{ border: `1px solid ${th.line}`, background: th.surface, color: th.text, borderRadius: 8, padding: '4px 10px', cursor: busy ? 'default' : 'pointer', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600 }}>
                        Promouvoir
                      </button>
                    )}
                    <button type="button" disabled={busy} aria-label={`Retirer ${s.firstName} ${s.lastName}`}
                      onClick={() => { setBusy(true); api.adminRemoveStudent(clubId!, selected.lesson!.id, s.id, token!).then(() => loadStudents(selected.lesson!.id)).catch(() => {}).finally(() => setBusy(false)); }}
                      style={{ border: 'none', background: 'transparent', cursor: busy ? 'default' : 'pointer', color: th.textMute, fontSize: 18, lineHeight: 1, padding: '0 2px' }}>×</button>
                  </div>
                ))}
                <div style={{ marginTop: 8 }}>
                  <PlayerPicker
                    members={members}
                    value={null}
                    busy={busy}
                    onSelect={(m) => {
                      setBusy(true);
                      api.adminEnrollStudent(clubId!, selected.lesson!.id, m.userId, token!)
                        .then(() => loadStudents(selected.lesson!.id))
                        .catch(() => {})
                        .finally(() => setBusy(false));
                    }}
                    onClear={() => {}}
                    onCreate={async (body) => {
                      // Un seul aller-retour réseau : le serveur crée le membre PUIS l'inscrit
                      // dans la même requête (avant : créer, recharger tout l'annuaire pour
                      // retrouver l'id créé par email, puis inscrire — 3 allers-retours au lieu d'1).
                      setBusy(true);
                      try {
                        const r = await api.adminEnrollNewStudent(clubId!, selected.lesson!.id, body, token!);
                        await loadStudents(selected.lesson!.id);
                        return r.createdMember ?? { tempPassword: null, existed: false };
                      } catch {
                        return { tempPassword: null, existed: false };
                      } finally { setBusy(false); }
                    }}
                    placeholder="+ Ajouter un élève…"
                  />
                </div>
              </div>
            )}

            {selected.status !== 'CANCELLED' && (selected.type === 'COURT' || dueOf(selected) > 0 ? (
              <div style={{ marginTop: 12 }}>
                {/* Encaissement type « Caisse » : on sélectionne les joueurs en cliquant la ligne,
                    puis un tap sur le moyen encaisse (optimiste + toast « Annuler »). Le lien
                    « Montant libre, options avancées » (ouvrant la modale Détails/CollectPanel) a été
                    retiré — jugé inutile, le reçu/historique est déjà affiché en dessous dans cette
                    page. `onOpenDetails` sert donc au cas due=0 (« Encaisser un montant… ») ET au
                    lien « Autres moyens… » que la caisse affiche quand le club n'a pas coché les
                    6 moyens (sinon un moyen décoché serait injoignable depuis cette page). */}
                <CashRegister
                  enhanced={club?.cashUi?.common} timezone={club?.timezone}
                  reservation={selected}
                  players={playersOf(selected)}
                  due={dueOf(selected)}
                  members={members}
                  quickMethods={quickMethods}
                  customMethods={customMethods}
                  packagesByUser={packagesByUser}
                  clubId={clubId!}
                  slug={club?.slug ?? ''}
                  token={token!}
                  isDesktop={isDesktop}
                  payAtClubOnly={clubDetail?.payAtClubOnly ?? false}
                  onChanged={onCollected}
                  onOptimisticPay={(intent) => applyPaymentLocally(selected.id, intent)}
                  onOptimisticRefund={(ids) => applyRefundLocally(selected.id, ids)}
                  onOpenDetails={() => setDetailsOpen(true)}
                  onCancel={() => setConfirmCancel(true)}
                  onError={(msg) => setError(msg)}
                />
              </div>
            ) : (
              /* Rien à encaisser (cours / tournoi / événement sans prix) : pas de grande caisse
                 (elle dupliquait l'en-tête et son gros bouton écrasait le contenu) — une rangée
                 d'actions discrète suffit ; « Encaisser un montant… » ouvre la modale Détails. */
              <div style={{ marginTop: 18, paddingTop: 14, borderTop: `1px solid ${th.line}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setDetailsOpen(true)}
                  style={{ border: 'none', boxShadow: `inset 0 0 0 1px ${th.line}`, background: 'transparent', color: th.text, borderRadius: 10, padding: '8px 14px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 }}>
                  Encaisser un montant…
                </button>
                <button type="button" onClick={() => setConfirmCancel(true)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, padding: 0 }}>
                  Annuler la réservation
                </button>
              </div>
            ))}

            {/* Encaissements enregistrés + reçu imprimable — rendu UNIQUE, partagé avec la page
                Caisse (cf. PaymentsLedger). Les deux copies avaient divergé : celle-ci sommait
                encore les montants BRUTS et ne distinguait pas une ligne remboursée. */}
            <PaymentsLedger
              payments={selected.payments}
              participants={selected.participants ?? []}
              tz={tz}
              onReceipt={(p) => setReceiptTarget({ payment: p, rv: selected })}
              onCancel={cancelPayment}
              busy={busy}
            />

            {/* Annulation — le déclencheur « Annuler la réservation » est dans le pied de la caisse
                (onCancel → confirmCancel). Ici : la confirmation, et l'annulation de série si besoin. */}
            {selected.status !== 'CANCELLED' && (confirmCancel || selected.seriesId) && (
              <div style={{ marginTop: 18, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
                {confirmCancel ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text }}>Confirmer l&apos;annulation ?</span>
                    <button onClick={doCancel} disabled={busy} style={{ border: 'none', background: ACCENTS.coral, color: '#fff', borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{busy ? '…' : 'Oui, annuler'}</button>
                    <button onClick={() => setConfirmCancel(false)} style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5 }}>Retour</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setPendingCancelSeries(true)} disabled={busy}
                    style={{ border: `1px solid ${ACCENTS.coral}`, background: 'transparent', color: ACCENTS.coral, borderRadius: 10, padding: '8px 14px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 }}>
                    Annuler toute la série
                  </button>
                )}
              </div>
            )}

            {selected.status !== 'CANCELLED' && selected.seriesId && (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
                {excludingPeriod ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text }}>Exclure une période</span>
                    {seriesExcludedDates && seriesExcludedDates.length > 0 && (
                      <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute }}>
                        Déjà exclu : {seriesExcludedDates.map(periodLabel).join(', ')}
                      </span>
                    )}
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                      <label style={{ fontSize: 11, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        Du
                        <DateField value={excludeStart} onChange={setExcludeStart} size="sm" ariaLabel="Début de la période à exclure" />
                      </label>
                      <label style={{ fontSize: 11, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        au (optionnel)
                        <DateField value={excludeEnd} onChange={setExcludeEnd} size="sm" ariaLabel="Fin de la période à exclure" />
                      </label>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button onClick={excludeSeriesPeriod} disabled={busy || !excludeStart} style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{busy ? '…' : 'Exclure'}</button>
                      <button onClick={() => { setExcludingPeriod(false); setExcludeStart(''); setExcludeEnd(''); }} style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5 }}>Retour</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setExcludingPeriod(true)} disabled={busy}
                    style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.textMute, borderRadius: 10, padding: '8px 14px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 }}>
                    Exclure une période
                  </button>
                )}
              </div>
            )}

            {/* no-show charge */}
            {adminRank && selected.canChargeNoShow && (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${th.line}`, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button onClick={() => setNoShowTarget(selected.id)}
                  style={{ border: `1px solid ${ACCENTS.coral}`, background: 'transparent', color: ACCENTS.coral, borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>
                  💳 Facturer no-show
                </button>
                <NoShowRepeatChip count={selected.organizerNoShowCount} />
              </div>
            )}

          </div>
        </div>
      )}

      {/* Modale « Détails / options » (au-dessus de la caisse) : montant libre, par joueur,
          Ticket CE avec référence, carnet/porte-monnaie, règlements sans encaissement. */}
      {detailsOpen && selected && (
        <div onClick={() => setDetailsOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 58, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: isDesktop ? 880 : 460, background: th.surface, borderRadius: 18, boxShadow: th.shadow, padding: isDesktop ? 24 : 18, fontFamily: th.fontUI, maxHeight: '90vh', overflow: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
              <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 18, color: th.text }}>Détails · options</div>
              <button onClick={() => setDetailsOpen(false)} aria-label="Fermer" style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 9, width: 30, height: 30, color: th.textMute, fontSize: 16 }}>✕</button>
            </div>
            <CollectPanel
              reservation={selected}
              due={dueOf(selected)}
              players={playersOf(selected)}
              members={members}
              quickMethods={quickMethods}
              customMethods={customMethods}
              packagesByUser={packagesByUser}
              collectEmptyPlaces
              settlementPresets={SETTLEMENT_PRESETS}
              subscribedUserIds={subscribedIds}
              columns={isDesktop}
              payAtClubOnly={clubDetail?.payAtClubOnly ?? false}
              clubId={clubId!}
              token={token!}
              onChanged={onCollected}
              onError={(msg) => setError(msg)}
            />
          </div>
        </div>
      )}

      {noShowTarget && selected && (
        <NoShowChargeModal
          clubId={clubId ?? ''}
          reservationId={noShowTarget}
          // ⚠️ Le DÛ, pas `totalPrice` : un créneau facturé au tarif du terrain porte un
          // `totalPrice` à 0 — le défaut tombait à 0 € et le débit était refusé en 400.
          defaultAmount={Math.max(0, dueOf(selected) - toCents(selected.paidAmount)) / 100}
          token={token ?? ''}
          onSuccess={() => { setNoShowTarget(null); load(); }}
          onClose={() => setNoShowTarget(null)}
        />
      )}

      {pendingCancelSeries && (
        <ConfirmDialog
          title="Annuler toute la série ?"
          message="Toutes les séances FUTURES de cette série seront annulées. Le passé est conservé."
          confirmLabel="Annuler la série"
          cancelLabel="Retour"
          busy={busy}
          onConfirm={() => { setPendingCancelSeries(false); cancelSeries(); }}
          onCancel={() => setPendingCancelSeries(false)}
        />
      )}

      {receiptTarget && clubDetail && (
        <>
          <style>{`@media print { body * { visibility: hidden !important; } .receipt-print-overlay, .receipt-print-overlay * { visibility: visible !important; } .receipt-print-overlay { position: absolute; inset: 0; background: #fff !important; } .receipt-print-overlay .no-print { display: none !important; } }`}</style>
          <div className="receipt-print-overlay" onClick={() => setReceiptTarget(null)} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 520, background: '#fff', borderRadius: 18, boxShadow: '0 8px 40px rgba(0,0,0,0.25)', overflow: 'hidden' }}>
              <Receipt payment={toCaissePayment(receiptTarget.payment, receiptTarget.rv)} clubName={clubDetail.name} clubAddress={clubDetail.address} />
              <div className="no-print" style={{ display: 'flex', gap: 10, padding: '12px 24px 20px', background: '#fff' }}>
                <button type="button" onClick={() => window.print()} style={{ flex: 1, border: 'none', background: '#111', color: '#fff', borderRadius: 10, padding: '10px 0', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700 }}>Imprimer</button>
                <button type="button" onClick={() => setReceiptTarget(null)} style={{ border: '1px solid #ccc', background: 'transparent', color: '#555', borderRadius: 10, padding: '10px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>Fermer</button>
              </div>
            </div>
          </div>
        </>
      )}

      {toast && (
        <div role="status" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 55, width: 'min(360px, calc(100vw - 32px))', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 12, background: th.text, color: th.bg, borderRadius: 12, padding: '11px 16px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, boxShadow: th.shadow }}>
          <span style={{ flex: 1 }}>✓ {toast.label}</span>
          <button type="button" onClick={undoReschedule}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, padding: 0 }}>Annuler</button>
        </div>
      )}

      <CreateEventModal
        open={createOpen}
        onClose={() => { setCreateOpen(false); setError(null); setCreateReport(null); }}
        dayRange={dayRangeAt}
        levelEnabled={club?.levelSystemEnabled !== false}
        previewSeries={previewSeries}
        skipped={createReport?.skipped}
        createdCount={createReport?.created}
        onDismissSkipped={() => { setCreateReport(null); setCreateOpen(false); }}
        resources={resources}
        members={members}
        coaches={coaches}
        reservationsOfDay={reservations}
        gridDate={date}
        peak={peak}
        tz={tz}
        prefill={createPrefill}
        busy={busy}
        error={error}
        quickMethods={quickMethods}
        customMethods={customMethods}
        onSubmit={submitCreate}
        createForResa={createForResa}
        loadReservationsForDate={loadReservationsForDate}
      />
    </div>
  );
}
