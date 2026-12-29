'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useEffect, useState, useCallback, useRef, CSSProperties, ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  api, MemberHistory, MemberNote, AdminMemberLevel, UserLevel,
  UpdateMemberBody, SubscriptionPlan, SubscriptionPlanSummary,
} from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, dangerBanner, inkOn } from '@/lib/theme/theme';
import { BackButton, Btn } from '@/components/ui/atoms';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Avatar } from '@/components/ui/Avatar';
import { Icon, type IconName } from '@/components/ui/Icon';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { Kicker, MEMBER_CARD_TINTS, memberCardStyle } from '@/components/admin/members/memberCardUi';
import { colorForSeed } from '@/lib/theme/playerColors';
import { toCents } from '@/lib/caisse/caisse';
import { LevelCurve } from '@/components/player/LevelCurve';
import { PlayerStatsBilan } from '@/components/player/PlayerStatsBilan';
import { PlayerPeers } from '@/components/player/PlayerPeers';
import { ReliabilityMeter } from '@/components/player/ReliabilityMeter';
import { LevelOverrideForm } from '@/components/admin/LevelOverrideForm';
import { PackageBalanceDialog } from '@/components/admin/members/PackageBalanceDialog';
import { MemberProfileCard } from '@/components/admin/members/MemberProfileCard';
import { MemberFftRanking } from '@/components/fftRanking/MemberFftRanking';
import { MemberAccessCard } from '@/components/admin/members/MemberAccessCard';
import { MemberContactCard, type MemberBroadcastRow } from '@/components/admin/members/MemberContactCard';
import { MemberWalletCard } from '@/components/admin/members/MemberWalletCard';
import { MemberReservationsCard } from '@/components/admin/members/MemberReservationsCard';
import { MemberUpcomingCard, MemberPaymentsCard, MemberLoyaltyCard } from '@/components/admin/members/MemberOverviewCards';
import { SubscriptionActions } from '@/components/admin/subscriptions/SubscriptionActions';
import { StaffRole } from '@/lib/admin/members';
import { memberAlerts, emptyReservationFilter, type ReservationFilterState } from '@/lib/admin/memberStats';
// Les trois onglets de détail (2026-09-13) : chacun porte ses tuiles, ses graphes et ses
// lectures. La page ne fait plus que leur passer les données et l'horloge.
import { MemberActivityTab } from '@/components/admin/members/MemberActivityTab';
import { MemberFinanceTab } from '@/components/admin/members/MemberFinanceTab';
import { MemberLoyaltyTab } from '@/components/admin/members/MemberLoyaltyTab';

type DetailTab = 'activite' | 'finances' | 'niveau' | 'fidelite';

// Nombre de notes affichées quand le fil est replié (les plus récentes d'abord).
const NOTES_PREVIEW = 3;

// Les quatre « portes » du bloc détails complets (repliées par défaut — c'est ce bloc
// qui faisait les deux tiers de la hauteur de page ; on n'en paie le scroll que sur demande).
const DETAIL_DOORS: { key: DetailTab; label: string; icon: IconName; tint: string }[] = [
  { key: 'activite', label: 'Activité', icon: 'chart', tint: MEMBER_CARD_TINTS.blue },
  { key: 'finances', label: 'Finances', icon: 'euro', tint: MEMBER_CARD_TINTS.green },
  { key: 'niveau', label: 'Niveau', icon: 'ball', tint: MEMBER_CARD_TINTS.violet },
  { key: 'fidelite', label: 'Fidélité', icon: 'user', tint: MEMBER_CARD_TINTS.amber },
];

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
// Date d'une correction de niveau (jour + heure courts, locale FR) — robuste aux dates invalides.
const fmtAdjustDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// Messages mappés des gardes serveur sur les mutations de rôle/blocage/suppression (miroir de
// l'ex-page liste maître-détail, cf. git show c2a8174e~1:frontend/app/admin/members/page.tsx).
const STAFF_ERRORS: Record<string, string> = {
  CANNOT_CHANGE_OWNER: 'Le rôle du gérant ne peut pas être modifié.',
  CANNOT_CHANGE_SELF: 'Vous ne pouvez pas modifier votre propre rôle.',
  MEMBER_IS_STAFF: "Ce membre a un rôle staff : retirez d'abord son rôle (carte « Rôle & accès ») avant de le bloquer ou de le supprimer.",
};

/**
 * Titre de bloc du détail « Niveau » — le seul onglet qui garde ce chrome-là, parce qu'il
 * empile des blocs PARTAGÉS avec la fiche joueur (`PlayerStatsBilan`, `LevelCurve`).
 * ⚠️ Les trois autres onglets (Activité, Finances, Fidélité) passent par `DetailPanel`
 * (`memberCardUi`) : même carte, kicker teinté, le langage du cockpit du haut de page.
 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { th } = useTheme();
  return (
    <Panel>
      <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 17, margin: '0 0 14px', color: th.text }}>{title}</h2>
      {children}
    </Panel>
  );
}

/** Une carte sans titre — pour les blocs partagés avec le profil joueur (`LevelCurve`,
 *  `PlayerPeers`) qui portent DÉJÀ le leur : les coiffer d'un `Section` écrirait
 *  « Progression » deux fois, les laisser nus les posait à même le fond de page au milieu
 *  d'une colonne de cartes blanches. */
function Panel({ children }: { children: ReactNode }) {
  const { th } = useTheme();
  return (
    <div style={{ background: th.surface, borderRadius: 18, padding: 18, boxShadow: th.shadow, marginTop: 14 }}>
      {children}
    </div>
  );
}

export default function MemberHistoryPage() {
  const { th } = useTheme();
  const params = useParams();
  const router = useRouter();
  const userId = Array.isArray(params.userId) ? params.userId[0] : (params.userId as string);
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  // Le système de niveau peut être désactivé pour le club : on masque alors la partie
  // correction/fiabilité/historique de l'onglet Niveau (le reste de la fiche reste actif).
  const levelEnabled = useLevelSystemEnabled();
  // Les blocs override de niveau (formulaire + données /members/:userId/level) sont réservés
  // ADMIN côté serveur : un viewer STAFF ne doit ni les voir ni déclencher l'appel (403).
  // Réutilisé tel quel comme garde « gestion staff » de la carte Accès (même sémantique
  // OWNER/ADMIN que l'ancien viewer.role de la liste maître-détail) — évite un second aller-retour
  // réseau (getMyClubs) alors que le layout /admin a déjà posé ce rôle dans le contexte.
  const admin = isClubAdmin(useAdminRole());

  const [data, setData] = useState<MemberHistory | null>(null);
  const [notes, setNotes] = useState<MemberNote[]>([]);
  const [levelData, setLevelData] = useState<AdminMemberLevel | null>(null);
  // Diffusions déjà reçues par ce membre (carte « Messages ») — tolérant à l'échec, comme
  // le reste du Promise.all ci-dessous.
  const [received, setReceived] = useState<MemberBroadcastRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Erreur de chargement initial (page-level, voir ci-dessous) vs erreur d'une mutation
  // post-chargement (rôle, blocage, notes…) : un canal distinct pour ne pas faire disparaître
  // tout le cockpit derrière un bandeau plein écran quand une simple action échoue.
  const [actionError, setActionError] = useState<string | null>(null);
  // null = bloc détails replié (défaut) : on n'affiche les tableaux/graphes qu'à la demande.
  const [detail, setDetail] = useState<DetailTab | null>(null);
  // Le fil de notes ne montre que les dernières entrées par défaut (un membre suivi de près
  // accumule des dizaines de notes — la carte ne doit pas s'allonger avec lui).
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [watch, setWatch] = useState(false);
  // Filtre multi-facettes de l'historique des réservations (Type · Statut · Paiement) —
  // remplace l'ancienne case « Annulations tardives seulement » (absorbée par la chip « Tardive »).
  const [resvFilter, setResvFilter] = useState<ReservationFilterState>(emptyReservationFilter);
  const [noteBody, setNoteBody] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [subAction, setSubAction] = useState<'renew' | 'change' | 'cancel' | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  // Recharge/correction d'un solde prépayé : ouvertes à tout STAFF (la correction est journalisée).
  const [pkgAction, setPkgAction] = useState<{ mode: 'recharge' | 'adjust'; bal: MemberHistory['finance']['prepaid']['balances'][number] } | null>(null);
  // Garde anti-race : un reload (onSaved après correction de niveau) peut chevaucher
  // un chargement en cours ; on ignore le résultat d'une requête périmée.
  const reqIdRef = useRef(0);
  // userId pour lequel on a déjà des données affichées — sert à distinguer le chargement
  // initial (plein écran « Chargement… » légitime) d'un reload déclenché par une mutation
  // réussie (rôle, coach, blocage…) : ce dernier ne doit PAS faire disparaître tout le
  // cockpit derrière l'écran de chargement (juste rafraîchir les données une fois arrivées).
  // Un ref (pas un état) évite d'avoir à ajouter `data` aux deps de `load` — ce qui
  // recréerait son identité à chaque reload et bouclerait l'effet de montage ci-dessous.
  const loadedForRef = useRef<string | null>(null);
  // Ancre de scroll du bloc « Le plus — détails complets » (cible du lien « Tout l'historique → »).
  const detailRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!token || !clubId || !userId) return;
    const reqId = ++reqIdRef.current;
    // Plein écran « Chargement… » seulement pour le tout premier chargement de CE membre
    // (loadedForRef pas encore posé sur ce userId) — un reload déclenché par une mutation
    // réussie (rôle, coach, blocage…) sur un membre déjà affiché ne doit pas faire
    // disparaître le cockpit, juste rafraîchir les données une fois la réponse arrivée.
    if (loadedForRef.current !== userId) setLoading(true);
    try {
      setError(null);
      const [h, n, lvl, bc] = await Promise.all([
        api.adminGetMemberHistory(clubId, userId, token),
        api.adminGetMemberNotes(clubId, userId, token).catch(() => [] as MemberNote[]),
        // Niveau (override admin) — uniquement si le système de niveau est actif ET que le
        // viewer est admin (route requireClubMember('ADMIN')) ; tolérant à l'échec.
        levelEnabled && admin
          ? api.adminGetMemberLevel(clubId, userId, token).catch(() => null)
          : Promise.resolve(null),
        // Diffusions déjà reçues (carte « Messages ») — tolérant à l'échec.
        api.adminGetMemberBroadcasts(clubId, userId, token).catch(() => [] as MemberBroadcastRow[]),
      ]);
      if (reqId !== reqIdRef.current) return; // réponse périmée : un reload plus récent a pris la main
      setData(h); setNotes(n); setLevelData(lvl); setReceived(bc); setWatch(h.member.watch);
      loadedForRef.current = userId;
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      setError((e as Error).message === 'MEMBER_NOT_FOUND' ? 'Membre introuvable dans ce club.' : (e as Error).message);
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [token, clubId, userId, levelEnabled, admin]);

  useEffect(() => { if (ready && token && clubId && userId) load(); }, [ready, token, clubId, userId, load]);

  // Identité du viewer (pour interdire l'édition de son propre rôle staff dans la carte Accès).
  useEffect(() => {
    if (!ready || !token) return;
    api.getMyProfile(token).then((me) => setViewerUserId(me.id)).catch(() => setViewerUserId(null));
  }, [ready, token]);

  const toggleWatch = async () => {
    if (!token || !clubId) return;
    const next = !watch;
    setWatch(next); // optimiste
    try { await api.adminSetMemberWatch(clubId, userId, next, token); }
    catch (e) { setWatch(!next); setActionError((e as Error).message); }
  };

  const addNote = async () => {
    if (!token || !clubId || !noteBody.trim()) return;
    setAddingNote(true);
    try {
      const created = await api.adminAddMemberNote(clubId, userId, noteBody.trim(), token);
      setNotes((prev) => [created, ...prev]);
      setNoteBody('');
    } catch (e) { setActionError((e as Error).message); }
    finally { setAddingNote(false); }
  };

  const deleteNote = async (id: string) => {
    if (!token || !clubId) return;
    try {
      await api.adminDeleteMemberNote(clubId, userId, id, token);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setConfirmDelete(null);
    } catch (e) { setActionError((e as Error).message); }
  };

  const saveProfile = async (body: UpdateMemberBody) => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminUpdateMember(clubId, data.member.membershipId, body, token); await load(); }
    catch (e) {
      const msg = (e as Error).message;
      setActionError(STAFF_ERRORS[msg] ?? (msg === 'VALIDATION_ERROR' ? 'Vérifiez les champs saisis.' : msg));
    }
  };

  const setRole = async (role: StaffRole) => {
    if (!token || !clubId || !data) return;
    if ((data.member.staffRole ?? null) === role) return;
    try { setActionError(null); await api.adminSetMemberStaffRole(clubId, data.member.userId, role, token); await load(); }
    catch (e) { const msg = (e as Error).message; setActionError(STAFF_ERRORS[msg] ?? msg); }
  };

  const setCoach = async (v: boolean) => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminSetMemberCoach(clubId, data.member.userId, v, token); await load(); }
    catch (e) { setActionError((e as Error).message); }
  };

  const setReferee = async (v: boolean) => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminSetMemberReferee(clubId, data.member.userId, v, token); await load(); }
    catch (e) { setActionError((e as Error).message); }
  };

  const setOrganizer = async (v: boolean) => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminSetMemberOrganizer(clubId, data.member.userId, v, token); await load(); }
    catch (e) { setActionError((e as Error).message); }
  };

  const setSubscriber = async (v: boolean) => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminUpdateMember(clubId, data.member.membershipId, { isSubscriber: v }, token); await load(); }
    catch (e) { setActionError((e as Error).message); }
  };

  const toggleBlocked = async () => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminSetMemberBlocked(clubId, data.member.membershipId, data.member.status !== 'BLOCKED', token); await load(); }
    catch (e) { const msg = (e as Error).message; setActionError(STAFF_ERRORS[msg] ?? msg); }
  };

  const remove = async () => {
    if (!token || !clubId || !data) return;
    try { setActionError(null); await api.adminRemoveMember(clubId, data.member.membershipId, token); router.push('/admin/members'); }
    catch (e) { const msg = (e as Error).message; setActionError(STAFF_ERRORS[msg] ?? msg); setConfirmRemove(false); }
  };

  // Chargement paresseux des forfaits (une seule fois) au premier clic Renouveler/Changer/Résilier.
  const openSubAction = (kind: 'renew' | 'change' | 'cancel') => {
    setSubAction(kind);
    if (token && clubId && plans.length === 0) {
      api.adminGetSubscriptionPlans(clubId, token).then(setPlans).catch(() => {});
    }
  };

  // « Tout l'historique → » : bascule sur l'onglet Activité du bloc « Le plus » et y défile.
  const openDetail = (t: DetailTab) => {
    setDetail(t);
    // `?.()` sur l'appel : jsdom n'implémente pas scrollIntoView (les tests passent par ici).
    requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  };

  // Chips du hero brume bleue : encre fixe sur pastille translucide (statuts) ou corail (alertes).
  const heroChip: CSSProperties = { background: 'rgba(255,255,255,.72)', color: HERO_INK, borderRadius: 999, padding: '3px 10px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700 };
  const heroAlertChip: CSSProperties = { background: ACCENTS.coral, color: inkOn(ACCENTS.coral), borderRadius: 999, padding: '3px 10px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700 };

  if (loading) return <div style={{ padding: '32px 0', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>;
  if (error) return (
    <div>
      <BackButton href="/admin/members" label="Membres" />
      <div style={{ ...dangerBanner(th), marginTop: 16 }}>{error}</div>
    </div>
  );
  if (!data) return null;

  const m = data.member;
  const { finance, game, loyalty } = data;
  // UNE horloge pour toute la page — les alertes du hero et les trois onglets de détail
  // doivent dater du même instant, sinon « vu il y a 45 j » et « à risque » peuvent se
  // contredire à la seconde près. Les modules de calcul la reçoivent toujours en argument
  // (ils restent purs, donc testables sans geler le temps).
  const now = new Date();

  const alerts = memberAlerts({
    outstandingCents: toCents(finance.outstanding),
    balances: finance.prepaid.balances,
    subscriptionExpiresAt: data.subscription?.expiresAt ?? null,
  }, now);

  // --- Données pour la partie « correction de niveau » (C2), à l'intérieur du bloc Niveau ---
  // Sports proposés par le club (pour le sélecteur du formulaire de correction).
  const clubSports = (club?.clubSports ?? []).map((cs) => ({ key: cs.sport.key, name: cs.sport.name }));
  // Carte clé→nom unique, alimentée par les sports du club ET les noms portés par l'historique.
  const nameByKey = new Map<string, string>();
  for (const s of clubSports) nameByKey.set(s.key, s.name);
  for (const h of levelData?.history ?? []) if (!nameByKey.has(h.sportKey)) nameByKey.set(h.sportKey, h.sportName);
  const sportName = (key: string) => nameByKey.get(key) ?? key;
  // Si le club n'a pas de sports configurés, on retombe sur les sports présents dans les niveaux.
  const formSports = clubSports.length > 0
    ? clubSports
    : Object.keys(levelData?.levels ?? {}).map((key) => ({ key, name: sportName(key) }));
  const levelEntries: [string, UserLevel][] = Object.entries(levelData?.levels ?? {});
  const adjustments = levelData?.history ?? [];

  return (
    <div>
      <BackButton href="/admin/members" label="Membres" />

      {/* Hero « carte de joueur » — brume bleue à encres fixes (lisible clair + sombre),
          alertes fondues en chips corail (plus de bandeau séparé). */}
      <div style={{ background: HERO_GRADIENT, borderRadius: 20, padding: '18px 22px', margin: '14px 0 14px', position: 'relative', overflow: 'hidden' }}>
        <div aria-hidden style={{ position: 'absolute', right: -34, top: -52, width: 180, height: 180, border: '16px solid rgba(255,255,255,.3)', borderRadius: '50%' }} />
        <AdminPageHeader style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16, minWidth: 0 }}><div style={{ position: 'relative', flexShrink: 0 }}>
            <Avatar firstName={m.firstName} lastName={m.lastName} avatarUrl={m.avatarUrl} size={64} color={colorForSeed(m.userId)} />
            {levelEnabled && game.level != null && (
              <span style={{
                position: 'absolute', bottom: -5, right: -10, background: HERO_INK, color: '#fff',
                borderRadius: 8, padding: '2px 8px', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800,
                border: '2px solid #dde9f7', whiteSpace: 'nowrap',
              }}>Niv. {game.level.toFixed(1)}</span>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 27, letterSpacing: -0.5, margin: 0, color: HERO_INK }}>{m.firstName} {m.lastName}</h1>
            <div style={{ fontFamily: th.fontUI, fontSize: 13, color: HERO_INK_MUTED, marginTop: 3 }}>
              <a href={`mailto:${m.email}`} style={{ color: 'inherit' }}>{m.email}</a>
              {m.phone && <> · <a href={`tel:${m.phone}`} style={{ color: 'inherit' }}>{m.phone}</a></>}
              {m.city && <> · {m.city}</>}
              {' '}· membre depuis {fmtDate(m.since)}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 9 }}>
              <span style={heroChip}>{m.status === 'BLOCKED' ? 'Bloqué' : 'Actif'}</span>
              {m.isSubscriber && <span style={heroChip}>Abonné</span>}
              {m.hasActivePackage && <span style={heroChip}>Carnet actif</span>}
              {alerts.map((a) => <span key={a.key} style={heroAlertChip}>⚠ {a.label}</span>)}
              {loyalty.atRisk && <span style={heroAlertChip}>⚠ À risque</span>}
            </div>
          </div></div>
          <button
            onClick={toggleWatch}
            aria-pressed={watch}
            style={{
              cursor: 'pointer', borderRadius: 999, padding: '6px 13px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
              border: watch ? 'none' : `1px solid rgba(24,21,14,0.3)`,
              background: watch ? ACCENTS.coral : 'rgba(255,255,255,.55)',
              color: watch ? inkOn(ACCENTS.coral) : HERO_INK,
              alignSelf: 'flex-start', flexShrink: 0,
            }}
          >👁 {watch ? 'À surveiller' : 'Marquer à surveiller'}</button>
        </AdminPageHeader>
      </div>

      {actionError && <div style={{ ...dangerBanner(th), marginBottom: 12 }}>{actionError}</div>}

      <div className="mb-grid">
        {/* ───────── Colonne 1 : profil éditable ───────── */}
        <MemberProfileCard member={m} onSave={saveProfile} error={null} />

        {/* ───────── Colonne 2 : accès + notes ───────── */}
        <div className="mb-col">
          <MemberAccessCard
            member={m}
            viewer={viewerUserId ? { userId: viewerUserId } : null}
            canManageStaff={admin}
            onSetRole={setRole}
            onSetCoach={setCoach}
            onSetReferee={setReferee}
            onSetOrganizer={setOrganizer}
            onSetSubscriber={setSubscriber}
            onToggleBlocked={toggleBlocked}
            onDelete={() => setConfirmRemove(true)}
          />

          {/* Messages — dépose ce seul membre comme destinataire ciblé du composer de
              diffusion (« Messages » /admin/broadcast) + historique des diffusions déjà
              reçues. Le contact (email/tel) vit dans le hero, pas ici. */}
          <MemberContactCard userId={m.userId} firstName={m.firstName} lastName={m.lastName} received={received} />

          {/* Notes (commentaires staff) — reprend le contenu de l'ex-onglet Notes. */}
          <section aria-label="Notes du staff" style={memberCardStyle(th)}>
            <Kicker color={MEMBER_CARD_TINTS.teal}>Notes{notes.length ? ` · ${notes.length}` : ''}</Kicker>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
              <textarea
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Ajouter un commentaire sur ce membre…"
                rows={3}
                style={{ border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 12, padding: '10px 12px', fontFamily: th.fontUI, fontSize: 13.5, resize: 'vertical' }}
              />
              <div>
                <Btn onClick={addNote} icon="plus" disabled={addingNote || !noteBody.trim()}>{addingNote ? '…' : 'Ajouter'}</Btn>
              </div>
            </div>

            {notes.length === 0 ? (
              <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>Aucun commentaire pour l&apos;instant.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {(notesExpanded ? notes : notes.slice(0, NOTES_PREVIEW)).map((n) => (
                  <div key={n.id} style={{ borderLeft: `3px solid ${th.line}`, paddingLeft: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text }}>
                        {n.author ? `${n.author.firstName} ${n.author.lastName}` : 'Staff'}
                      </span>
                      <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>{fmtDateTime(n.createdAt)}</span>
                      {confirmDelete === n.id ? (
                        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                          <button onClick={() => deleteNote(n.id)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: ACCENTS.coral, fontFamily: th.fontUI, fontSize: 12, fontWeight: 700 }}>Confirmer</button>
                          <button onClick={() => setConfirmDelete(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontFamily: th.fontUI, fontSize: 12 }}>Annuler</button>
                        </span>
                      ) : (
                        <button onClick={() => setConfirmDelete(n.id)} aria-label="Supprimer le commentaire" style={{ marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint, fontFamily: th.fontUI, fontSize: 12 }}>Supprimer</button>
                      )}
                    </div>
                    <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, marginTop: 3, whiteSpace: 'pre-wrap' }}>{n.body}</div>
                  </div>
                ))}
                {notes.length > NOTES_PREVIEW && (
                  <button
                    onClick={() => setNotesExpanded((v) => !v)}
                    style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.accentInk }}
                  >
                    {notesExpanded ? 'Réduire' : `Voir les ${notes.length - NOTES_PREVIEW} précédente${notes.length - NOTES_PREVIEW > 1 ? 's' : ''} →`}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        {/* ───────── Colonne 3 : à venir + portefeuille ───────── */}
        <div className="mb-col">
          <MemberUpcomingCard data={data} />
          <MemberWalletCard
            data={data}
            onSubAction={openSubAction}
            onPkgAction={(mode, bal) => setPkgAction({ mode, bal })}
            onSeeAllBalances={() => openDetail('finances')}
          />
        </div>

        {/* ───────── Rangée 2 : réservations (large) + argent/fidélité ───────── */}
        <div className="mb-wide">
          <MemberReservationsCard data={data} onSeeAll={() => openDetail('activite')} />
        </div>
        <div className="mb-col">
          <MemberPaymentsCard data={data} onCollect={() => router.push('/admin/encaissement')} />
          <MemberLoyaltyCard data={data} />
        </div>
      </div>

      {/* ───────── Les portes du détail (repliées par défaut) — cliquer ouvre le bloc
          correspondant sous la rangée, re-cliquer referme. ───────── */}
      <div ref={detailRef}>
        <div className="mb-doors">
          {DETAIL_DOORS.map((d) => {
            const open = detail === d.key;
            return (
              <button
                key={d.key}
                onClick={() => setDetail(open ? null : d.key)}
                aria-expanded={open}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer',
                  background: th.surface, border: 'none', borderRadius: 14, padding: '12px 14px',
                  boxShadow: open ? `inset 0 0 0 2px ${d.tint}, ${th.shadow}` : th.shadow,
                  fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text,
                }}
              >
                <span aria-hidden style={{
                  width: 30, height: 30, borderRadius: 9, flexShrink: 0, background: `${d.tint}26`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name={d.icon} size={16} color={d.tint} />
                </span>
                {/* Sans classement, cette porte ne contient plus de niveau — seulement des
                    comptages de matchs. Elle reste ouverte (les données ont du sens), sous un
                    nom qui ne ment pas. */}
                {d.key === 'niveau' && !levelEnabled ? 'Matchs' : d.label}
                <span aria-hidden style={{ marginLeft: 'auto', color: th.textFaint, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>
              </button>
            );
          })}
        </div>

        {detail != null && (
            <div style={{ marginTop: 16 }}>
              {/* ───────── Activité : comment il joue ─────────
                  Tuiles, rythme mois par mois, habitudes, partenaires, puis l'historique
                  complet et ses facettes. Aucun montant ici : l'argent a son onglet. */}
              {detail === 'activite' && (
                <MemberActivityTab data={data} now={now} filter={resvFilter} onFilter={setResvFilter} />
              )}

              {/* ───────── Finances : ce qu'il vaut ───────── */}
              {detail === 'finances' && (
                <MemberFinanceTab
                  data={data}
                  now={now}
                  onCollect={() => router.push('/admin/encaissement')}
                  onPkgAction={(mode, bal) => setPkgAction({ mode, bal })}
                />
              )}

              {/* ───────── Niveau & jeu ───────── */}
              {detail === 'niveau' && (
                <>
                  {/* Classement FFT : pas gaté par `levelEnabled`, ce n'est pas le niveau Palova. */}
                  {clubId && <MemberFftRanking clubId={clubId} userId={userId} />}
                  {/* ⚠️ Le niveau reste lisible par un STAFF. « Niveau par sport » juste en
                      dessous en dit plus (fiabilité, multi-sport, correction) mais vit sur la
                      route ADMIN, qui répond 403 au staff : sans ce repli, la porte « Niveau »
                      d'un staff n'affichait plus aucun niveau. Les deux ne coexistent jamais. */}
                  {levelEnabled && !admin && (
                    <Section title="Niveau">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 700, color: th.text }}>
                          {game.level != null ? game.level.toFixed(1) : '—'}
                        </span>
                        <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
                          {game.tier || 'à calibrer'}
                        </span>
                        {game.isProvisional && (
                          <span style={{ borderRadius: 999, padding: '2px 8px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', background: '#ffb020', color: '#1a1a1a' }}>en calibrage</span>
                        )}
                      </div>
                    </Section>
                  )}

                  {/* (C2) Niveau courant par sport + fiabilité — données de la route ADMIN /level. */}
                  {levelEnabled && admin && (
                    <Section title="Niveau par sport">
                      {levelEntries.length === 0 ? (
                        <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textFaint, margin: 0 }}>Aucun niveau enregistré pour ce membre.</p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {levelEntries.map(([key, lvl]) => (
                            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                              <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.textMute, minWidth: 90 }}>{sportName(key)}</span>
                              <span style={{ fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 700, color: th.text }}>{lvl.level.toFixed(1)}</span>
                              <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>{lvl.tier}</span>
                              {lvl.isProvisional && (
                                <span style={{ borderRadius: 999, padding: '2px 8px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', background: '#ffb020', color: '#1a1a1a' }}>en calibrage</span>
                              )}
                              <ReliabilityMeter pct={lvl.reliability} />
                            </div>
                          ))}
                        </div>
                      )}
                    </Section>
                  )}

                  {/* (C2) Correction manuelle du niveau (override ADMIN 0–8) → recharge la fiche après succès. */}
                  {levelEnabled && admin && clubId && token && (
                    <div style={{ marginTop: 14 }}>
                      <LevelOverrideForm
                        clubId={clubId}
                        userId={userId}
                        token={token}
                        sports={formSports}
                        onSaved={load}
                      />
                    </div>
                  )}

                  {/* (C2) Historique des corrections (récent d'abord) — données de la route ADMIN /level. */}
                  {levelEnabled && admin && (
                    <Section title="Historique des corrections">
                      {adjustments.length === 0 ? (
                        <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textFaint, margin: 0 }}>Aucune correction manuelle pour l&apos;instant.</p>
                      ) : (
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {adjustments.map((h) => (
                            <li key={h.id} style={{ borderBottom: `1px solid ${th.line}`, paddingBottom: 10 }}>
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', fontFamily: th.fontUI, fontSize: 13.5, color: th.text }}>
                                <span style={{ fontWeight: 700 }}>{h.previousLevel != null ? h.previousLevel.toFixed(1) : '—'} → {h.newLevel.toFixed(1)}</span>
                                {formSports.length > 1 && <span style={{ color: th.textMute }}>· {h.sportName}</span>}
                                <span style={{ color: th.textMute }}>· par {h.staffFirstName} {h.staffLastName}</span>
                                <span style={{ color: th.textFaint, fontSize: 12.5 }}>· {fmtAdjustDate(h.createdAt)}</span>
                              </div>
                              {h.reason && <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, marginTop: 3 }}>{h.reason}</div>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Section>
                  )}

                  {/* Bilan, courbe et pairs : **exactement les composants du profil joueur**
                      (2026-09-12). Le club lisait jusque-là son propre dessin et ses propres
                      comptages — quatre tuiles maison dont « Matchs » venait du compteur global
                      de `PlayerRating` pendant que « Victoires » comptait au SEUL club courant,
                      un troisième dessin de courbe (`LevelHistoryChart`, supprimé) et une liste
                      de partenaires sans les adversaires. Le membre et le club voyaient deux
                      bilans différents du même joueur.
                      ⚠️ **Ne pas refabriquer de variante ici** : toute évolution des chiffres
                      se fait dans les composants partagés, pour les trois écrans (même règle
                      que `ProfileLevel`). `self` reste faux — le club parle DU membre.
                      ⚠️ Seules la note Glicko et sa courbe suivent `levelEnabled` : matchs,
                      victoires, sets et jeux sont des comptages de RÉSULTATS, ils gardent leur
                      sens sans classement (d'où la porte conservée, cf. son libellé). */}
                  <Section title="Bilan">
                    <PlayerStatsBilan stats={game.stats} />
                  </Section>

                  {/* Ni titre de Section ici : `LevelCurve` et `PlayerPeers` portent déjà le
                      leur (comme sur la fiche joueur), en ajouter un écrirait « Progression »
                      deux fois de suite. */}
                  {levelEnabled && game.levelPoints.length >= 2 && (
                    <Panel><LevelCurve points={game.levelPoints} /></Panel>
                  )}

                  {(game.stats.partners.length > 0 || game.stats.opponents.length > 0) && (
                    <Panel>
                      <PlayerPeers
                        partners={game.stats.partners}
                        opponents={game.stats.opponents}
                        nemesis={game.stats.nemesis}
                        favouriteOpponent={game.stats.favouriteOpponent}
                      />
                    </Panel>
                  )}
                </>
              )}

              {/* ───────── Fidélité : va-t-il rester ───────── */}
              {detail === 'fidelite' && <MemberLoyaltyTab data={data} now={now} />}
            </div>
        )}
      </div>

      {pkgAction && token && clubId && (
        <PackageBalanceDialog
          clubId={clubId} userId={userId} token={token}
          mode={pkgAction.mode} bal={pkgAction.bal}
          onClose={() => setPkgAction(null)} onDone={load}
        />
      )}

      {subAction && data.subscription && token && clubId && (
        <SubscriptionActions
          action={subAction}
          clubId={clubId}
          token={token}
          plans={plans.map((p): SubscriptionPlanSummary => ({
            id: p.id, name: p.name, periodPrice: p.periodPrice, benefit: p.benefit,
            discountPercent: p.discountPercent, sportKeys: p.sportKeys, isActive: p.isActive, activeCount: 0,
          }))}
          sub={{
            id: data.subscription.id, planId: data.subscription.planId, planName: data.subscription.planName,
            expiresAt: data.subscription.expiresAt, periodPriceSnapshot: data.subscription.periodPriceSnapshot,
            commitmentEndsAt: data.subscription.commitmentEndsAt, cancelAt: data.subscription.cancelAt,
            freeExitSince: data.subscription.freeExitSince, cancelFloor: data.subscription.cancelFloor,
          }}
          onClose={() => setSubAction(null)}
          onDone={() => { setSubAction(null); void load(); }}
        />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title="Supprimer ce membre ?"
          detail={<>{m.firstName} {m.lastName} · {m.email}</>}
          message="Le membre est retiré du fichier (ses réservations existantes sont conservées). Il pourra re-rejoindre automatiquement en réservant. Pour couper l'accès durablement, utilisez plutôt « Bloquer »."
          confirmLabel="Supprimer"
          cancelLabel="Retour"
          onConfirm={remove}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}
