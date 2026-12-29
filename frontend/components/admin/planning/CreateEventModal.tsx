'use client';
import { useCallback, useEffect, useMemo, useState, CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import {
  AdminResource, ClubReservation, Coach, CourtBlockConflict, CreateMemberBody, ExclusionPeriod, Member,
  PaymentMethod, ReservationType,
  SeriesPreview, SeriesPreviewPlan,
  OpenMatchGender,
} from '@/lib/api';
import { dayKeyInTz } from '@/lib/booking/bookingWindow';
import { effectiveDurations, defaultDuration, endTimeFrom, durationLabel } from '@/lib/booking/duration';
import { tariffCents, fmtEuros, counterMethods } from '@/lib/caisse/caisse';
import { playerCount, capacityFor, defaultPlayFormat, hasFormatChoice, PlayFormat } from '@/lib/booking/courtType';
import { sportHasOpenMatches, sportHasLevels } from '@/lib/level/level';
import {
  parseTimeInput, toMinutes, fromMinutes, findOverlap, smartChips, localMinutesOfDay, weekdayOf, BusySlot,
} from '@/lib/admin/planningTime';
import { TYPE_META, TYPE_ORDER, typeLabel } from '@/lib/booking/reservationType';
import { CoachPicker } from '@/components/admin/planning/CoachPicker';
import { CreateSentence } from '@/components/admin/planning/CreateSentence';
import { CreatePreview, PreviewBusy } from '@/components/admin/planning/CreatePreview';
import { CreatePriceBlock } from '@/components/admin/planning/CreatePriceBlock';
import { CreatePlayersBlock, SeatValue } from '@/components/admin/planning/CreatePlayersBlock';
import { DateField } from '@/components/ui/DateField';
import { ExclusionPeriodsField } from '@/components/admin/ExclusionPeriodsField';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { Icon } from '@/components/ui/Icon';
import { Btn } from '@/components/ui/atoms';
import { DialogShell } from '@/components/ui/DialogShell';
import { FormSection } from '@/components/admin/FormSection';
import { CourtPills, freeCourtIds } from '@/components/admin/agenda/CourtPills';
import { CourtBlocksConflicts } from '@/components/admin/agenda/CourtBlocksConflicts';
import { CreateRecurrenceBlock, RecurrenceValue } from '@/components/admin/planning/CreateRecurrenceBlock';
import { MatchFineSettings } from '@/components/reservations/MatchFineSettings';
import { kicker, moneyStyle, blend, inkOn } from '@/lib/theme/theme';
import { fieldStyle, chipStyle, fieldLabel, hintStyle } from '@/lib/theme/adminFormStyles';
import { nounForms, resourceWord, resourcesHeading, thisResource, theResource, ofResource } from '@/lib/booking/resourceNoun';

const WEEKDAY_NOUNS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
// Raccourcis de durée, dans l'ordre croissant. Ce ne sont QUE des raccourcis : le pas de 15 min
// d'« Autre… » atteignait déjà 30 et 45, qui demandaient juste trop de clics pour un cours court
// ou un créneau d'entretien. Le plancher reste 30 min, comme le stepper.
const DURATION_CHIPS: { label: string; min: number }[] = [
  { label: '30 min', min: 30 }, { label: '45 min', min: 45 },
  { label: '1h', min: 60 }, { label: '1h30', min: 90 }, { label: '2h', min: 120 },
];

/** Ce que la modale émet à la soumission — la composition du body API reste dans la page. */
export interface CreateEventFormState {
  type: ReservationType;
  /** Les terrains visés — une LISTE même à un élément, pour qu'il n'y ait qu'un chemin. */
  resourceIds: string[];
  date: string;
  startTime: string;
  durationMin: number;
  title: string;
  /** Occupant de la place 0 : le titulaire, le payeur par défaut. */
  holder: SeatValue | null;
  /** Les autres places occupées, dans l'ordre des places. */
  players: SeatValue[];
  /** Prix DÉCIDÉ, en euros au format API (« 18.50 ») — ce qui est affiché est ce qui sera écrit. */
  price: string;
  /** Motif d'un créneau offert, ou null. Exclusif avec un prix. */
  free: { reason: string } | null;
  /** Moyen d'encaissement immédiat, ou null (« plus tard »). */
  payMethod: PaymentMethod | null;
  /** Nom du moyen quand le club l'a baptisé lui-même (`method: 'OTHER'`). */
  payNote?: string;
  /** Note interne — l'équipe du club seulement. */
  notes: string;
  /** Prévenir les joueurs posés, par email. */
  notify: boolean;
  /** Simple ou double (tennis, badminton, pickleball) — `null` hors de ces sports. */
  playFormat?: PlayFormat | null;
  /** Rouvrir la modale sur le créneau suivant du même terrain. */
  chain: boolean;
  recurring: boolean;
  /**
   * Ouvrir les places restantes : le créneau naît partie ouverte. `null` = créneau privé.
   * ⚠️ Ne part QU'avec un titulaire et un seul terrain — sans organisateur, une partie ouverte
   * n'a ni hôte ni clé de répartition du prix.
   */
  openMatch: { level: [number, number] | null; gender: OpenMatchGender | null } | null;
  /** Le rythme complet de la série — fréquence, jours, fin, exclusions, décochages. */
  recurrence: RecurrenceValue;
  isCourse: boolean;
  coachId: string;
  capacity: string;
  allowSelfEnroll: boolean;
  enrollMode: 'SERIES' | 'PER_SESSION';
}

export interface CreateEventPrefill {
  resourceId?: string;
  /** Heure de début pleine (clic simple sur la grille). Ignoré si startTime fourni. */
  startHour?: number;
  /** Heure de début précise "HH:MM" (glisser-créer). Prioritaire sur startHour. */
  startTime?: string;
  durationMin?: number;
}

export interface CreateEventModalProps {
  open: boolean;
  onClose: () => void;
  resources: AdminResource[];
  members: Member[];
  coaches: Coach[];
  /** Réservations du jour affiché sur la grille (`gridDate`) — sert aux conflits + chips. */
  reservationsOfDay: ClubReservation[];
  gridDate: string;
  peak: import('@/lib/api').OffPeakHours | null;
  tz: string;
  prefill?: CreateEventPrefill;
  busy: boolean;
  error: string | null;
  /** Moyens standards cochés par le club — MÊME source que la caisse, jamais un 2ᵉ registre. */
  quickMethods?: PaymentMethod[];
  /** Moyens que le club a baptisés lui-même. */
  customMethods?: string[];
  onSubmit: (form: CreateEventFormState) => void;
  /**
   * Le club note-t-il ses joueurs ? Vient de la PAGE — la fourchette de niveau n'a pas de sens
   * dans un club qui a coupé le classement, et le serveur l'efface de toute façon (`keepLevel`).
   */
  levelEnabled?: boolean;
  /**
   * Demande au SERVEUR ce que la série va produire, date par date.
   * ⚠️ Absent = pas de bouton d'aperçu. Jamais de calcul local : l'aperçu et l'écriture doivent
   * sortir du même moteur, sinon le club décoche une date et on en crée une autre.
   */
  previewSeries?: (plan: SeriesPreviewPlan & { resourceId: string }) => Promise<SeriesPreview>;
  createForResa: (body: CreateMemberBody) => Promise<{ tempPassword: string | null; existed: boolean; member?: Member }>;
  /** Charge les résas d'un jour ≠ gridDate pour garder conflits/chips justes. Optionnel. */
  loadReservationsForDate?: (dateISO: string) => Promise<ClubReservation[]>;
  /**
   * La plage d'ouverture d'un terrain à une date, en heures décimales — `null` s'il est fermé
   * ce jour-là.
   * ⚠️ Elle vient de la PAGE, qui passe par `resolveWeeklyHours` comme le serveur. La modale ne
   * recalcule jamais d'horaires : elle lisait `openHour`/`closeHour`, l'héritage que
   * `AdminResource` annote « plus lu par la grille ». Un club ouvert jusqu'à minuit ne pouvait
   * pas créer un créneau de 23 h, et `endTimeFrom` rabotait la fin en silence.
   */
  dayRange?: (resourceId: string, dateISO: string) => { open: number; close: number } | null;
  /**
   * Ce que la dernière création n'a PAS pu poser, nommé par le serveur.
   * ⚠️ Un succès partiel doit se VOIR : quatre terrains posés sur six, sans un mot, le club
   * croit en avoir six. C'est tout l'intérêt du compte rendu que le serveur renvoie.
   */
  skipped?: CourtBlockConflict[];
  /** Nombre de créneaux réellement posés au dernier envoi — pour « 4 créneaux créés sur 6 ». */
  createdCount?: number;
  onDismissSkipped?: () => void;
}

function pad(n: number): string { return String(n).padStart(2, '0'); }

/** « sam. 22 août » — la phrase vivante ne montre jamais un ISO. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

const EMPTY_SEATS = (n: number): Array<SeatValue | null> => Array.from({ length: n }, () => null);

/** Majuscule en tête de phrase (« Ce simulateur est… »). */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** « 2 terrains déjà pris — ils seront sautés », au mot et au genre des ressources prises. */
function busyLabel(nouns: Array<string | undefined>): string {
  const n = nouns.length;
  const fem = nouns.every((x) => nounForms(x).feminine);
  const word = n > 1 ? resourcesHeading(nouns).toLowerCase() : resourceWord(nouns[0]);
  const pris = fem ? (n > 1 ? 'prises' : 'prise') : 'pris';
  const saute = n > 1 ? (fem ? 'elles seront sautées' : 'ils seront sautés') : (fem ? 'elle sera sautée' : 'il sera sauté');
  return `${n} ${word} déjà ${pris} — ${saute}`;
}

export function CreateEventModal({
  open, onClose, resources, members, coaches, reservationsOfDay, gridDate, peak, tz,
  prefill, busy, error, quickMethods, customMethods, onSubmit, createForResa, loadReservationsForDate,
  levelEnabled, previewSeries, dayRange, skipped, createdCount, onDismissSkipped,
}: CreateEventModalProps) {
  const { th } = useTheme();
  const resById = new Map(resources.map((r) => [r.id, r]));
  const minOpen = resources.length ? Math.min(...resources.map((r) => r.openHour)) : 8;
  const maxClose = resources.length ? Math.max(...resources.map((r) => r.closeHour)) : 22;
  const defaultDurOf = (rid: string) => {
    const r = resById.get(rid);
    return r ? defaultDuration(effectiveDurations(r.clubSport.durationsMin, r.clubSport.sport.defaultDurationsMin)) : 60;
  };

  const [type, setType]             = useState<ReservationType>('COURT');
  // ⚠️ Une LISTE, même à un élément : poser un tournoi sur six courts était six saisies. Le
  // mono-terrain — de loin le cas le plus fréquent au comptoir — n'est que la liste à un.
  const [resourceIds, setResourceIds] = useState<string[]>([]);
  const [date, setDate]             = useState(gridDate);
  const [startTime, setStartTime]   = useState('08:00');
  const [startInput, setStartInput] = useState('08:00');
  // Le champ de FIN, comme celui de début : ce qu'on tape n'est validé qu'au blur.
  const [endInput, setEndInput] = useState('09:00');
  const [durationMin, setDurationMin] = useState(60);
  const [customDuration, setCustomDuration] = useState(false);
  const [title, setTitle]           = useState('');
  const [seats, setSeats]           = useState<Array<SeatValue | null>>(EMPTY_SEATS(4));
  const [price, setPrice]           = useState('');
  const [free, setFree]             = useState<{ reason: string } | null>(null);
  const [payIndex, setPayIndex]     = useState<number | null>(null);
  const [notes, setNotes]           = useState('');
  const [notify, setNotify]         = useState(true);
  const [recurring, setRecurring]   = useState(false);
  // Le rythme de la série, en UN objet : fréquence, jours, fin, exclusions, décochages.
  const [recurrence, setRecurrence] = useState<RecurrenceValue>({
    freq: 'WEEKLY', weekdays: [1], endMode: 'DATE', endDate: gridDate, endCount: 12,
    excludedPeriods: [], skipDates: [],
  });
  const [isCourse, setIsCourse]         = useState(false);
  const [coachId, setCoachId]           = useState('');
  const [capacity, setCapacity]         = useState('1');
  const [allowSelfEnroll, setAllowSelfEnroll] = useState(false);
  const [enrollMode, setEnrollMode]     = useState<'SERIES' | 'PER_SESSION'>('SERIES');
  const [otherDayReservations, setOtherDayReservations] = useState<ClubReservation[] | null>(null);
  // Ouvrir les places restantes. Trois états indépendants, comme sur les deux surfaces joueur :
  // la partie est ouverte ou non, sa fourchette est posée ou non, son genre est libre ou non.
  const [openPlaces, setOpenPlaces] = useState(false);
  const [levelLimited, setLevelLimited] = useState(false);
  const [levelRange, setLevelRange] = useState<[number, number]>([3, 5]);
  const [matchGender, setMatchGender] = useState<OpenMatchGender | null>(null);

  // Réinitialise le formulaire à chaque ouverture, depuis le préremplissage (clic grille / drag).
  useEffect(() => {
    if (!open) return;
    const rid = prefill?.resourceId ?? resources[0]?.id ?? '';
    const sh = Math.max(minOpen, Math.min(prefill?.startHour ?? minOpen, maxClose - 1));
    const start = prefill?.startTime ?? `${pad(sh)}:00`;
    const dur = prefill?.durationMin ?? defaultDurOf(rid);
    setType('COURT');
    setResourceIds(rid ? [rid] : []);
    setDate(gridDate);
    setStartTime(start);
    setStartInput(start);
    setDurationMin(dur);
    setCustomDuration(!DURATION_CHIPS.some((d) => d.min === dur));
    setTitle(''); setSeats(EMPTY_SEATS(4)); setPrice(''); setFree(null); setPayIndex(null);
    setNotes(''); setNotify(true);
    setRecurring(false);
    setRecurrence({ freq: 'WEEKLY', weekdays: [weekdayOf(gridDate)], endMode: 'DATE', endDate: gridDate, endCount: 12, excludedPeriods: [], skipDates: [] });
    setIsCourse(false); setCoachId(''); setCapacity('1'); setAllowSelfEnroll(false); setEnrollMode('SERIES');
    setOpenPlaces(false); setLevelLimited(false); setLevelRange([3, 5]); setMatchGender(null);
    setOtherDayReservations(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill]);

  // Le champ affiché suit startTime (chips, changement de terrain…) tant qu'on ne tape pas.
  useEffect(() => { setStartInput(startTime); }, [startTime]);

  // Jour choisi ≠ jour de la grille : recharge les résas de ce jour pour garder conflit/chips justes.
  useEffect(() => {
    if (!open || date === gridDate) { setOtherDayReservations(null); return; }
    if (!loadReservationsForDate) { setOtherDayReservations([]); return; }
    let alive = true;
    loadReservationsForDate(date).then((list) => { if (alive) setOtherDayReservations(list); }).catch(() => { if (alive) setOtherDayReservations([]); });
    return () => { alive = false; };
  }, [open, date, gridDate, loadReservationsForDate]);

  // Le PREMIER terrain coché porte tout ce qui ne peut être que d'un terrain : le tarif, la
  // capacité, l'aperçu du planning, les raccourcis d'heure. Les autres suivent le même créneau.
  const resourceId = resourceIds[0] ?? '';
  // ⚠️ Dès qu'il y a plus d'un terrain, il n'y a plus ni titulaire ni prix à la place : quatre
  // joueurs sur six terrains n'a pas de sens, et le serveur le refuse (MULTI_COURT_NO_PLAYERS).
  const multi = resourceIds.length > 1;
  const resource = resById.get(resourceId);
  // Le mot de chaque ressource (« terrain », « simulateur »…) — jamais « terrain » écrit en dur.
  const nounOf = (id: string) => resById.get(id)?.clubSport?.sport?.resourceNoun;
  const noun = nounOf(resourceId);
  const pickedNouns = resourceIds.map(nounOf);
  // ⚠️ La plage RÉSOLUE du jour visé, fournie par la page — jamais `openHour`/`closeHour`, qui
  // sont l'héritage. `closed` distingue « fermé ce jour-là » de « pas encore de terrain choisi ».
  const range = resourceId ? (dayRange?.(resourceId, date) ?? null) : null;
  const closed = !!resourceId && !!dayRange && range === null;
  const closeHour = range?.close ?? resource?.closeHour ?? maxClose;
  const openMin = (range?.open ?? resource?.openHour ?? minOpen) * 60;
  const closeMin = closeHour * 60;
  const endTime = endTimeFrom(startTime, durationMin, closeHour);
  // ⚠️ Le champ de fin suit la fin CALCULÉE (durée, chips, changement de terrain) tant qu'on n'y
  // tape pas — même contrat que le champ de début. Déclaré APRÈS `endTime` : plus haut, la
  // variable est dans sa zone morte.
  useEffect(() => { setEndInput(endTime); }, [endTime]);

  const dayReservations = date === gridDate ? reservationsOfDay : (otherDayReservations ?? []);
  const busySlots: BusySlot[] = dayReservations
    .filter((rv) => rv.status !== 'CANCELLED')
    .map((rv) => {
      const s = localMinutesOfDay(rv.startTime, tz);
      let e = localMinutesOfDay(rv.endTime, tz);
      if (e <= s) e = 24 * 60;
      return { id: rv.id, resourceId: rv.resource.id, startMin: s, endMin: e };
    });

  const startMin = toMinutes(startTime);
  const endMin = startMin + durationMin;
  // L'état de CHAQUE terrain à l'heure visée — l'information que le `<select>` ne donnait pas,
  // et qui évite de cocher six terrains pour apprendre après coup que deux étaient vendus.
  const courtOptions = resources.map((r) => ({
    id: r.id, name: r.name,
    busy: !!findOverlap(busySlots, r.id, startMin, durationMin),
  }));
  // Les terrains COCHÉS qui sont déjà pris — ce que le geste ne posera pas.
  const busyPicked = courtOptions.filter((c) => c.busy && resourceIds.includes(c.id));
  const conflictSlot = resourceId ? findOverlap(busySlots, resourceId, startMin, durationMin) : null;
  const conflictResa = conflictSlot ? dayReservations.find((rv) => rv.id === conflictSlot.id) : null;
  const conflictName = conflictResa
    ? (conflictResa.title?.trim() || (conflictResa.user ? `${conflictResa.user.firstName} ${conflictResa.user.lastName}` : 'Événement'))
    : '';

  const today = dayKeyInTz(new Date(), tz);
  const nowMin = date === today ? localMinutesOfDay(new Date().toISOString(), tz) : null;
  const chips = resourceId
    ? smartChips({ nowMin, fromMin: startMin, openMin, closeMin, durationMin, busy: busySlots, resourceId })
    : [];

  // Tarif du créneau : ne dépend que du jour de semaine / heure LOCALE, jamais d'une conversion tz
  // réelle (la résa n'existe pas encore) — tz='UTC' avec des minuits factices traite les
  // horaires locaux tels quels, exactement comme `tariffCents` le ferait avec le vrai fuseau.
  const slotTariffCents = resource
    ? tariffCents(`${date}T${startTime}:00.000Z`, `${date}T${endTime}:00.000Z`, 'UTC', peak, resource.price, resource.offPeakPrice)
    : 0;
  const offPeakApplied = !!resource?.offPeakPrice
    && slotTariffCents !== tariffCents(`${date}T${startTime}:00.000Z`, `${date}T${endTime}:00.000Z`, 'UTC', null, resource.price, null);

  const typedCents = price.trim() === '' ? null : Math.round(Number(price.replace(',', '.')) * 100);
  const decidedCents = free ? 0
    : (typedCents != null && Number.isFinite(typedCents) ? Math.max(0, typedCents) : slotTariffCents);

  const methods = useMemo(() => counterMethods(quickMethods, customMethods), [quickMethods, customMethods]);

  // Simple ou double : même choix que le joueur en réservant. Il fixe le nombre de places, donc
  // le prix d'une place. Remis au défaut du sport quand on change de terrain.
  const courtAttrFormat = typeof resource?.attributes?.format === 'string' ? resource.attributes.format : undefined;
  const courtSportKey = resource?.clubSport?.sport?.key;
  const [playFormat, setPlayFormat] = useState<PlayFormat | null>(() => defaultPlayFormat(courtSportKey));
  useEffect(() => { setPlayFormat(defaultPlayFormat(courtSportKey)); }, [courtSportKey]);
  const showFormatChoice = type === 'COURT' && hasFormatChoice(courtSportKey) && courtAttrFormat !== 'single';
  // ⚠️ `capacityFor`, jamais `playerCount` dès qu'un sport est connu : `playerCount` annonce 4
  // places sur un court de tennis. Les deux coïncident au padel.
  const capacityOfCourt = courtSportKey
    ? capacityFor(courtSportKey, courtAttrFormat, showFormatChoice ? playFormat : null)
    : playerCount(courtAttrFormat);
  const occupied = seats.slice(0, capacityOfCourt).filter((s): s is SeatValue => s !== null);
  const holder = seats[0] ?? null;
  const players = seats.slice(1, capacityOfCourt).filter((s): s is SeatValue => s !== null);

  // ⚠️ Le plan de série est construit UNE fois et sert à l'aperçu comme à la soumission :
  // deux constructions divergeraient, et l'aperçu montrerait autre chose que ce qu'on crée.
  const seriesPlan = (): SeriesPreviewPlan & { resourceId: string } => ({
    resourceId,
    freq: recurrence.freq,
    weekdays: recurrence.weekdays,
    startLocal: startTime,
    durationMin,
    startDate: date,
    end: recurrence.endMode === 'COUNT'
      ? { mode: 'COUNT', count: recurrence.endCount }
      : { mode: 'DATE', date: recurrence.endDate },
    excludedPeriods: recurrence.excludedPeriods,
    skipDates: recurrence.skipDates,
  });

  // ── Ouvrir les places restantes ───────────────────────────────────────────────────────────
  // ⚠️ QUATRE conditions, et chacune a sa raison propre : un COURT (un cours ou un tournoi ne
  // se rejoint pas), UN seul terrain et un TITULAIRE (sans organisateur, pas de clé de
  // répartition du prix — le serveur refuse en `OPEN_MATCH_NEEDS_HOLDER`), et un sport où l'on
  // cherche un partenaire. Une série est exclue avec les joueurs, qu'elle ne porte pas non plus.
  const sportKey = resource?.clubSport?.sport?.key;
  const canOpen = type === 'COURT' && !multi && !recurring && holder != null
    && sportHasOpenMatches(sportKey) && occupied.length < capacityOfCourt;
  // ⚠️ `sportHasLevels`, pas `sportHasOpenMatches` : le tennis ouvre des parties sans entrer
  // dans le Glicko. Et le genre survit à un club qui a simplement coupé le classement.
  const showLevel = sportHasLevels(sportKey) && levelEnabled !== false;
  const showGender = sportHasLevels(sportKey);
  const holderIsSubscriber = !!holder && members.some((m) => m.userId === holder.userId && m.isSubscriber);

  const commitStartInput = () => {
    const parsed = parseTimeInput(startInput);
    if (parsed) setStartTime(parsed); else setStartInput(startTime);
  };

  /**
   * Taper la fin fixe la DURÉE — il n'y a qu'un état (`durationMin`), deux façons de l'atteindre.
   * ⚠️ Une fin ≤ début est refusée en silence (le champ revient à sa valeur) plutôt que d'écrire
   * une durée négative : c'est une frappe en cours, pas une intention.
   * ⚠️ Une fin après la fermeture est ACCEPTÉE telle quelle ; c'est `endTimeFrom` qui borne à
   * l'affichage, et le bandeau « fermé ce jour-là » qui prévient.
   */
  const commitEndInput = () => {
    const parsed = parseTimeInput(endInput);
    const mins = parsed ? toMinutes(parsed) : null;
    if (mins != null && mins > startMin) {
      setDurationMin(mins - startMin);
      setCustomDuration(!DURATION_CHIPS.some((d) => d.min === mins - startMin));
    } else {
      setEndInput(endTime);
    }
  };

  /** Du premier créneau vendable à la fermeture — pour un blocage ou une épreuve. */
  const allDay = () => {
    if (!range) return;
    const from = Math.round(range.open * 60);
    const to = Math.round(range.close * 60);
    if (to <= from) return;
    setStartTime(fromMinutes(from));
    setDurationMin(to - from);
    setCustomDuration(true);
  };

  // ⚠️ La durée par défaut suit le PREMIER terrain coché seulement : la recaler à chaque coche
  // effacerait la durée que le comptoir vient de choisir.
  // ⚠️ Une SÉRIE ne porte qu’UN terrain — `adminCreateSeries` ne connaît qu’un `resourceId`.
  // Laisser cocher les six mentait sur toute la ligne : le hero annonçait « 2 terrains », le
  // pied « 2 × 25 € », et le geste n’en posait qu un. Vu en capture, invisible aux tests.
  const handleCourtsChange = (next: string[]) => {
    const wasEmpty = resourceIds.length === 0;
    // En série, on garde le DERNIER coché : c’est le geste qu’on vient de faire.
    const kept = recurring && next.length > 1
      ? [next.find((id) => !resourceIds.includes(id)) ?? next[next.length - 1]]
      : next;
    setResourceIds(kept);
    if (wasEmpty && kept[0] && !customDuration) setDurationMin(defaultDurOf(kept[0]));
  };

  // Cocher « Répéter » avec plusieurs terrains déjà pris : on redescend au premier, sinon la
  // modale continuerait d’annoncer ce qu’elle ne fera pas.
  const handleRecurring = (on: boolean) => {
    setRecurring(on);
    if (on && resourceIds.length > 1) setResourceIds([resourceIds[0]]);
  };

  const handleCreateMember = async (body: CreateMemberBody) => createForResa(body);

  // Miroir de adminCreateReservation (backend) : `lessonParams.capacity` doit être ≥ 1. Le champ
  // est `type="number" min={1}`, mais rien n'empêche de taper "0" ou de le vider au clavier —
  // sans ce contrôle, ça passait ici et retombait sur « Certaines informations sont invalides. »
  // (aucun dictionnaire dédié sur cette page) sans dire lequel des N champs du formulaire.
  const capacityInvalid = isCourse && (!Number.isInteger(Number(capacity)) || Number(capacity) < 1);

  // ⚠️ En multi, un terrain occupé ne bloque PAS le geste : le serveur pose ce qui est libre et
  // NOMME ce qui est pris. Bloquer priverait le club des cinq terrains libres à cause du sixième.
  // ⚠️ Une SÉRIE obéit à la même règle, et l’ignorer la rendait inutilisable : le conflit ne porte
  // que sur la PREMIÈRE date, or le serveur saute les dates prises et crée les autres — l’aperçu
  // l’annonce lui-même (« 11 séances seront créées », la première déjà prise). Le bouton restait
  // pourtant gris. Vu en capture, invisible aux tests.
  const conflictBlocks = !!conflictSlot && !multi && !recurring;
  // ⚠️ `!capacityInvalid` vient de l'autre branche et reste INDISPENSABLE : les deux règles sont
  // indépendantes (l'une parle du terrain occupé, l'autre d'un effectif de cours < 1), et n'en
  // garder qu'une au moment de la fusion ferait repartir un formulaire vers un 400 muet.
  const canSubmit = !busy && resourceIds.length > 0 && !conflictBlocks
    && !(isCourse && !coachId) && !capacityInvalid;

  // Ce que le comptoir a réellement TAPÉ, par opposition à ce que la modale a prérempli toute
  // seule. C'est ça qu'il serait dommage de perdre sur un Échap malheureux.
  const touched = !!title.trim() || !!notes.trim() || occupied.length > 0 || free != null
    || payIndex != null || !!coachId || recurring;

  const handleSubmit = useCallback((chain: boolean) => {
    if (!canSubmit) return;
    const chosen = payIndex != null ? methods[payIndex] : undefined;
    onSubmit({
      type, resourceIds, date, startTime, durationMin, title,
      holder, players,
      // ⚠️ Le prix émis est le prix AFFICHÉ, jamais le champ brut : le tarif pré-rempli est une
      // décision, pas une suggestion — sans ça un créneau offert se refacturerait à la lecture.
      price: free ? '' : (decidedCents / 100).toFixed(2),
      free,
      payMethod: chosen?.method ?? null,
      payNote: chosen?.kind === 'custom' ? chosen.note : undefined,
      notes, notify: occupied.length > 0 && notify, chain,
      playFormat: showFormatChoice ? playFormat : null,
      recurring, recurrence, isCourse, coachId, capacity, allowSelfEnroll, enrollMode,
      // ⚠️ N'est émis que si les quatre conditions tiennent ET que le comptoir a coché : un
      // bloc resté affiché après un changement de type enverrait une ouverture qu'on n'a pas
      // demandée, et le serveur la refuserait au mieux, l'appliquerait au pire.
      openMatch: canOpen && openPlaces
        ? { level: showLevel && levelLimited ? levelRange : null, gender: showGender ? matchGender : null }
        : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSubmit, payIndex, methods, type, resourceIds, date, startTime, durationMin, title, holder,
      players, free, decidedCents, notes, notify, occupied.length, recurring, recurrence,
      isCourse, coachId, capacity, allowSelfEnroll, enrollMode, onSubmit,
      canOpen, openPlaces, showLevel, showGender, levelLimited, levelRange, matchGender,
      showFormatChoice, playFormat]);

  // ⌘/Ctrl + ↵ vaut le bouton principal : le comptoir enchaîne au clavier.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); handleSubmit(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleSubmit]);

  if (!open) return null;

  const label: CSSProperties = fieldLabel(th);
  const input: CSSProperties = fieldStyle(th);
  const chip = (active: boolean): CSSProperties => chipStyle(th, active);
  // L'heure est la valeur qu'on retouche le plus : teintée à l'accent pour se distinguer des
  // autres champs, pas seulement plus grosse. Écrite UNE fois, portée par les DEUX champs.
  const bigTime: CSSProperties = {
    ...fieldStyle(th), width: 118, padding: '9px 12px', textAlign: 'center',
    fontFamily: th.fontMono, fontSize: 24, fontWeight: 700, letterSpacing: 0.5,
    color: th.accentInk,
    background: blend(th.accent, th.surface2, 0.14),
    border: `1.5px solid ${blend(th.accent, th.line, 0.55)}`,
  };
  const hint: CSSProperties = hintStyle(th);

  // Aperçu : 2 h avant le début, 2 h après la fin — une fenêtre CENTRÉE sur le créneau.
  // ⚠️ Jamais bornée aux heures du terrain : le début pré-rempli vient du terrain le plus
  // matinal du club, pas forcément de celui-ci, et un créneau hors ouverture se retrouvait
  // écrasé contre le haut du cadre. ⚠️ Jamais la journée entière non plus — 14 h dans 250 px
  // réduit chaque réservation à une bande de 25 px sans nom lisible.
  const previewFrom = Math.max(0, startMin - 120);
  const previewTo = Math.min(24 * 60, Math.max(endMin + 120, previewFrom + 180));
  const previewBusy: PreviewBusy[] = busySlots
    .filter((b) => b.resourceId === resourceId && b.endMin > previewFrom && b.startMin < previewTo)
    .map((b) => {
      const rv = dayReservations.find((r) => r.id === b.id);
      return {
        id: b.id, startMin: b.startMin, endMin: b.endMin,
        label: rv?.title?.trim() || (rv?.user ? `${rv.user.firstName} ${rv.user.lastName}` : 'Occupé'),
      };
    });

  // ⚠️ Le prix est celui d'UN terrain, et le serveur l'applique à CHACUN : à six terrains, le
  // total dû est six fois ce montant. L'afficher au singulier annoncerait 25 € pour 150 €.
  const totalCents = decidedCents * Math.max(1, resourceIds.length);
  const moneyLabel = free ? 'offert' : (totalCents > 0 ? fmtEuros(totalCents) : 'aucune facturation');
  // ⚠️ En multi, le hero nomme le NOMBRE de terrains, pas le premier : « Terrain 1 » avec six
  // cochés est un mensonge, et c'est la seule ligne que le regard lit avant de valider.
  const where = multi ? `${resourceIds.length} ${resourcesHeading(pickedNouns).toLowerCase()}` : (resource?.name ?? '—');
  const what = title.trim() ? `${title.trim()} · ${where}` : where;

  return (
    <DialogShell
      title="Nouvel événement"
      width={960}
      error={error}
      // ⚠️ Cette modale était la SEULE du back-office à jeter une saisie sans un mot : Échap, le
      // voile et ✕ fermaient sec. « Quelque chose a été tapé » suffit — un instantané complet
      // serait faux dès l'ouverture, le formulaire se préremplissant tout seul (terrain, heure,
      // tarif). Le compte rendu d'un envoi partiel, lui, n'est pas une saisie : il ne garde pas.
      dirty={touched && !(skipped && skipped.length > 0)}
      onClose={onClose}
      footer={(requestClose) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: '100%' }}>
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6, marginRight: 'auto' }}>
            {free ? (
              <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.textMute }}>Offert</span>
            ) : (
              <>
                <span style={moneyStyle(th, 'md', payIndex != null ? 'settled' : 'due')}>{fmtEuros(totalCents)}</span>
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                  {/* ⚠️ En multi, aucun encaissement n'est possible (le serveur le refuse) : le
                      pied dit d'où vient le total au lieu d'annoncer une caisse qui n'existe pas. */}
                  {multi
                    ? `· ${resourceIds.length} × ${fmtEuros(decidedCents)}`
                    : `· ${payIndex != null ? 'encaissé' : 'à encaisser'}`}
                </span>
              </>
            )}
          </span>
          {/* ⚠️ Le compte rendu vit dans le PIED du dialogue : dans le corps, il serait derrière
              le voile — invisible au moment précis où il compte (même règle que l'erreur
              d'enregistrement). Pas de bouton « Libérer » ici : retirer une réservation vendue
              depuis cet écran est un autre geste, qui n'existe pas encore. */}
          {skipped && skipped.length > 0 && (
            <CourtBlocksConflicts
              conflicts={skipped}
              created={createdCount ?? 0}
              requested={(createdCount ?? 0) + skipped.length}
              courtName={(id) => resById.get(id)?.name ?? id}
              timezone={tz}
              busy={busy}
              words={{
                one: 'créneau créé', many: 'créneaux créés',
                notDone: 'non créés', dismiss: 'Terminer',
              }}
              onDismiss={() => onDismissSkipped?.()}
            />
          )}
          {/* ⚠️ « Annuler » passe par `requestClose`, jamais par `onClose` : sinon le geste
              d'annulation le plus évident jette la saisie sans un mot pendant que ✕, à 30 px,
              demande confirmation. */}
          {!(skipped && skipped.length > 0) && (
            <Btn type="button" variant="ghost" onClick={requestClose}>Annuler</Btn>
          )}
          {/* Enchaîner suit UN terrain (la modale rouvre sur le créneau suivant du même court) :
              le geste n'a pas de sens sur six. */}
          {!recurring && !multi && !(skipped && skipped.length > 0) && (
            <Btn type="button" variant="ghost" onClick={() => handleSubmit(true)} disabled={!canSubmit}>
              Créer et enchaîner
            </Btn>
          )}
          <Btn type="button" icon="check" onClick={() => handleSubmit(false)} disabled={!canSubmit}>
            {/* Le libellé dit exactement ce qui va se passer — « Créer 6 créneaux », pas
                « Créer », quand le geste en pose six d'un coup. */}
            {busy ? '…' : recurring ? 'Créer la série'
              : multi ? `Créer ${resourceIds.length} créneaux`
              : "Créer l'événement"}
          </Btn>
        </div>
      )}
    >
      <CreateSentence
        type={type}
        what={what}
        startTime={startTime}
        endTime={endTime}
        dateLabel={dayLabel(date)}
        durationLabel={durationLabel(durationMin)}
        moneyLabel={moneyLabel}
        /* ⚠️ En multi, un chevauchement n'est PAS un blocage : le serveur pose ce qui est libre
            et nomme le reste. Le verdict le dit ainsi, sinon il se lit comme un refus alors que
           le bouton, juste en dessous, reste actif. */
        conflictLabel={busyPicked.length > 0
          ? (multi
            ? busyLabel(busyPicked.map((c) => nounOf(c.id)))
            /* ⚠️ En SÉRIE non plus le conflit ne refuse rien : il ne porte que la PREMIÈRE date,
               et le serveur saute les dates prises. Dire « Chevauche X » sous un bouton actif se
               lit comme un refus — et l’aperçu, juste en dessous, nomme déjà chaque date prise. */
            : recurring
              ? 'La première séance est déjà prise — elle sera sautée'
              : `Chevauche ${conflictName}`)
          : null}
      />

      {/* ── La nature du créneau : première décision, donc pleine largeur au-dessus des deux
             colonnes. En carte dans la colonne de gauche, le quatrième bouton passait seul à la
             ligne — d'où la grille à 2 puis 4 colonnes, qui ne laisse jamais d'orphelin. ── */}
      <div style={{ marginBottom: 14 }}>
        <span style={{ ...kicker(th), display: 'block', marginBottom: 9 }}>Nature du créneau</span>
        <div className="pl-create-types">
          {TYPE_ORDER.map((t) => {
            const on = type === t;
            const c = TYPE_META[t].color;
            return (
              <button key={t} type="button" onClick={() => setType(t)} aria-pressed={on}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer',
                  border: `1.5px solid ${on ? c : th.line}`,
                  background: on ? c : th.surface,
                  color: on ? inkOn(c) : th.text,
                  borderRadius: 13, padding: '11px 10px',
                  fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600,
                  transition: 'background .12s, border-color .12s, color .12s',
                }}>
                <Icon name={TYPE_META[t].icon} size={16} color={on ? inkOn(c) : c} />
                {typeLabel(t, noun)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="pl-create-grid">
        {/* ── Colonne gauche : quand & où ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <FormSection title="Quand & où" icon="calendar">
            {/* ── Les terrains, en puces multi-sélection. Le `<select>` d'avant ne disait RIEN
                   de la disponibilité — et il montait à 21 lignes dans un club bien équipé. ── */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
                <span style={label}>{multi ? `${resourcesHeading(pickedNouns)} · ${resourceIds.length}` : resourceWord(noun, { capital: true })}</span>
                {courtOptions.some((c) => c.busy) && (
                  <button type="button" onClick={() => handleCourtsChange(freeCourtIds(courtOptions))}
                    style={{ ...chipStyle(th, false), padding: '4px 10px', fontSize: 12 }}>
                    Tous les libres
                  </button>
                )}
              </div>
              <CourtPills resources={courtOptions} selected={resourceIds} onChange={handleCourtsChange} />
              {/* ⚠️ Un jour FERMÉ ne se voyait nulle part : le comptoir créait son créneau sans
                     savoir qu'il tombait un jour de fermeture. C'est un avertissement, pas un
                     refus — un club pose légitimement un créneau d'entretien un jour fermé. */}
              {closed && (
                <div style={{ ...hintStyle(th), marginTop: 8, color: th.danger, fontWeight: 600 }}>
                  ⚠ {sentence(thisResource(noun))} est {nounForms(noun).feminine ? 'fermée' : 'fermé'} le {dayLabel(date)} — le créneau sera créé quand même.
                </div>
              )}
              {multi && (
                <div style={{ ...hintStyle(th), marginTop: 6 }}>
                  Le même créneau sur {resourceIds.length} {resourcesHeading(pickedNouns).toLowerCase()}. Les joueurs et l&apos;encaissement
                  ne s&apos;appliquent qu&apos;à une seule réservation : ils reviendront si vous n&apos;en gardez qu&apos;une.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {/* `flex: 1` et pas seulement `minWidth` : empilé sur téléphone, le champ Jour
                  se rétractait à la largeur de sa date pendant que Terrain prenait toute la
                  rangée — deux champs frères de largeurs différentes. */}
              {/* Colonne flex + `width="100%"` : la racine de `DateField` est un `inline-block`
                  de 200 px fixes, donc `flex: 1` seul laissait le champ Jour plus court que
                  Terrain une fois les deux empilés sur téléphone. */}
              <div style={{ flex: 1, minWidth: 150, display: 'flex', flexDirection: 'column' }}>
                <span style={label}>Jour</span>
                <DateField value={date} onChange={setDate} width="100%" />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <span style={label}>Début et fin</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <input
                  aria-label="Heure de début"
                  inputMode="numeric"
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  onBlur={commitStartInput}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  style={bigTime}
                />
                <span aria-hidden style={{ fontFamily: th.fontUI, fontSize: 18, color: th.textFaint }}>→</span>
                {/* ⚠️ La FIN est tapable, et pas seulement déduite d'une durée : bloquer un
                       terrain de 8h à 20h demandait « Autre… » puis 46 clics sur « +15 ».
                       Taper la fin fixe la durée, choisir une durée fixe la fin — un seul état
                       (`durationMin`), deux façons de l'atteindre. */}
                <input
                  aria-label="Heure de fin"
                  inputMode="numeric"
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  onBlur={commitEndInput}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  style={bigTime}
                />
                {/* ⚠️ `flex-basis: 220px` : sous cette largeur les suggestions passent EN BLOC
                    sous l'heure au lieu de s'enrouler à sa droite sur trois rangées, qui
                    laissaient le gros champ suspendu au milieu d'un vide. */}
                {chips.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: '1 1 220px' }}>
                    {chips.map((c) => (
                      <button key={c.key} type="button" onClick={() => setStartTime(fromMinutes(c.startMin))}
                        style={chip(startMin === c.startMin)}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <span style={label}>Durée</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {DURATION_CHIPS.map((d) => (
                  <button key={d.min} type="button" aria-pressed={durationMin === d.min && !customDuration}
                    onClick={() => { setDurationMin(d.min); setCustomDuration(false); }}
                    style={chip(durationMin === d.min && !customDuration)}>{d.label}</button>
                ))}
                <button type="button" aria-pressed={customDuration} onClick={() => setCustomDuration(true)} style={chip(customDuration)}>Autre…</button>
                {/* ⚠️ Offert aux seuls types qui occupent un terrain ENTIER : un tournoi, un
                       événement. Une réservation de comptoir « toute la journée » n'existe pas,
                       et la proposer inviterait à bloquer un court par mégarde. La plage vient
                       de la semaine RÉSOLUE : sans elle, on ne sait pas ce que « la journée »
                       veut dire ce jour-là. */}
                {range && (type === 'TOURNAMENT' || type === 'EVENT') && (
                  <button type="button" onClick={allDay} style={chip(false)}>
                    Toute la journée
                  </button>
                )}
              </div>
              {customDuration && (
                <div style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 9,
                  background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 999, padding: 3,
                }}>
                  <button type="button" aria-label="Quinze minutes de moins" onClick={() => setDurationMin((d) => Math.max(30, d - 15))}
                    style={{
                      border: 'none', background: th.surface, color: th.text, cursor: 'pointer',
                      width: 30, height: 30, borderRadius: 999, fontFamily: th.fontUI, fontSize: 15, fontWeight: 700,
                    }}>−</button>
                  <span style={{ fontFamily: th.fontMono, fontSize: 14, fontWeight: 600, color: th.text, minWidth: 62, textAlign: 'center' }}>
                    {durationMin} min
                  </span>
                  <button type="button" aria-label="Quinze minutes de plus" onClick={() => setDurationMin((d) => d + 15)}
                    style={{
                      border: 'none', background: th.surface, color: th.text, cursor: 'pointer',
                      width: 30, height: 30, borderRadius: 999, fontFamily: th.fontUI, fontSize: 15, fontWeight: 700,
                    }}>+</button>
                </div>
              )}
            </div>
          </FormSection>

          <FormSection title="Détails" icon="info">
            <label htmlFor="pl-create-title" style={label}>Intitulé (optionnel)</label>
            <input id="pl-create-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Maintenance, Tournoi P100…"
              style={{ ...input, width: '100%', boxSizing: 'border-box' }} />
            <div style={{ ...hint, marginTop: 5 }}>Remplace le nom affiché sur le planning et en tête de cette fenêtre.</div>

            {/* La note vit à GAUCHE, avec « quoi & quand » : à droite elle allongeait la colonne
                déjà la plus longue et laissait 300 px de vide sous la récurrence. */}
            <div style={{ marginTop: 14 }}>
              <span style={label}>Note interne</span>
              <textarea
                aria-label="Note interne"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex. clé au comptoir, facture à envoyer…"
                style={{ ...input, width: '100%', boxSizing: 'border-box', resize: 'vertical', fontSize: 14 }}
              />
              <div style={{ ...hint, marginTop: 5 }}>Visible par l&apos;équipe du club, jamais par les joueurs.</div>
            </div>
          </FormSection>

          {type === 'COACHING' && (
            <FormSection title="Cours &amp; élèves" icon="whistle">
              <SwitchRow
                checked={isCourse}
                onChange={setIsCourse}
                title="Cours encadré (coach + élèves)"
                description="Le créneau accueille un coach et une liste d'élèves, au lieu d'une simple réservation."
              />
              {isCourse && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <span style={label}>Coach</span>
                    <CoachPicker
                      coaches={coaches}
                      value={coaches.find((c) => c.id === coachId) ?? null}
                      onSelect={(c) => setCoachId(c.id)}
                      onClear={() => setCoachId('')}
                    />
                  </div>
                  <div>
                    <label htmlFor="pl-create-capacity" style={label}>Capacité (élèves max)</label>
                    <input id="pl-create-capacity" type="number" min={1} value={capacity}
                      onChange={(e) => setCapacity(e.target.value)} style={{ ...input, width: 110 }} />
                    {capacityInvalid && <div style={{ ...hint, color: th.danger, marginTop: 5 }}>Doit être un entier ≥ 1.</div>}
                  </div>
                  <SwitchRow
                    checked={allowSelfEnroll}
                    onChange={setAllowSelfEnroll}
                    title="Ouvert à l'auto-inscription des joueurs"
                    description="Les joueurs peuvent s'inscrire eux-mêmes depuis le site du club."
                  />
                  {recurring && (
                    <div>
                      <label htmlFor="pl-create-enroll" style={label}>Inscription</label>
                      <div style={{ position: 'relative' }}>
                        <select id="pl-create-enroll" value={enrollMode}
                          onChange={(e) => setEnrollMode(e.target.value as 'SERIES' | 'PER_SESSION')}
                          style={{
                            ...input, width: '100%', paddingRight: 34, fontWeight: 600,
                            appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none',
                          }}>
                          <option value="SERIES">À la série (trimestre)</option>
                          <option value="PER_SESSION">Séance par séance</option>
                        </select>
                        <Icon name="chevR" size={14} color={th.textFaint}
                          style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%) rotate(90deg)', pointerEvents: 'none' }} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </FormSection>
          )}

          <FormSection title="Répétition" icon="repeat">
            <SwitchRow
              checked={recurring}
              onChange={handleRecurring}
              title="Répéter ce créneau"
              description="Crée une série au lieu d&apos;un créneau isolé."
            />
            {recurring && (
              <div style={{ marginTop: 12 }}>
                <CreateRecurrenceBlock
                  value={recurrence}
                  onChange={setRecurrence}
                  startTime={startTime}
                  onPreview={previewSeries ? () => previewSeries(seriesPlan()) : undefined}
                />
                <div style={{ ...hint, marginTop: 11 }}>
                  {/* Le titulaire et le prix VALENT désormais pour une série — c&apos;est la location
                      fixe à l&apos;année. Seul l&apos;encaissement immédiat reste hors de portée : il se
                      fait séance par séance, à la caisse. */}
                  Le titulaire, le prix et la note sont reportés sur chaque séance.
                  L&apos;encaissement, lui, se fait séance par séance à la caisse.
                </div>
              </div>
            )}
          </FormSection>
        </div>

        {/* ── Colonne droite : qui & combien ── */}
        <div className="pl-create-recap" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <FormSection title="Sur le planning" icon="grid">
            <CreatePreview
              courtName={resource?.name ?? '—'}
              fromMin={previewFrom}
              toMin={previewTo}
              busy={previewBusy}
              startMin={startMin}
              endMin={endMin}
              clash={!!conflictSlot}
              durationLabel={durationLabel(durationMin)}
            />
          </FormSection>

          {/* ⚠️ Ni joueurs ni encaissement dès qu'il y a plus d'un terrain : quatre joueurs sur
                 six terrains n'a pas de sens, et le serveur le refuse (MULTI_COURT_NO_PLAYERS).
                 Même règle que pour une série, et le hint du bloc Terrains le dit. */}
          {!recurring && !multi && (
            <>
              <FormSection title="Joueurs" icon="users">
                {showFormatChoice && (
                  <div role="group" aria-label="Simple ou double" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                    {(['SINGLE', 'DOUBLE'] as const).map((f) => (
                      <button key={f} type="button" aria-pressed={playFormat === f}
                        onClick={() => setPlayFormat(f)} style={chipStyle(th, playFormat === f)}>
                        {f === 'SINGLE' ? 'Simple · 2 joueurs' : 'Double · 4 joueurs'}
                      </button>
                    ))}
                  </div>
                )}
                <CreatePlayersBlock
                  capacity={capacityOfCourt}
                  seats={seats}
                  onSeats={setSeats}
                  members={members}
                  onCreate={handleCreateMember}
                  busy={busy}
                />
                {occupied.length > 0 && (
                  <div style={{ marginTop: 12, borderTop: `1px solid ${th.line}`, paddingTop: 10 }}>
                    <SwitchRow
                      checked={notify}
                      onChange={setNotify}
                      title="Prévenir les joueurs"
                      description="Un email leur annonce le créneau. Un invité sans email n'en reçoit pas."
                    />
                  </div>
                )}
              </FormSection>

              {/* ── Remplir le terrain : les places restantes s'offrent aux membres du club.
                     ⚠️ Le bloc ne se montre QUE s'il reste une place à donner — sur un terrain
                     complet, « ouvrir » ne veut rien dire, et un bloc toujours là se lit comme
                     un réglage qu'on aurait oublié de remplir. ── */}
              {canOpen && (
                <FormSection title={`Remplir ${theResource(noun)}`} icon="users">
                  <SwitchRow
                    checked={openPlaces}
                    onChange={setOpenPlaces}
                    title="Ouvrir les places restantes"
                    description={`${capacityOfCourt - occupied.length} place${capacityOfCourt - occupied.length > 1 ? 's' : ''} à prendre : la partie apparaît dans « Parties » et les membres peuvent la rejoindre.`}
                  />
                  {openPlaces && (
                    <>
                      {/* ⚠️ La part change de clé en s'ouvrant : gelée sur la CAPACITÉ du terrain,
                             plus partagée entre les présents. Le dire ici, à l'endroit du geste —
                             mais sans montant : le front ne divise JAMAIS un prix. */}
                      <div style={{ ...hint, marginTop: 10 }}>
                        Le prix se répartira sur les {capacityOfCourt} places {ofResource(noun)}. Les places qui
                        restent vides sont à la charge du titulaire.
                      </div>
                      {/* Le MÊME bloc que l'écran de succès de réservation et la carte de Mon
                          agenda : c'est le même réglage, il se présente pareil. */}
                      <MatchFineSettings
                        style={{ marginTop: 12 }}
                        showGender={showGender}
                        gender={matchGender}
                        onGender={setMatchGender}
                        /* Le caissier n'est pas le joueur : rien n'est grisé en amont, et c'est
                           le serveur qui reste la garde du roster (`assertRosterGender`). */
                        viewerSex={null}
                        showLevel={showLevel}
                        limited={levelLimited}
                        onLimited={setLevelLimited}
                        min={levelRange[0]}
                        max={levelRange[1]}
                        onRange={(a, b) => setLevelRange([a, b])}
                      />
                    </>
                  )}
                </FormSection>
              )}
              <FormSection title="Prix &amp; encaissement" icon="euro">
                <CreatePriceBlock
                  tariffCents={slotTariffCents}
                  offPeak={offPeakApplied}
                  price={price}
                  onPrice={setPrice}
                  free={free}
                  onFree={setFree}
                  methods={methods}
                  payIndex={payIndex}
                  onPayIndex={setPayIndex}
                  playerCount={occupied.length}
                  holderIsSubscriber={holderIsSubscriber}
                />
              </FormSection>
            </>
          )}
        </div>
      </div>
    </DialogShell>
  );
}
