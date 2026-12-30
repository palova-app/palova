'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useClub } from '@/lib/club/ClubProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, Tournament, CreateTournamentBody, AdminClubSport, ClubReferee, AdminResource, CourtBlockResult } from '@/lib/api';
import { resourcesHeading } from '@/lib/booking/resourceNoun';
import { localInputToISO, isoToLocalInput } from '@/lib/datetimeLocal';
import { shiftDatesToNextFuture } from '@/lib/agenda/duplicateAgenda';
import { DateTimeField } from '@/components/ui/DateTimeField';
import { CourtBlocksField, CourtBlocksValue } from '@/components/admin/agenda/CourtBlocksField';
import { CourtBlocksConflicts } from '@/components/admin/agenda/CourtBlocksConflicts';
import { localDays } from '@/lib/booking/courtBlocks';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DialogShell } from '@/components/ui/DialogShell';
import { useDirtyForm } from '@/lib/hooks/useDirtyForm';
import { Icon } from '@/components/ui/Icon';
import { ActionMenu, kebabStyle } from '@/components/ui/ActionMenu';
import { tournamentTint, dangerBanner, moneyStyle } from '@/lib/theme/theme';
import { GENDER_LABEL } from '@/lib/events/events';
import { formatDateShortTimeRange, fillRatio } from '@/lib/tournament/tournament';
import { groupAdminAgenda, agendaItemGroup } from '@/lib/admin/adminAgenda';
import { AgendaAdminCard } from '@/components/admin/AgendaAdminCard';
import { AgendaAdminList } from '@/components/admin/AgendaAdminList';
import { DEFAULT_SCORE_FORMAT } from '@/lib/tournament/scoreFormat';
import { ScoreFormatPicker } from '@/components/tournament/ScoreFormatPicker';
import { FormSection } from '@/components/admin/FormSection';
import { FormHero } from '@/components/admin/FormHero';
import { TYPE_META } from '@/lib/booking/reservationType';
import { fieldStyle, fieldLabel, hintStyle } from '@/lib/theme/adminFormStyles';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { Btn, PillTabs } from '@/components/ui/atoms';
import { requiredText, requiredDateTime, optionalMinNumber } from '@/lib/formValidation';
import { categoryOptions } from '@/lib/tournament/tournamentCategory';

const GENDERS: { value: 'MEN' | 'WOMEN' | 'MIXED'; label: string }[] = [
  { value: 'MEN', label: 'Messieurs' }, { value: 'WOMEN', label: 'Dames' }, { value: 'MIXED', label: 'Mixte' },
];

// Codes serveur → français, même dispositif que /admin/events. La liste est tirée des codes
// que les routes appelées ICI peuvent réellement lever — tournament.service.ts
// (create/update/delete, J/A, chat de groupe). REFEREE_INVALID = la cible n'a pas (ou plus) la
// facette J/A : vivier périmé dans l'onglet, ou facette retirée entre-temps. Un code inconnu
// reste affiché tel quel : plus utile au support qu'un « une erreur est survenue ».
const ERROR_FR: Record<string, string> = {
  REFEREE_INVALID: 'Ce membre n’est pas juge-arbitre.',
  VALIDATION_ERROR: 'Formulaire invalide : vérifiez le nom, le genre et les dates.',
  SCORE_FORMAT_INVALID: 'Ce format de score n’existe pas — choisissez-en un dans la liste.',
  ONLINE_PAYMENT_NOT_ENABLED: 'Paiement en ligne indisponible : Stripe inactif, informations légales incomplètes ou montant inférieur à 0,50 €.',
  CLUB_SPORT_NOT_FOUND: 'Ce sport n’est plus proposé par le club.',
  TOURNAMENT_NOT_FOUND: 'Ce tournoi n’existe plus.',
  DRAW_RUNNING: 'Le tableau est lancé : la composition est figée.',
  HAS_REGISTRATIONS: 'Ce tournoi a des inscrits : annulez-le plutôt que de le supprimer.',
  END_TIME_REQUIRED: 'Indiquez une heure de fin au tournoi pour pouvoir bloquer des ressources.',
  RESOURCE_NOT_FOUND: 'Une des ressources choisies n’existe plus ou n’est plus active.',
  RESERVATION_NOT_FOUND: 'Une des réservations à libérer n’existe plus — rechargez la page.',
  RESERVATION_NOT_IN_WINDOW: 'Une des réservations à libérer ne concerne plus ce tournoi — rechargez la page.',
};
const messageFor = (e: unknown) => {
  const code = (e as Error)?.message ?? '';
  return ERROR_FR[code] ?? (code || 'Une erreur est survenue.');
};

const emptyForm = (clubSportId: string): CreateTournamentBody => ({
  clubSportId, name: '', category: 'P100', gender: 'MEN', scoreFormat: DEFAULT_SCORE_FORMAT, openToWomen: true,
  description: '', contactInfo: '', refereeUserId: null, startTime: '', endTime: null, registrationDeadline: '', maxTeams: null, entryFee: null,
  requirePrepayment: false,
});

/**
 * Vérifie côté client les mêmes champs que `validateTournamentInput` (backend) rend
 * obligatoires ou bornés — avant l'appel API, pour nommer le champ en cause au lieu du
 * bandeau générique « vérifiez le nom, le genre et les dates ».
 */
function validateTournamentForm(form: CreateTournamentBody): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = requiredText(form.name);
  if (name) errors.name = name;
  const startTime = requiredDateTime(form.startTime, 'Choisissez une date et une heure de début.');
  if (startTime) errors.startTime = startTime;
  const registrationDeadline = requiredDateTime(form.registrationDeadline, "Choisissez une date et une heure limite d'inscription.");
  if (registrationDeadline) errors.registrationDeadline = registrationDeadline;
  const maxTeams = optionalMinNumber(form.maxTeams ?? null, 1, 'Doit être ≥ 1, ou laissez vide.');
  if (maxTeams) errors.maxTeams = maxTeams;
  const entryFee = optionalMinNumber(form.entryFee ?? null, 0, 'Montant ≥ 0, ou laissez vide.');
  if (entryFee) errors.entryFee = entryFee;
  return errors;
}

export default function AdminTournamentsPage() {
  const router = useRouter();
  const { club } = useClub();
  const { token } = useAuth();
  const { th } = useTheme();
  const [list, setList] = useState<Tournament[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sports, setSports] = useState<AdminClubSport[]>([]);
  const [referees, setReferees] = useState<ClubReferee[]>([]);
  const [form, setForm] = useState<CreateTournamentBody | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingCancel, setPendingCancel] = useState<Tournament | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Tournament | null>(null);
  const [menuFor, setMenuFor] = useState<Tournament | null>(null);
  const [refereeFor, setRefereeFor] = useState<Tournament | null>(null);
  // pageError : gestes hors dialogue (J/A depuis la carte, publier/annuler) → bandeau de page.
  // formError : échec de save() → passé à DialogShell, rendu dans son pied (le bandeau de page
  // serait derrière le voile, invisible au moment où il compte).
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [stripeActive, setStripeActive] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [resources, setResources] = useState<AdminResource[]>([]);
  // Les blocages vivent HORS de `form` : ils ne partent pas dans le body du tournoi (deux
  // appels distincts), et `useDirtyForm` ne doit pas les voir passer par là.
  const [blocks, setBlocks] = useState<CourtBlocksValue>({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
  const [blocksLoaded, setBlocksLoaded] = useState<CourtBlocksValue | null>(null);
  const [blocksStale, setBlocksStale] = useState(false);
  const [blockResult, setBlockResult] = useState<CourtBlockResult | null>(null);
  const [blocksBusy, setBlocksBusy] = useState(false);
  const dirty = useDirtyForm(form, ['groupChatEnabled']);

  useEffect(() => { setNow(new Date()); }, []);

  // ⚠️ L'échec est PORTÉ, pas avalé : une liste vide se lirait « ce club n'a aucun tournoi »
  // alors qu'on n'a simplement rien reçu (cf. `AgendaAdminList.loadError`).
  const reload = useCallback(() => {
    if (!club || !token) return;
    setLoadError(null);
    api.adminGetTournaments(club.id, token)
      .then((l) => { setList(l); })
      .catch(() => setLoadError('Vos tournois n’ont pas pu être chargés.'));
  }, [club?.id, token]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetSports(club.id, token).then(setSports).catch(() => setSports([]));
  }, [club?.id, token]);
  // Vivier des J/A (membres portant la facette). Vivier indisponible → liste vide : le
  // formulaire reste utilisable, le tournoi se crée simplement sans J/A désigné.
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetReferees(club.id, token).then(setReferees).catch(() => setReferees([]));
  }, [club?.id, token]);
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetClub(club.id, token).then((c) => setStripeActive(c.stripeAccountStatus === 'ACTIVE')).catch(() => {});
  }, [club?.id, token]);
  // Terrains du club (tous sports) : la section « Terrains » filtre elle-même sur le sport de
  // l'épreuve. Échec → liste vide, le formulaire reste utilisable, le tournoi se crée sans blocage.
  useEffect(() => {
    if (!club || !token) return;
    api.adminGetResources(club.id, token).then(setResources).catch(() => setResources([]));
  }, [club?.id, token]);

  if (!club || !token) return null;

  const padelSportId = sports.find((s) => s.sport.key === 'padel')?.id ?? sports[0]?.id ?? '';

  /** Terrains offerts : les ACTIFS du sport de l'épreuve en cours d'édition. */
  const courtsForSport = (clubSportId: string) =>
    resources.filter((r) => r.isActive && r.clubSport.id === clubSportId)
      .map((r) => ({ id: r.id, name: r.name, noun: r.clubSport.sport?.resourceNoun }));

  const courtName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;

  const blocksDirty = blocksLoaded == null
    ? blocks.resourceIds.length > 0
    : JSON.stringify(blocks) !== JSON.stringify(blocksLoaded);

  /** Pose les blocages sur une épreuve qui existe. Garde le dialogue ouvert s'il y a des conflits. */
  const applyBlocks = async (id: string) => {
    const res = await api.adminSetCourtBlocks(club.id, 'tournaments', id, blocks, token);
    setBlocksStale(false);
    setBlocksLoaded(blocks);
    if (res.conflicts.length > 0) {
      // Le dialogue reste OUVERT, désormais en mode édition sur l'épreuve qui existe.
      setEditingId(id);
      setBlockResult(res);
      return false;
    }
    setBlockResult(null);
    return true;
  };

  const save = async () => {
    if (!form) return;
    const errors = validateTournamentForm(form);
    if (Object.keys(errors).length > 0) { setFieldErrors(errors); return; }
    setFieldErrors({});
    setFormError(null);
    try {
      const body = {
        ...form,
        startTime: localInputToISO(form.startTime),
        registrationDeadline: localInputToISO(form.registrationDeadline),
        endTime: form.endTime ? localInputToISO(form.endTime) : null,
        maxTeams: form.maxTeams ? Number(form.maxTeams) : null,
        entryFee: form.entryFee ? Number(form.entryFee) : null,
        refereeUserId: form.refereeUserId ?? null, // explicite : « Aucun » doit envoyer null, jamais undefined
      };
      const saved = editingId
        ? await api.adminUpdateTournament(club.id, editingId, body, token)
        : await api.adminCreateTournament(club.id, body, token);

      // ⚠️ DEUX appels : le tournoi, puis ses terrains. À la création, on ne pose que si un
      // terrain est coché ; en édition on pose toujours (décocher le dernier terrain doit
      // rendre les courts).
      const id = editingId ?? saved.id;
      const done = (editingId || blocks.resourceIds.length > 0) ? await applyBlocks(id) : true;
      reload();
      if (!done) return; // conflits : le dialogue reste ouvert
      setForm(null); setEditingId(null);
    } catch (e) {
      setFormError(messageFor(e));
      // ⚠️ Recharger MÊME EN ÉCHEC : si c'est le second appel qui a échoué, le tournoi a déjà
      // été écrit. Sans ça l'écran garde une liste périmée et les gestes suivants échouent de
      // plus en plus loin de la vraie cause (leçon de ReservationPlayersInline).
      reload();
    }
  };

  const closeForm = () => {
    setForm(null); setEditingId(null); setFormError(null); setFieldErrors({});
    setBlockResult(null); setBlocksStale(false);
    setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
    setBlocksLoaded(null);
  };

  const startEdit = (t: Tournament) => {
    setFormError(null);
    setFieldErrors({});
    setEditingId(t.id);
    setForm({
      clubSportId: t.clubSportId, name: t.name, category: t.category, gender: t.gender,
      scoreFormat: t.scoreFormat ?? DEFAULT_SCORE_FORMAT,
      openToWomen: t.openToWomen, description: t.description ?? '', contactInfo: t.contactInfo ?? '',
      refereeUserId: t.refereeUserId ?? null,
      startTime: isoToLocalInput(t.startTime), endTime: t.endTime ? isoToLocalInput(t.endTime) : null,
      registrationDeadline: isoToLocalInput(t.registrationDeadline),
      maxTeams: t.maxTeams, entryFee: t.entryFee != null ? Number(t.entryFee) : null,
      requirePrepayment: t.requirePrepayment ?? false,
      groupChatEnabled: t.groupChatEnabled ?? true,
    });
    // Blocages déjà posés : la section s'ouvre sur la réalité, et `stale` dit si les horaires
    // du tournoi ont bougé depuis la pose.
    setBlockResult(null);
    api.adminGetCourtBlocks(club.id, 'tournaments', t.id, token)
      .then((v) => {
        const value = { resourceIds: v.resourceIds, fromHm: v.fromHm, toHm: v.toHm };
        setBlocks(value); setBlocksLoaded(value); setBlocksStale(v.stale);
      })
      .catch(() => { setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' }); setBlocksLoaded(null); });
  };

  const startDuplicate = (t: Tournament) => {
    setFormError(null);
    setFieldErrors({});
    setEditingId(null); // mode création : la sauvegarde empruntera adminCreateTournament
    const dates = shiftDatesToNextFuture(
      {
        startTime: isoToLocalInput(t.startTime),
        endTime: t.endTime ? isoToLocalInput(t.endTime) : null,
        registrationDeadline: isoToLocalInput(t.registrationDeadline),
      },
      new Date(),
    );
    setForm({
      clubSportId: t.clubSportId, name: `${t.name} (copie)`, category: t.category,
      gender: t.gender, scoreFormat: t.scoreFormat ?? DEFAULT_SCORE_FORMAT, openToWomen: t.openToWomen,
      description: t.description ?? '', contactInfo: t.contactInfo ?? '',
      // J/A copié seulement s'il est encore dans le vivier (sinon REFEREE_INVALID à la création)
      refereeUserId: t.refereeUserId && referees.some((r) => r.userId === t.refereeUserId) ? t.refereeUserId : null,
      startTime: dates.startTime, endTime: dates.endTime, registrationDeadline: dates.registrationDeadline,
      maxTeams: t.maxTeams, entryFee: t.entryFee != null ? Number(t.entryFee) : null,
      // prépaiement copié seulement si Stripe est encore actif
      requirePrepayment: (t.requirePrepayment ?? false) && stripeActive,
    });
    // ⚠️ Dupliquer ne recopie PAS les terrains : la copie tombe sur d'autres dates, les
    // blocages de l'original n'y veulent rien dire.
    setBlocks({ resourceIds: [], fromHm: '09:00', toHm: '18:00' });
    setBlocksLoaded(null); setBlocksStale(false); setBlockResult(null);
  };

  const publish = async (t: Tournament, status: 'PUBLISHED' | 'CANCELLED' | 'DRAFT') => {
    await api.adminUpdateTournament(club.id, t.id, { status }, token); reload();
  };

  // Suppression définitive, réservée aux tournois que personne n'a rejoints — le serveur refuse
  // le reste (HAS_REGISTRATIONS) et c'est « Annuler » qu'il faut alors, pour notifier et
  // rembourser. Sans ce geste, un brouillon créé par erreur restait dans la liste à vie.
  const removeTournament = async (t: Tournament) => {
    setPageError(null);
    try {
      await api.adminDeleteTournament(club.id, t.id, token);
      reload();
    } catch (e) { setPageError(messageFor(e)); }
  };

  // Désignation/retrait du J/A sur un tournoi déjà créé : le formulaire ne sert qu'à la
  // création, or un J/A se remplace (indisponibilité) et les tournois existants n'en ont aucun.
  const setReferee = async (t: Tournament, refereeUserId: string | null) => {
    setPageError(null);
    try {
      await api.adminUpdateTournament(club.id, t.id, { refereeUserId }, token);
      reload();
    } catch (e) { setPageError(messageFor(e)); }
  };

  // Chat de groupe : bascule immédiate (jamais déférée à « Enregistrer »), même principe que
  // setReferee ci-dessus — fermer un chat déjà créé doit être effectif tout de suite, pas
  // après un save() qui pourrait ne jamais arriver. N'a de sens qu'en édition (id réel à
  // cibler) ; à la création le défaut serveur (true) suffit, la case ne s'affiche donc pas.
  // Erreur dans formError (pas pageError) : le geste part du dialogue ouvert, un bandeau de
  // page serait derrière le voile — même raison que save().
  const toggleGroupChat = async (enabled: boolean) => {
    if (!form || !editingId) return;
    setFormError(null);
    try {
      await api.adminToggleTournamentGroupChat(club.id, editingId, enabled, token);
      setForm({ ...form, groupChatEnabled: enabled });
      reload();
    } catch (e) { setFormError(messageFor(e)); }
  };

  // Le champ = le vocabulaire partagé + sa largeur. Les ex-constantes locales `label` et `input`
  // (deux dialectes de plus) ont disparu au profit de `fieldLabel`/`fieldStyle`.
  const field = { ...fieldStyle(th), width: '100%', boxSizing: 'border-box' as const };
  const edited = editingId ? list.find((t) => t.id === editingId) : undefined;
  // Mêmes conditions que l'envoi côté serveur (`updateTournament`).
  const movedWithPlayers = !!form?.startTime && edited?.status === 'PUBLISHED'
    && edited.confirmedCount + edited.waitlistCount > 0
    && form.startTime !== isoToLocalInput(edited.startTime)
    && new Date(localInputToISO(form.startTime)) > new Date();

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
   * part. On clique « Créer (brouillon) » et rien n'annonce que le tournoi restera invisible des
   * joueurs tant qu'on ne l'aura pas publié.
   * ⚠️ Surtout PAS le récap des terrains bloqués : la section « Terrains » le porte déjà, 200 px
   * plus bas, exactement là où l'on coche — et une notion mérite UN chiffre à l'écran, pas deux
   * (test de source `courtBlocksSingleImpl`, qui garde `blocksSummary` chez son seul appelant).
   */
  const heroState: { text: string; tone: 'ok' | 'warn' | 'neutral' } = (() => {
    const status = editingId ? list.find((t) => t.id === editingId)?.status : null;
    if (status === 'PUBLISHED') return { text: 'Publié · visible des joueurs ✓', tone: 'ok' };
    if (status === 'CANCELLED') return { text: '⚠ Annulé', tone: 'warn' };
    if (status === 'DRAFT') return { text: 'Brouillon · invisible des joueurs', tone: 'neutral' };
    return { text: 'Créé en brouillon · à publier ensuite', tone: 'neutral' };
  })();
  const btn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 10, padding: '10px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14 };
  const ghost = { border: `1px solid ${th.line}`, cursor: 'pointer', background: 'transparent', color: th.textMute, borderRadius: 9, padding: '7px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 };
  const primarySm = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 9, padding: '7px 13px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 };
  const cardPrimary = { border: 'none', cursor: 'pointer', background: th.surface2, color: th.text, borderRadius: 9, padding: '7px 13px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 };

  const genderTag = (t: Tournament) => {
    const g = GENDER_LABEL[t.gender];
    return t.gender === 'MEN' && t.openToWomen ? `${t.category} · ${g} · open` : `${t.category} · ${g}`;
  };

  const renderCard = (t: Tournament) => {
    const key = agendaItemGroup(t.status, t.startTime, t.endTime, now!);
    const current = t.refereeUserId ?? null;
    // Le J/A garde sa mission si on lui retire la facette (spec §4) : il peut donc être absent
    // du vivier. Libellé neutre à dessein : hors vivier chargé, on ne sait pas *pourquoi* il
    // n'y est pas (facette retirée, vivier encore en vol, ou fetch en échec) — on ne l'invente
    // pas, et surtout listForAdmin (lecture admin) ne porte jamais son nom dans ce cas.
    const currentReferee = current != null ? referees.find((r) => r.userId === current) : undefined;
    const orphan = current != null && !currentReferee;

    const actions = (
      <>
        {key === 'draft' && <button onClick={() => publish(t, 'PUBLISHED')} style={primarySm}>Publier</button>}
        {/* Plus de panneau « Inscrits » : il était un doublon appauvri de Gestion des binômes
            (même licence — ClubMembership.membershipNo —, téléphone dans le ⋮, promotion et
            désinscription dans la feuille du binôme). Retiré le 2026-08-02. */}
        {/* Action primaire seulement là où il y a des binômes à gérer. Sur un brouillon ou une
            carte annulée, l'accès reste offert en tête du menu ⋮ : ne JAMAIS le supprimer, c'est
            la seule surface pour voir et contacter les binômes d'un tournoi annulé. */}
        {key !== 'draft' && key !== 'cancelled' && (
          <button onClick={() => router.push(`/admin/tournaments/${t.id}/table`)} style={cardPrimary}>Gestion des binômes</button>
        )}
        <button onClick={() => startEdit(t)} style={ghost}>Modifier</button>
        <button onClick={() => setMenuFor(t)} aria-label={`Actions — ${t.name}`} style={kebabStyle(th.line, th.text)}>⋮</button>
      </>
    );

    // Pastille d'information (pas une action) : décrit le J/A du tournoi, ouvre le vivier au tap.
    // Absente sur une carte annulée — geste sans objet une fois le tournoi annulé.
    const info = key !== 'cancelled' && (
      <button
        onClick={() => setRefereeFor(t)}
        aria-label={`Juge-arbitre — ${t.name}`}
        style={{
          ...ghost, padding: '3px 9px', fontSize: 11.5, borderRadius: 999,
          ...(current == null ? { color: th.textFaint } : {}),
        }}
      >
        {current == null ? 'J/A : à désigner' : orphan ? 'J/A désigné' : `J/A : ${currentReferee!.firstName} ${currentReferee!.lastName}`}
      </button>
    );

    return (
      <AgendaAdminCard
        startTime={t.startTime} endTime={t.endTime} timezone={club.timezone}
        icon="trophy"
        accent={tournamentTint(th.mode)}
        stripe={key}
        faded={key === 'past' || key === 'cancelled'}
        tag={genderTag(t)}
        title={t.name}
        dateLabel={formatDateShortTimeRange(t.startTime, t.endTime, club.timezone)}
        deadline={t.registrationDeadline}
        now={now}
        ratio={fillRatio(t)}
        full={t.maxTeams != null && t.confirmedCount >= t.maxTeams}
        countLabel={`${t.confirmedCount}${t.maxTeams != null ? ` / ${t.maxTeams}` : ''} binômes`}
        waitlist={t.waitlistCount}
        chips={[t.entryFee ? `${Number(t.entryFee)} €` : null, t.requirePrepayment ? 'CB en ligne' : null]}
        info={info}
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
        <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, color: th.text, margin: 0 }}>Tournois</h1>
        <button onClick={() => { setFormError(null); setFieldErrors({}); setEditingId(null); setForm(emptyForm(padelSportId)); }} style={btn}><Icon name="plus" size={15} color={th.onAccent} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />Nouveau tournoi</button>
      </AdminPageHeader>

      {pageError && (
        <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{pageError}</div>
      )}

      {form && (
        <DialogShell
          title={editingId ? 'Modifier le tournoi' : 'Nouveau tournoi'}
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
                    const res = await api.adminFreeCourtConflicts(club.id, 'tournaments', editingId!, ids, blocks, token);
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
              formulaire — et surtout ce que les terrains cochés vont FAIRE, dit avant le clic.
              Jusqu'ici le club ne l'apprenait qu'après le PUT, dans la liste des conflits. */}
          <FormHero
            testId="tournament-hero"
            color={TYPE_META.TOURNAMENT.color}
            icon={TYPE_META.TOURNAMENT.icon}
            title={form.name.trim() || 'Nouveau tournoi'}
            /* ⚠️ UNE chaîne, pas deux spans côte à côte : séparés par une simple gouttière,
               « Messieurs » et « Dates à choisir » se lisaient comme une seule phrase. */
            facts={[
              form.category,
              GENDERS.find((g) => g.value === form.gender)?.label ?? form.gender,
              heroWhen,
            ].join(' · ')}
            aside={form.entryFee ? (
              <div style={{ ...moneyStyle(th, 'display'), lineHeight: 1 }}>{form.entryFee} €</div>
            ) : (
              <div style={{ fontFamily: th.fontDisplay, fontSize: 17, fontWeight: 700, color: th.textMute, lineHeight: 1.15 }}>
                gratuit
              </div>
            )}
            verdict={heroState.text}
            verdictTone={heroState.tone}
          />

          <div style={{ display: 'grid', gap: 14 }}>
            <FormSection title="Identité" icon="trophy">
              <div style={fieldLabel(th)}>Nom</div>
              <input
                style={{ ...field, ...(fieldErrors.name ? { border: `1px solid ${th.danger}` } : {}) }}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Open de printemps"
                aria-invalid={fieldErrors.name ? true : undefined}
              />
              {fieldErrors.name && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.name}</div>}

              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Catégorie</div>
              <PillTabs size="sm" value={form.category}
                options={categoryOptions(form.category).map((c) => ({ value: c, label: c }))}
                onChange={(v) => setForm({ ...form, category: v })} />

              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Genre</div>
              <PillTabs size="sm" value={form.gender}
                options={GENDERS.map((g) => ({ value: g.value, label: g.label }))}
                onChange={(v) => setForm({ ...form, gender: v })} />

              {form.gender === 'MEN' && (
                <div style={{ marginTop: 12 }}>
                  <SwitchRow
                    checked={form.openToWomen ?? true}
                    onChange={(v) => setForm({ ...form, openToWomen: v })}
                    title="Ouvert aux femmes"
                    description="Tableau « open » : une femme peut s'inscrire (composition libre). Décochez pour un tournoi 100 % masculin."
                  />
                </div>
              )}
            </FormSection>

            <FormSection title="Format & inscriptions" icon="ticket">
              <div style={fieldLabel(th)}>Format de score</div>
              <ScoreFormatPicker
                value={form.scoreFormat ?? DEFAULT_SCORE_FORMAT}
                onChange={(k) => setForm({ ...form, scoreFormat: k })}
              />
              <div style={{ ...hintStyle(th), marginTop: 6 }}>
                Modifiable par le juge-arbitre tant que le tableau n&apos;est pas lancé.
              </div>

              <div style={{ display: 'flex', gap: 12, marginTop: 12, alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)}>Nb max de binômes (vide = illimité)</div>
                  <input
                    type="number" min={1} aria-label="Nb max de binômes"
                    style={{ ...field, ...(fieldErrors.maxTeams ? { border: `1px solid ${th.danger}` } : {}) }}
                    value={form.maxTeams ?? ''}
                    onChange={(e) => setForm({ ...form, maxTeams: e.target.value ? Number(e.target.value) : null })}
                  />
                  {fieldErrors.maxTeams && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.maxTeams}</div>}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={fieldLabel(th)}>Frais d&apos;inscription (€)</div>
                  <input
                    type="number" min={0} step="0.01" aria-label="Frais d'inscription"
                    style={{ ...field, ...(fieldErrors.entryFee ? { border: `1px solid ${th.danger}` } : {}) }}
                    value={form.entryFee ?? ''}
                    onChange={(e) => setForm({ ...form, entryFee: e.target.value ? Number(e.target.value) : null })}
                  />
                  {fieldErrors.entryFee && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.entryFee}</div>}
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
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
              {movedWithPlayers && (
                <div role="status" style={{ ...hintStyle(th), marginTop: 4 }}>
                  Les inscrits recevront un mail avec le nouvel horaire. Les convocations déjà faites seront effacées : pensez à les refaire.
                </div>
              )}
              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Fin (optionnel)</div>
              <DateTimeField value={form.endTime ?? ''} onChange={(v) => setForm({ ...form, endTime: v || null })} ariaLabel="fin" clearable />
              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Limite d&apos;inscription</div>
              <DateTimeField value={form.registrationDeadline} onChange={(v) => setForm({ ...form, registrationDeadline: v })} ariaLabel="la limite d'inscription" />
              {fieldErrors.registrationDeadline && <div style={{ ...hintStyle(th), color: th.danger, marginTop: 4 }}>{fieldErrors.registrationDeadline}</div>}
            </FormSection>

            {/* ⚠️ `hideLabel` : la section porte déjà le titre « Terrains », l'écrire deux fois à
                20 px d'écart se lit comme un bloc qui a raté son rendu. */}
            <FormSection title={resourcesHeading(courtsForSport(form.clubSportId).map((r) => r.noun))} icon="grid">
              <CourtBlocksField
                hideLabel
                resources={courtsForSport(form.clubSportId)}
                days={localDays(form.startTime, form.endTime ?? null)}
                value={blocks}
                onChange={setBlocks}
              />
              {blocksStale && (
                <div style={{ ...dangerBanner(th), marginTop: 10 }}>
                  Les ressources bloquées suivent l&apos;ancien horaire du tournoi.
                  <button type="button" onClick={() => void applyBlocks(editingId!).then(() => reload())}
                    style={{ ...ghost, marginLeft: 10 }}>Redéplacer les blocages</button>
                </div>
              )}
            </FormSection>

            <FormSection title="Ce que le public voit" icon="info">
              <div style={fieldLabel(th)}>Description</div>
              <textarea style={{ ...field, minHeight: 70, resize: 'vertical' }} value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />

              {/* Contact DU CLUB : c'est le repli affiché quand le juge-arbitre n'a pas ouvert le
                  sien. L'ancien exemple invitait à recopier ici le numéro du J/A, ce qui affichait
                  deux fois le même contact sur la fiche (corrigé le 2026-08-03). */}
              <div style={{ ...fieldLabel(th), marginTop: 12 }}>Contact du club (affiché si le juge-arbitre n&apos;a pas ouvert le sien)</div>
              <textarea style={{ ...field, minHeight: 50, resize: 'vertical' }} value={form.contactInfo ?? ''} onChange={(e) => setForm({ ...form, contactInfo: e.target.value })} placeholder="Ex. Renseignements à l'accueil : 05 61 00 00 00" />

              <label style={{ ...fieldLabel(th), marginTop: 12 }} htmlFor="referee">Juge-arbitre</label>
              {/* À la création, choisir un J/A pré-remplit SON format de score (sous les yeux de
                  l'admin, qui peut le rechanger). En édition, rien ne bouge : le format est déjà
                  un choix du tournoi. Ses autres préférences sont posées par le serveur. */}
              <select id="referee" style={field} value={form.refereeUserId ?? ''} onChange={(e) => {
                const refereeUserId = e.target.value || null;
                const fmt = !editingId ? referees.find((r) => r.userId === refereeUserId)?.defaults?.scoreFormat : null;
                setForm({ ...form, refereeUserId, ...(fmt ? { scoreFormat: fmt } : {}) });
              }}>
                <option value="">Aucun</option>
                {referees.map((r) => <option key={r.userId} value={r.userId}>{r.firstName} {r.lastName}</option>)}
              </select>
              <div style={{ ...hintStyle(th), marginTop: 6 }}>
                Il pourra gérer les inscrits de ce tournoi depuis son espace Arbitrage, sans autre accès au club.
                Cochez « Juge-arbitre » sur la fiche d&rsquo;un membre pour l&rsquo;ajouter à cette liste.
              </div>

              {/* N'apparaît qu'en édition : avant création il n'y a pas encore d'id à cibler, et le
                  défaut serveur (true) suffit. Bascule immédiate, cf. toggleGroupChat. */}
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

      {/* Liste des tournois, groupée par statut */}
      <AgendaAdminList
        ready={now != null}
        groups={now ? groupAdminAgenda(list, now, { status: (t) => t.status, start: (t) => t.startTime, end: (t) => t.endTime }) : []}
        renderCard={renderCard}
        itemKey={(t) => t.id}
        emptyLabel="Aucun tournoi."
        loadError={loadError}
        onRetry={reload}
        columns={2}
      />

      {pendingCancel && (
        <ConfirmDialog
          title="Annuler ce tournoi ?"
          detail={pendingCancel.name}
          message="Les inscrits seront notifiés par email et remboursés si besoin. Cette action est irréversible."
          confirmLabel="Confirmer"
          onConfirm={() => { const t = pendingCancel; setPendingCancel(null); publish(t, 'CANCELLED'); }}
          onCancel={() => setPendingCancel(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Supprimer ce tournoi ?"
          detail={pendingDelete.name}
          message="Il disparaît définitivement de la liste. Cette action est irréversible."
          confirmLabel="Supprimer"
          onConfirm={() => { const t = pendingDelete; setPendingDelete(null); removeTournament(t); }}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {menuFor && (
        <ActionMenu
          label={`Actions — ${menuFor.name}`}
          items={[
            { label: resourcesHeading(courtsForSport(menuFor.clubSportId).map((r) => r.noun)), icon: 'grid' as const, onClick: () => startEdit(menuFor) },
            // Draft/cancelled : la carte ne porte plus l'action primaire « Gestion des binômes »
            // (rien à gérer avant publication, plus rien à composer une fois annulé) — mais
            // l'accès reste nécessaire pour voir/contacter les binômes déjà inscrits (ex. un
            // tournoi annulé qu'il faut rembourser). En tête de menu.
            ...(menuGroup === 'draft' || menuGroup === 'cancelled'
              ? [{ label: 'Gestion des binômes', icon: 'users' as const, onClick: () => router.push(`/admin/tournaments/${menuFor.id}/table`) }]
              : []),
            // Le cockpit de compétition — réglages, binômes, tirage, jour J, résultats. Offert
            // aussi sur un tournoi ANNULÉ : s'il avait été joué, son classement reste la seule
            // trace du résultat, et l'annulation ne doit pas l'emporter avec elle.
            ...(menuGroup !== 'draft'
              ? [{ label: 'Tableaux', icon: 'trophy' as const, onClick: () => router.push(`/admin/tournaments/${menuFor.id}/tableaux`) }]
              : []),
            { label: 'Dupliquer', icon: 'copy', onClick: () => startDuplicate(menuFor) },
            ...(menuGroup === 'upcoming'
              ? [{ separator: true as const }, { label: 'Annuler le tournoi', icon: 'x' as const, tone: 'danger' as const, onClick: () => setPendingCancel(menuFor) }]
              : []),
            ...(menuGroup === 'cancelled'
              ? [{ label: 'Republier', icon: 'check' as const, onClick: () => publish(menuFor, 'PUBLISHED') }]
              : []),
            // Personne d'inscrit : le tournoi n'a jamais existé pour un joueur, on peut l'effacer.
            // Dès le premier binôme (confirmé OU en attente), seule « Annuler » reste — elle
            // notifie et rembourse, ce qu'une suppression ne fait pas.
            ...(menuCanDelete
              ? [{ separator: true as const },
                 { label: 'Supprimer', icon: 'trash' as const, tone: 'danger' as const, onClick: () => setPendingDelete(menuFor) }]
              : []),
          ]}
          onClose={() => setMenuFor(null)}
        />
      )}

      {refereeFor && (
        <ActionMenu
          label={`Juge-arbitre — ${refereeFor.name}`}
          items={[
            { label: 'Aucun', onClick: () => setReferee(refereeFor, null) },
            ...referees.map((r) => ({ label: `${r.firstName} ${r.lastName}`, icon: 'whistle' as const, onClick: () => setReferee(refereeFor, r.userId) })),
          ]}
          onClose={() => setRefereeFor(null)}
        />
      )}
    </div>
  );
}
