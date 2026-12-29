'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useCallback, useEffect, useState } from 'react';
import { useClub } from '@/lib/club/ClubProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, ClubEvent, AdminEventDetail, CreateEventBody, ClubEventKind, ClubReferee, AdminResource, CourtBlockResult } from '@/lib/api';
import { resourcesHeading } from '@/lib/booking/resourceNoun';
import { KIND_LABEL } from '@/lib/events/events';
import { localInputToISO, isoToLocalInput } from '@/lib/datetimeLocal';
import { shiftDatesToNextFuture } from '@/lib/agenda/duplicateAgenda';
import { DateTimeField } from '@/components/ui/DateTimeField';
import { CourtBlocksField, CourtBlocksValue } from '@/components/admin/agenda/CourtBlocksField';
import { CourtBlocksConflicts } from '@/components/admin/agenda/CourtBlocksConflicts';
import { localDays, recurringBlocksSummary } from '@/lib/booking/courtBlocks';
import { Icon } from '@/components/ui/Icon';
import { ActionMenu, kebabStyle } from '@/components/ui/ActionMenu';
import { ACCENTS, dangerBanner, moneyStyle } from '@/lib/theme/theme';
import { formatDateShortTimeRange, waitlistPosition } from '@/lib/tournament/tournament';
import { groupAdminAgenda, agendaItemGroup } from '@/lib/admin/adminAgenda';
import { AgendaAdminCard } from '@/components/admin/AgendaAdminCard';
import { AgendaAdminList } from '@/components/admin/AgendaAdminList';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DialogShell } from '@/components/ui/DialogShell';
import { useDirtyForm } from '@/lib/hooks/useDirtyForm';
import { RecurrenceFields, RecurrenceState } from '@/components/admin/events/RecurrenceFields';
import { SeriesManageDialog } from '@/components/admin/events/SeriesManageDialog';
import { humanError } from '@/lib/errors';
import { FormSection } from '@/components/admin/FormSection';
import { FormHero } from '@/components/admin/FormHero';
import { TYPE_META } from '@/lib/booking/reservationType';
import { fieldStyle, fieldLabel, hintStyle } from '@/lib/theme/adminFormStyles';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { Btn, PillTabs } from '@/components/ui/atoms';
import { requiredText, requiredDateTime, optionalMinNumber } from '@/lib/formValidation';

const KINDS: ClubEventKind[] = ['MELEE', 'STAGE', 'SOIREE', 'INITIATION', 'AUTRE'];

// Codes serveur → français, même dispositif que /admin/tournaments : la bannière affichait
// jusqu'ici le code brut (l'admin lisait littéralement « ORGANIZER_INVALID »). La liste est
// tirée des codes que les routes appelées ICI peuvent réellement lever — event.service.ts
// (create/update/delete + séries) filtré par l'ERROR_STATUS de routes/admin.ts. Un code
// inconnu reste affiché tel quel : plus utile au support qu'un « une erreur est survenue ».
const ERROR_FR: Record<string, string> = {
  ORGANIZER_INVALID: 'Ce membre n’est plus organisateur — choisissez-en un autre ou « Aucun ».',
  VALIDATION_ERROR: 'Formulaire invalide : vérifiez le nom, le type, le sport et les dates.',
  EVENT_NOT_FOUND: 'Cet event n’existe plus.',
  HAS_REGISTRATIONS: 'Cet event a des inscrits : annulez-le plutôt que de le supprimer.',
  ONLINE_PAYMENT_NOT_ENABLED: 'Paiement en ligne indisponible : Stripe inactif, informations légales incomplètes ou montant inférieur à 0,50 €.',
  SERIES_NOT_FOUND: 'Cette série n’existe plus.',
  SERIES_TOO_LONG: 'Série trop longue : 60 occurrences au maximum.',
  SERIES_CANCELLED: 'Cette série est annulée, elle ne peut plus être prolongée.',
  CLUB_MISMATCH: 'Cette série appartient à un autre club.',
  CLUB_NOT_FOUND: 'Club introuvable.',
  END_TIME_REQUIRED: 'Indiquez une heure de fin à l’animation pour pouvoir bloquer des ressources.',
  RESOURCE_NOT_FOUND: 'Une des ressources choisies n’existe plus ou n’est plus active.',
  RESERVATION_NOT_FOUND: 'Une des réservations à libérer n’existe plus — rechargez la page.',
  RESERVATION_NOT_IN_WINDOW: 'Une des réservations à libérer ne concerne plus cette animation — rechargez la page.',
};
const messageFor = (e: unknown) => {
  const code = (e as Error)?.message ?? '';
  return ERROR_FR[code] ?? (code || 'Une erreur est survenue.');
};

const emptyForm = (): CreateEventBody => ({
  name: '', kind: 'MELEE', description: '', startTime: '', endTime: null,
  registrationDeadline: '', capacity: null, price: null, memberOnly: true,
  clubSportId: null, requirePrepayment: false, organizerUserId: null,
});

/**
 * Vérifie côté client les mêmes champs que `validateEventInput` (backend) rend obligatoires ou
 * bornés — avant l'appel API. En mode récurrent (`recurring`), la limite d'inscription n'est
 * PAS exigée (elle est dérivée de `deadlineLeadHours`, jamais envoyée dans ce cas) ; une heure
 * de fin l'est à sa place (elle fixe la durée de chaque occurrence).
 */
function validateEventForm(form: CreateEventBody, recurring: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = requiredText(form.name);
  if (name) errors.name = name;
  const startTime = requiredDateTime(form.startTime, 'Choisissez une date et une heure de début.');
  if (startTime) errors.startTime = startTime;
  if (!recurring) {
    const registrationDeadline = requiredDateTime(form.registrationDeadline, "Choisissez une date et une heure limite d'inscription.");
    if (registrationDeadline) errors.registrationDeadline = registrationDeadline;
  } else if (!form.endTime) {
    errors.endTime = 'Une heure de fin est requise pour une animation récurrente (elle fixe la durée de chaque occurrence).';
  } else if (form.startTime) {
    const durationMin = Math.round((new Date(form.endTime).getTime() - new Date(form.startTime).getTime()) / 60000);
    if (durationMin <= 0) errors.endTime = 'La fin doit être après le début.';
  }
  const capacity = optionalMinNumber(form.capacity ?? null, 1, 'Doit être ≥ 1, ou laissez vide.');
  if (capacity) errors.capacity = capacity;
  const price = optionalMinNumber(form.price ?? null, 0, 'Montant ≥ 0, ou laissez vide.');
  if (price) errors.price = price;
  return errors;
}

export default function AdminEventsPage() {
  const { club } = useClub();
  const { token } = useAuth();
  const { th } = useTheme();
  const [list, setList] = useState<ClubEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<CreateEventBody | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminEventDetail | null>(null);
  const [menuFor, setMenuFor] = useState<ClubEvent | null>(null);
  // pageError : gestes hors dialogue (statut depuis une carte, suppression, séries) → bandeau
  // de page. formError : échec de save() / toggleGroupChat() (partent du dialogue ouvert) →
  // passé à DialogShell, rendu dans son pied (le bandeau de page serait derrière le voile,
  // invisible au moment où il compte). Même dispositif que /admin/tournaments.
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [stripeActive, setStripeActive] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClubEvent | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [recurrence, setRecurrence] = useState<RecurrenceState>({ weekday: 1, endDate: '', deadlineLeadHours: 4, excludedPeriods: [] });
  const [managingSeriesId, setManagingSeriesId] = useState<string | null>(null);
  const [organizers, setOrganizers] = useState<ClubReferee[]>([]);
  const [seriesDetail, setSeriesDetail] = useState<{ excludedDates: import('@/lib/api').ExclusionPeriod[] } | null>(null);
  const [seriesDetailFailed, setSeriesDetailFailed] = useState(false);
  const [resources, setResources] = useState<AdminResource[]>([]);
  // Les blocages vivent HORS de `form` : ils ne partent pas dans le body de l'event (deux
  // appels distincts), et `useDirtyForm` ne doit pas les voir passer par là.
  const [blocks, setBlocks] = useState<CourtBlocksValue>({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
  const [blocksLoaded, setBlocksLoaded] = useState<CourtBlocksValue | null>(null);
  const [blocksStale, setBlocksStale] = useState(false);
  const [blockResult, setBlockResult] = useState<CourtBlockResult | null>(null);
  const [blocksBusy, setBlocksBusy] = useState(false);
  const dirty = useDirtyForm(form, ['groupChatEnabled']);

  useEffect(() => { setNow(new Date()); }, []);

  // ⚠️ L'échec est PORTÉ, pas avalé : une liste vide se lirait « ce club n'a aucun event »
  // alors qu'on n'a simplement rien reçu (cf. `AgendaAdminList.loadError`).
  const reload = useCallback(() => {
    if (!club || !token) return;
    setLoadError(null);
    api.adminGetEvents(club.id, token)
      .then((l) => { setList(l); })
      .catch(() => setLoadError('Vos events n’ont pas pu être chargés.'));
  }, [club?.id, token]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetClub(club.id, token).then((c) => setStripeActive(c.stripeAccountStatus === 'ACTIVE')).catch(() => {});
  }, [club?.id, token]);
  // Vivier des organisateurs (membres portant la facette). Vivier indisponible → liste vide :
  // le formulaire reste utilisable, l'event se crée simplement sans organisateur désigné.
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetOrganizers(club.id, token).then(setOrganizers).catch(() => setOrganizers([]));
  }, [club?.id, token]);
  useEffect(() => {
    if (!club || !token || !managingSeriesId) { setSeriesDetail(null); setSeriesDetailFailed(false); return; }
    setSeriesDetail(null); setSeriesDetailFailed(false);
    api.adminGetEventSeries(club.id, managingSeriesId, token)
      .then(setSeriesDetail)
      .catch(() => setSeriesDetailFailed(true));
  }, [club?.id, token, managingSeriesId]);
  // Terrains du club (tous sports) : la section « Terrains » filtre elle-même sur le sport de
  // l'animation. Échec → liste vide, le formulaire reste utilisable, l'event se crée sans blocage.
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetResources(club.id, token).then(setResources).catch(() => setResources([]));
  }, [club?.id, token]);

  if (!club || !token) return null;

  /**
   * Terrains offerts. ⚠️ `clubSportId` est NULLABLE sur une animation : sans sport déclaré, tous
   * les terrains actifs du club sont offerts — c'est la même règle que le serveur applique.
   */
  const courtsForSport = (clubSportId: string | null) =>
    resources.filter((r) => r.isActive && (clubSportId == null || r.clubSport.id === clubSportId))
      .map((r) => ({ id: r.id, name: r.name, noun: r.clubSport.sport?.resourceNoun }));

  const courtName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;

  const blocksDirty = blocksLoaded == null
    ? blocks.resourceIds.length > 0
    : JSON.stringify(blocks) !== JSON.stringify(blocksLoaded);

  /** Pose les blocages sur une animation qui existe. Garde le dialogue ouvert s'il y a des conflits. */
  const applyBlocks = async (id: string) => {
    const res = await api.adminSetCourtBlocks(club.id, 'events', id, blocks, token);
    setBlocksStale(false);
    setBlocksLoaded(blocks);
    if (res.conflicts.length > 0) {
      // Le dialogue reste OUVERT, désormais en mode édition sur l'animation qui existe.
      setEditingId(id);
      setBlockResult(res);
      return false;
    }
    setBlockResult(null);
    return true;
  };

  const save = async () => {
    if (!form) return;
    const errors = validateEventForm(form, !editingId && recurring);
    if (Object.keys(errors).length > 0) { setFieldErrors(errors); return; }
    setFieldErrors({});
    setFormError(null);
    try {
      if (!editingId && recurring) {
        const durationMin = Math.round((new Date(form.endTime!).getTime() - new Date(form.startTime).getTime()) / 60000);
        const result = await api.adminCreateEventSeries(club.id, {
          name: form.name, kind: form.kind, description: form.description,
          capacity: form.capacity, price: form.price, memberOnly: form.memberOnly,
          requirePrepayment: form.requirePrepayment, clubSportId: form.clubSportId,
          organizerUserId: form.organizerUserId ?? null,
          weekday: recurrence.weekday, startLocal: form.startTime.slice(11, 16),
          durationMin, deadlineLeadMinutes: recurrence.deadlineLeadHours * 60,
          startDate: form.startTime.slice(0, 10), endDate: recurrence.endDate,
          status: 'PUBLISHED',
          excludedPeriods: recurrence.excludedPeriods,
        }, token);
        if (result.excluded > 0) {
          alert(`${result.created} occurrence(s) créée(s), ${result.excluded} exclue(s) (période).`);
        }
        if (blocks.resourceIds.length > 0) {
          try {
            const blockRes = await api.adminSetSeriesCourtBlocks(club.id, result.seriesId, blocks, token);
            const totalCreated = blockRes.createdSeries.reduce((s, x) => s + x.created, 0);
            const totalSkipped = blockRes.createdSeries.reduce((s, x) => s + x.skipped.length, 0);
            if (totalSkipped > 0) {
              alert(`${totalCreated} blocage(s) créé(s), ${totalSkipped} déjà réservé(s) (ignorés).`);
            }
          } catch (e) {
            // ⚠️ La série d'animations existe déjà (premier appel réussi) : on prévient sans
            // annuler la création, pas de retour en arrière possible depuis ce dialogue.
            setFormError(messageFor(e));
          }
        }
        setForm(null); setEditingId(null); setRecurring(false); reload();
      } else {
        const body = { ...form, startTime: localInputToISO(form.startTime), registrationDeadline: localInputToISO(form.registrationDeadline), endTime: form.endTime ? localInputToISO(form.endTime) : null };
        const saved = editingId
          ? await api.adminUpdateEvent(club.id, editingId, body, token)
          : await api.adminCreateEvent(club.id, body, token);

        // ⚠️ DEUX appels : l'event, puis ses terrains. À la création, on ne pose que si un
        // terrain est coché ; en édition on pose toujours (décocher le dernier terrain doit
        // rendre les courts).
        const id = editingId ?? saved.id;
        const done = (editingId || blocks.resourceIds.length > 0) ? await applyBlocks(id) : true;
        reload();
        if (!done) return; // conflits : le dialogue reste ouvert
        setForm(null); setEditingId(null); setRecurring(false);
      }
    } catch (e) {
      setFormError(messageFor(e));
      // ⚠️ Recharger MÊME EN ÉCHEC : si c'est le second appel qui a échoué, l'event a déjà été
      // écrit. Sans ça l'écran garde une liste périmée (leçon de ReservationPlayersInline).
      reload();
    }
  };

  const extendSeries = async (seriesId: string, endDate: string) => {
    try { await api.adminExtendEventSeries(club.id, seriesId, endDate, token); setManagingSeriesId(null); reload(); }
    catch (e) { setPageError(messageFor(e)); }
  };
  const cancelSeries = async (seriesId: string) => {
    try { await api.adminCancelEventSeries(club.id, seriesId, token); setManagingSeriesId(null); reload(); }
    catch (e) { setPageError(messageFor(e)); }
  };
  const excludePeriod = async (seriesId: string, period: { start: string; end: string }) => {
    setPageError(null);
    try {
      const res = await api.adminExcludeEventSeriesPeriod(club.id, seriesId, period, token);
      reload();
      try {
        const detail = await api.adminGetEventSeries(club.id, seriesId, token);
        setSeriesDetail(detail);
        setSeriesDetailFailed(false);
      } catch { /* garde l'état seriesDetail/seriesDetailFailed précédent si le re-fetch échoue aussi */ }
      if (res.cancelled > 0) {
        alert(`${res.cancelled} occurrence(s) à venir annulée(s).`);
      }
    } catch (e) { setPageError(humanError(e)); }
  };

  const setStatus = async (id: string, status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED') => {
    setPageError(null);
    try { await api.adminUpdateEvent(club.id, id, { status }, token); reload(); }
    catch (e) { setPageError(messageFor(e)); }
  };

  const removeEvent = async (id: string) => {
    setPageError(null);
    try { await api.adminDeleteEvent(club.id, id, token); reload(); }
    catch (e) { setPageError(messageFor(e)); }
  };

  // Chat de groupe : bascule immédiate (jamais déférée à « Enregistrer »), même principe que
  // sur /admin/tournaments — fermer un chat déjà créé doit être effectif tout de suite. N'a de
  // sens qu'en édition (id réel à cibler) ; à la création le défaut serveur (true) suffit.
  // Erreur dans formError (pas pageError) : le geste part du dialogue ouvert, un bandeau de
  // page serait derrière le voile — même raison que save().
  const toggleGroupChat = async (enabled: boolean) => {
    if (!form || !editingId) return;
    setFormError(null);
    try {
      await api.adminToggleEventGroupChat(club.id, editingId, enabled, token);
      setForm({ ...form, groupChatEnabled: enabled });
      reload();
    } catch (e) { setFormError(messageFor(e)); }
  };

  const closeForm = () => {
    setForm(null); setEditingId(null); setFormError(null); setFieldErrors({});
    setBlockResult(null); setBlocksStale(false);
    setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
    setBlocksLoaded(null);
  };

  const startEdit = (e: ClubEvent) => {
    setFormError(null);
    setFieldErrors({});
    setEditingId(e.id);
    setForm({
      name: e.name, kind: e.kind, description: e.description ?? '',
      startTime: isoToLocalInput(e.startTime), endTime: e.endTime ? isoToLocalInput(e.endTime) : null,
      registrationDeadline: isoToLocalInput(e.registrationDeadline),
      capacity: e.capacity, price: e.price != null ? Number(e.price) : null, memberOnly: e.memberOnly,
      clubSportId: e.clubSportId ?? null, requirePrepayment: e.requirePrepayment ?? false,
      groupChatEnabled: e.groupChatEnabled ?? true,
      // Repris tel quel, JAMAIS neutralisé contre le vivier (même principe que le J/A sur
      // /admin/tournaments) : l'organisateur garde sa mission si on lui retire la facette, et un
      // vivier encore en vol ne doit pas effacer une désignation légitime au premier
      // « Enregistrer ». Hors vivier, le select affiche une option de repli (cf. organizerOrphan).
      organizerUserId: e.organizerUserId ?? null,
    });
    // Blocages déjà posés : la section s'ouvre sur la réalité, et `stale` dit si les horaires
    // de l'animation ont bougé depuis la pose.
    setBlockResult(null);
    api.adminGetCourtBlocks(club.id, 'events', e.id, token)
      .then((v) => {
        const value = { resourceIds: v.resourceIds, fromHm: v.fromHm, toHm: v.toHm };
        setBlocks(value); setBlocksLoaded(value); setBlocksStale(v.stale);
      })
      .catch(() => { setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' }); setBlocksLoaded(null); });
  };

  const startDuplicate = (ev: ClubEvent) => {
    setFormError(null);
    setFieldErrors({});
    setEditingId(null);   // mode création : la sauvegarde empruntera adminCreateEvent
    setRecurring(false);  // un duplicata est un ponctuel, jamais une série
    const dates = shiftDatesToNextFuture(
      {
        startTime: isoToLocalInput(ev.startTime),
        endTime: ev.endTime ? isoToLocalInput(ev.endTime) : null,
        registrationDeadline: isoToLocalInput(ev.registrationDeadline),
      },
      new Date(),
    );
    setForm({
      name: `${ev.name} (copie)`, kind: ev.kind, description: ev.description ?? '',
      startTime: dates.startTime, endTime: dates.endTime, registrationDeadline: dates.registrationDeadline,
      capacity: ev.capacity, price: ev.price != null ? Number(ev.price) : null, memberOnly: ev.memberOnly,
      clubSportId: ev.clubSportId ?? null, requirePrepayment: (ev.requirePrepayment ?? false) && stripeActive,
      // Contrairement à l'édition, dupliquer CRÉE un event — et createEvent valide toujours la
      // désignation (updateEvent, lui, ne valide que sur changement, pour ne pas figer un event
      // dont l'organisateur a été déchu). Copier un organisateur hors vivier condamnerait donc
      // le duplicata à ORGANIZER_INVALID : même geste que le J/A sur /admin/tournaments.
      organizerUserId: ev.organizerUserId && organizers.some((o) => o.userId === ev.organizerUserId) ? ev.organizerUserId : null,
    });
    // ⚠️ Dupliquer ne recopie PAS les terrains : la copie tombe sur d'autres dates, les
    // blocages de l'original n'y veulent rien dire.
    setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
    setBlocksLoaded(null); setBlocksStale(false); setBlockResult(null);
  };

  const openDetail = (id: string) =>
    api.adminGetEvent(club.id, id, token).then(setDetail).catch(() => setDetail(null));

  const removeReg = async (eventId: string, regId: string) => {
    await api.adminRemoveEventRegistration(club.id, eventId, regId, token);
    openDetail(eventId); reload();
  };
  const promoteReg = async (eventId: string, regId: string) => {
    await api.adminPromoteEventRegistration(club.id, eventId, regId, token);
    openDetail(eventId); reload();
  };

  // Le champ = le vocabulaire partagé + sa largeur. Les ex-constantes locales `label` et `input`
  // (deux dialectes de plus) ont disparu au profit de `fieldLabel`/`fieldStyle`.
  const field = { ...fieldStyle(th), width: '100%', boxSizing: 'border-box' as const };
  // Les dates du hero, dans le fuseau DU CLUB. `form.startTime` est une heure murale
  // ("YYYY-MM-DDTHH:mm") : sans début saisi, on ne fabrique pas de date, on le dit.
  const heroWhen = form?.startTime
    ? formatDateShortTimeRange(
        localInputToISO(form.startTime),
        form.endTime ? localInputToISO(form.endTime) : null,
        club.timezone,
      )
    : 'Dates à choisir';
  /**
   * Le verdict du hero : l'ÉTAT DE PUBLICATION, la seule chose que ce formulaire ne disait nulle
   * part — sauf pour une série, toujours créée PUBLIÉE (cf. `save()`), ce que rien n'annonçait
   * non plus.
   * ⚠️ Surtout PAS le récap des terrains bloqués : la section « Terrains » le porte déjà, plus
   * bas, exactement là où l'on coche (test de source `courtBlocksSingleImpl`).
   */
  const heroState: { text: string; tone: 'ok' | 'warn' | 'neutral' } = (() => {
    if (!editingId && recurring) return { text: 'Série publiée d’emblée · visible des joueurs ✓', tone: 'ok' };
    const status = editingId ? list.find((e) => e.id === editingId)?.status : null;
    if (status === 'PUBLISHED') return { text: 'Publié · visible des joueurs ✓', tone: 'ok' };
    if (status === 'CANCELLED') return { text: '⚠ Annulé', tone: 'warn' };
    if (status === 'DRAFT') return { text: 'Brouillon · invisible des joueurs', tone: 'neutral' };
    return { text: 'Créé en brouillon · à publier ensuite', tone: 'neutral' };
  })();
  const btn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 10, padding: '10px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14 };
  const ghost = { border: `1px solid ${th.line}`, cursor: 'pointer', background: 'transparent', color: th.textMute, borderRadius: 9, padding: '7px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 };
  const primarySm = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 9, padding: '7px 13px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 };
  const cardPrimary = { border: 'none', cursor: 'pointer', background: th.surface2, color: th.text, borderRadius: 9, padding: '7px 13px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 };

  // L'organisateur garde sa mission si on lui retire la facette (miroir du J/A, cf.
  // /admin/tournaments) : il peut donc être absent du vivier. Sans option pour lui, le select
  // retomberait sur « Aucun » et mentirait — et un « Enregistrer » sans modification effacerait
  // la désignation. Libellé neutre à dessein : hors vivier chargé, on ne sait pas *pourquoi* il
  // n'y est pas (facette retirée, vivier encore en vol, ou fetch en échec) — on ne l'invente pas.
  const organizerOrphan = form?.organizerUserId != null && !organizers.some((o) => o.userId === form.organizerUserId);

  const renderCard = (e: ClubEvent) => {
    const key = agendaItemGroup(e.status, e.startTime, e.endTime, now!);
    const actions = (
      <>
        {key === 'draft' && <button onClick={() => setStatus(e.id, 'PUBLISHED')} style={primarySm}>Publier</button>}
        {key !== 'draft' && key !== 'cancelled' && (
          <button onClick={() => openDetail(e.id)} style={cardPrimary}>Inscrits</button>
        )}
        <button onClick={() => startEdit(e)} style={ghost}>Modifier</button>
        <button onClick={() => setMenuFor(e)} aria-label={`Actions — ${e.name}`} style={kebabStyle(th.line, th.text)}>⋮</button>
      </>
    );
    return (
      <AgendaAdminCard
        startTime={e.startTime} endTime={e.endTime} timezone={club.timezone}
        icon="bolt"
        accent={ACCENTS.cyan}
        stripe={key}
        faded={key === 'past' || key === 'cancelled'}
        tag={KIND_LABEL[e.kind]}
        title={e.name}
        dateLabel={formatDateShortTimeRange(e.startTime, e.endTime, club.timezone)}
        deadline={e.registrationDeadline}
        now={now}
        ratio={e.capacity != null && e.capacity > 0 ? Math.min(1, e.confirmedCount / e.capacity) : null}
        full={e.capacity != null && e.confirmedCount >= e.capacity}
        countLabel={`${e.confirmedCount}${e.capacity != null ? ` / ${e.capacity}` : ''} inscrits`}
        waitlist={e.waitlistCount}
        chips={[e.sport?.name ?? null, e.price != null ? `${Number(e.price)} €` : null, e.memberOnly ? 'Membres' : null, e.requirePrepayment ? 'CB en ligne' : null, e.seriesId ? 'Série' : null]}
        actions={actions}
        stackActions
      />
    );
  };

  const menuGroup = menuFor ? agendaItemGroup(menuFor.status, menuFor.startTime, menuFor.endTime, now!) : null;
  const menuCanDelete = menuFor ? menuFor.confirmedCount === 0 && menuFor.waitlistCount === 0 : false;

  return (
    <div>
      <AdminPageHeader style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, color: th.text, margin: 0 }}>Animations</h1>
        <button onClick={() => { setFormError(null); setFieldErrors({}); setEditingId(null); setForm(emptyForm()); }} style={btn}><Icon name="plus" size={15} color={th.onAccent} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />Nouvelle animation</button>
      </AdminPageHeader>

      {pageError && (
        <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{pageError}</div>
      )}

      {form && (
        <DialogShell
          title={editingId ? "Modifier l'animation" : 'Nouvelle animation'}
          width={720}
          dirty={dirty || blocksDirty}
          error={formError}
          onClose={closeForm}
          footer={(requestClose) => (<>
            {/* ⚠️ « Annuler » passe par `requestClose`, jamais par `onClose` : sinon il jette la
                saisie sans un mot pendant que ✕, à 30 px, demande confirmation. */}
            <Btn onClick={save} icon="check">{editingId ? 'Enregistrer' : 'Créer (brouillon)'}</Btn>
            <Btn variant="ghost" onClick={requestClose}>Annuler</Btn>
            {blockResult && (
              <CourtBlocksConflicts
                conflicts={blockResult.conflicts}
                created={blockResult.created}
                requested={blockResult.requested}
                courtName={courtName}
                timezone={club.timezone}
                busy={blocksBusy}
                onFree={async (ids) => {
                  setBlocksBusy(true); setFormError(null);
                  try {
                    const res = await api.adminFreeCourtConflicts(club.id, 'events', editingId!, ids, blocks, token);
                    setBlockResult(res.conflicts.length ? res : null);
                    if (res.conflicts.length === 0) { setForm(null); setEditingId(null); }
                  } catch (e) { setFormError(messageFor(e)); }
                  finally { setBlocksBusy(false); reload(); }
                }}
                onDismiss={() => { setBlockResult(null); setForm(null); setEditingId(null); }}
              />
            )}
          </>)}
        >
          {/* Ce qui va être créé, toujours vrai, toujours visible pendant qu'on descend le
              formulaire — et surtout ce que les terrains cochés vont FAIRE, dit avant le clic. */}
          <FormHero
            testId="event-hero"
            color={TYPE_META.EVENT.color}
            icon={TYPE_META.EVENT.icon}
            title={form.name.trim() || 'Nouvelle animation'}
            /* ⚠️ UNE chaîne, pas deux spans côte à côte : séparés par une simple gouttière,
               « Mêlée » et « Dates à choisir » se lisaient comme une seule phrase. */
            facts={[KIND_LABEL[form.kind], heroWhen].join(' · ')}
            aside={form.price ? (
              <div style={{ ...moneyStyle(th, 'display'), lineHeight: 1 }}>{form.price} €</div>
            ) : (
              <div style={{ fontFamily: th.fontDisplay, fontSize: 17, fontWeight: 700, color: th.textMute, lineHeight: 1.15 }}>
                gratuit
              </div>
            )}
            verdict={heroState.text}
            verdictTone={heroState.tone}
          />

          <div style={{ display: 'grid', gap: 14 }}>
            <FormSection title="Identité" icon="flag">
              <div style={fieldLabel(th)}>Nom</div>
              <input
                style={{ ...field, ...(fieldErrors.name ? { border: `1px solid ${th.danger}` } : {}) }}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Mêlée du vendredi"
                aria-invalid={fieldErrors.name ? true : undefined}
              />
              {fieldErrors.name && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.name}</div>}

              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Type</div>
              <PillTabs size="sm" value={form.kind}
                options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                onChange={(v) => setForm({ ...form, kind: v as ClubEventKind })} />

              <div style={{ display: 'flex', gap: 12, marginTop: 12, alignItems: 'flex-end' }}>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)}>Sport (optionnel)</div>
                  <select
                    style={field}
                    value={form.clubSportId ?? ''}
                    onChange={(e) => setForm({ ...form, clubSportId: e.target.value || null })}
                  >
                    <option value="">Tous sports</option>
                    {(club.clubSports ?? []).map((cs) => (
                      <option key={cs.id} value={cs.id}>{cs.sport.name}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)} id="organizer-label">Organisateur</div>
                  <select
                    aria-labelledby="organizer-label"
                    style={field}
                    value={form.organizerUserId ?? ''}
                    onChange={(e) => setForm({ ...form, organizerUserId: e.target.value || null })}
                  >
                    <option value="">Aucun</option>
                    {organizerOrphan && <option value={form.organizerUserId!}>Organisateur actuel (hors liste)</option>}
                    {organizers.map((o) => <option key={o.userId} value={o.userId}>{o.firstName} {o.lastName}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ ...hintStyle(th), marginTop: 6 }}>
                Cochez « Organisateur d&rsquo;events » sur la fiche d&rsquo;un membre pour l&rsquo;ajouter à cette liste.
              </div>
            </FormSection>

            <FormSection title="Inscriptions" icon="ticket">
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)}>Nb de places (vide = illimité)</div>
                  <input
                    type="number" min={1} aria-label="Nb de places"
                    style={{ ...field, ...(fieldErrors.capacity ? { border: `1px solid ${th.danger}` } : {}) }}
                    value={form.capacity ?? ''}
                    onChange={(e) => setForm({ ...form, capacity: e.target.value ? Number(e.target.value) : null })}
                  />
                  {fieldErrors.capacity && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.capacity}</div>}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)}>Prix (€, vide = gratuit)</div>
                  <input
                    type="number" min={0} step="0.01" aria-label="Prix"
                    style={{ ...field, ...(fieldErrors.price ? { border: `1px solid ${th.danger}` } : {}) }}
                    value={form.price ?? ''}
                    onChange={(e) => setForm({ ...form, price: e.target.value ? Number(e.target.value) : null })}
                  />
                  {fieldErrors.price && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.price}</div>}
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <SwitchRow
                  checked={form.memberOnly ?? true}
                  onChange={(v) => setForm({ ...form, memberOnly: v })}
                  title="Réservé aux membres"
                  description="Décochez pour l'ouvrir aussi à qui n'a pas encore rejoint le club."
                />
              </div>
              <div style={{ marginTop: 10 }}>
                <SwitchRow
                  checked={form.requirePrepayment ?? false}
                  disabled={!stripeActive}
                  onChange={(v) => setForm({ ...form, requirePrepayment: v })}
                  title="Inscription à régler en ligne (CB)"
                  description={stripeActive ? undefined : (
                    <>Activez d&apos;abord le paiement en ligne dans{' '}
                      <a href="/admin/payments" style={{ color: th.accentInk }}>Paiement en ligne →</a></>
                  )}
                />
              </div>
            </FormSection>

            <FormSection title="Quand" icon="calendar">
              <div style={fieldLabel(th)}>Début</div>
              <DateTimeField value={form.startTime} onChange={(v) => setForm({ ...form, startTime: v })} ariaLabel="début" />
              {fieldErrors.startTime && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.startTime}</div>}
              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Fin (optionnel)</div>
              <DateTimeField value={form.endTime ?? ''} onChange={(v) => setForm({ ...form, endTime: v || null })} ariaLabel="fin" clearable />
              {fieldErrors.endTime && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.endTime}</div>}
              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Limite d&apos;inscription</div>
              <DateTimeField value={form.registrationDeadline} onChange={(v) => setForm({ ...form, registrationDeadline: v })} ariaLabel="la limite d'inscription" />
              {fieldErrors.registrationDeadline && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.registrationDeadline}</div>}

              {!editingId && (
                <div style={{ marginTop: 12 }}>
                  <SwitchRow
                    checked={recurring}
                    onChange={(checked) => {
                      setRecurring(checked);
                      // Pré-coche le jour de la semaine du début déjà saisi (Luxon : 1=lundi … 7=dimanche).
                      if (checked && form.startTime) {
                        const jsDay = new Date(form.startTime).getDay(); // 0=dimanche … 6=samedi (natif)
                        setRecurrence((r) => ({ ...r, weekday: jsDay === 0 ? 7 : jsDay }));
                      }
                    }}
                    title="Se répète chaque semaine"
                    description="Crée une série d'occurrences au lieu d'une animation isolée."
                  />
                </div>
              )}
              {!editingId && recurring && (
                <RecurrenceFields state={recurrence} onChange={setRecurrence} />
              )}
            </FormSection>

            {/* ⚠️ `hideLabel` : la section porte déjà le titre « Terrains », et l'écrire deux fois
                à 20 px d'écart se lit comme un bloc qui a raté son rendu. */}
            <FormSection title={resourcesHeading(courtsForSport(form.clubSportId ?? null).map((r) => r.noun))} icon="grid">
              {recurring ? (
                <CourtBlocksField
                  hideLabel
                  resources={courtsForSport(form.clubSportId ?? null)}
                  days={[]}
                  forceOpen
                  summaryOverride={recurringBlocksSummary(recurrence.weekday, blocks.resourceIds.length, blocks.fromHm, blocks.toHm, recurrence.endDate)}
                  value={blocks}
                  onChange={setBlocks}
                />
              ) : (
                <>
                  <CourtBlocksField
                    hideLabel
                    resources={courtsForSport(form.clubSportId ?? null)}
                    days={localDays(form.startTime, form.endTime ?? null)}
                    value={blocks}
                    onChange={setBlocks}
                  />
                  {blocksStale && (
                    <div style={{ ...dangerBanner(th), marginTop: 10 }}>
                      Les ressources bloquées suivent l&apos;ancien horaire de l&apos;animation.
                      <button type="button" onClick={() => void applyBlocks(editingId!).then(() => reload())}
                        style={{ ...ghost, marginLeft: 10 }}>Redéplacer les blocages</button>
                    </div>
                  )}
                </>
              )}
            </FormSection>

            <FormSection title="Ce que le public voit" icon="info">
              <div style={fieldLabel(th)}>Description</div>
              <textarea style={{ ...field, minHeight: 70, resize: 'vertical' }} value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              {/* N'apparaît qu'en édition : avant création il n'y a pas encore d'id à cibler, et
                  le défaut serveur (true) suffit. Bascule immédiate, cf. toggleGroupChat. */}
              {editingId && (
                <div style={{ marginTop: 12 }}>
                  <SwitchRow
                    checked={form.groupChatEnabled ?? true}
                    onChange={(v) => void toggleGroupChat(v)}
                    title="Chat de groupe"
                    description="Se crée automatiquement à la clôture des inscriptions. Le désactiver ferme définitivement un chat déjà créé."
                  />
                </div>
              )}
            </FormSection>
          </div>
        </DialogShell>
      )}

      {/* Liste des events, groupée par statut */}
      <AgendaAdminList
        ready={now != null}
        groups={now ? groupAdminAgenda(list, now, { status: (e) => e.status, start: (e) => e.startTime, end: (e) => e.endTime }) : []}
        renderCard={renderCard}
        itemKey={(e) => e.id}
        emptyLabel="Aucun event."
        loadError={loadError}
        onRetry={reload}
        columns={2}
      />

      {/* Panneau inscrits */}
      {detail && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'flex-end', zIndex: 50 }} onClick={() => setDetail(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 460, maxWidth: '100%', height: '100%', overflowY: 'auto', background: th.bgElev, padding: 24, boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 19, color: th.text }}>{detail.event.name}</div>
              <button onClick={() => setDetail(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}><Icon name="x" size={20} color={th.textMute} /></button>
            </div>
            {detail.registrations.length === 0 && <div style={{ fontFamily: th.fontUI, color: th.textMute }}>Aucun inscrit.</div>}
            {detail.registrations.map((r) => {
              const confirmed = r.status === 'CONFIRMED';
              const pos = waitlistPosition(detail.registrations, r.id);
              return (
                <div key={r.id} style={{ background: th.surface, borderRadius: 13, padding: '12px 14px', marginBottom: 10, boxShadow: th.shadow }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999, padding: '3px 9px', fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.3, background: confirmed ? `${ACCENTS.emerald}22` : th.surface2, color: confirmed ? th.successInk : th.textMute }}>
                    {confirmed ? 'Confirmé' : pos ? `Liste d'attente · ${pos}` : "Liste d'attente"}
                  </span>
                  <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, marginTop: 6 }}>
                    {r.user.firstName} {r.user.lastName} <span style={{ color: th.textMute }}>· {r.user.email} · {r.user.phone ?? '—'}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    {r.status === 'WAITLISTED' && <button onClick={() => promoteReg(detail.event.id, r.id)} style={ghost}>Promouvoir</button>}
                    <button onClick={() => removeReg(detail.event.id, r.id)} style={ghost}>Retirer</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Supprimer cet event ?"
          detail={pendingDelete.name}
          message="Cette action est définitive."
          confirmLabel="Supprimer"
          onConfirm={() => { const ev = pendingDelete; setPendingDelete(null); removeEvent(ev.id); }}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {menuFor && (
        <ActionMenu
          label={`Actions — ${menuFor.name}`}
          items={[
            { label: resourcesHeading(courtsForSport(menuFor.clubSportId ?? null).map((r) => r.noun)), icon: 'grid' as const, onClick: () => startEdit(menuFor) },
            // Draft/cancelled : la carte ne porte plus l'action primaire « Inscrits » (rien à
            // afficher avant publication, mais un event annulé peut encore avoir des inscrits à
            // prévenir/rembourser) — l'accès reste nécessaire, en tête de menu.
            ...(menuGroup === 'draft' || menuGroup === 'cancelled'
              ? [{ label: 'Inscrits', icon: 'users' as const, onClick: () => openDetail(menuFor.id) }]
              : []),
            { label: 'Dupliquer', icon: 'copy', onClick: () => startDuplicate(menuFor) },
            ...(menuFor.seriesId ? [{ label: 'Série…', icon: 'calendar' as const, onClick: () => setManagingSeriesId(menuFor.seriesId!) }] : []),
            ...(menuGroup === 'upcoming' ? [{ label: 'Repasser en brouillon', icon: 'eyeOff' as const, onClick: () => setStatus(menuFor.id, 'DRAFT') }] : []),
            ...(menuGroup === 'cancelled' ? [{ label: 'Republier', icon: 'check' as const, onClick: () => setStatus(menuFor.id, 'PUBLISHED') }] : []),
            ...(menuGroup === 'upcoming' || menuCanDelete
              ? [{ separator: true as const }] : []),
            ...(menuGroup === 'upcoming' ? [{ label: 'Annuler', icon: 'x' as const, tone: 'danger' as const, onClick: () => setStatus(menuFor.id, 'CANCELLED') }] : []),
            ...(menuCanDelete ? [{ label: 'Supprimer', icon: 'trash' as const, tone: 'danger' as const, onClick: () => setPendingDelete(menuFor) }] : []),
          ]}
          onClose={() => setMenuFor(null)}
        />
      )}

      {managingSeriesId && (
        <SeriesManageDialog
          excludedDates={seriesDetail?.excludedDates ?? []}
          excludedDatesReady={seriesDetail !== null}
          excludedDatesError={seriesDetailFailed}
          onExtend={(endDate) => extendSeries(managingSeriesId, endDate)}
          onCancelSeries={() => cancelSeries(managingSeriesId)}
          onExcludePeriod={(period) => excludePeriod(managingSeriesId, period)}
          onClose={() => setManagingSeriesId(null)}
        />
      )}
    </div>
  );
}
