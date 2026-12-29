'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { api, MarkTableView, MarkTableSide, MarkTableRegistration, MarkTablePresence, ConversationSummary } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import {
  nextPresence, markTableErrorLabel, presenceCounts, registrationMatches,
  buildSubstitutes, buildOpenSlots, contactDraft, SubstituteCandidate,
} from '@/lib/tournament/markTable';
import { MarkTableTile } from './MarkTableTile';
import { BenchBar } from './BenchBar';
import { MemberPicker } from './MemberPicker';
import { PairComposer, PairSlotKey, PairSlotValue } from './PairComposer';
import { MarkTableJournal } from './MarkTableJournal';
import { SubstitutePicker } from './SubstitutePicker';
import { PlacePicker } from './PlacePicker';
import { ContactSheet } from './ContactSheet';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { tournoiPaper } from '@/lib/tournament/tournamentTheme';
import { CONTROLS_GUTTER } from './ChromelessControls';

type Mode = 'referee' | 'staff';

/** Largeur maxi du contenu : la grille doit profiter d'un écran de bureau (le staff pointe
 *  souvent depuis le poste d'accueil) sans s'étirer en bandeau illisible sur un 27 pouces. */
const MAX_W = 1180;

/** Au-delà, une cellule par joueur devient un trait de 2 px : on repasse en jauge proportionnelle. */
const SEGMENTED_GAUGE_MAX_SLOTS = 40;

/** En dessous, la grille se balaie d'un coup d'œil — un champ de recherche serait du bruit. */
const SEARCH_FROM_TEAMS = 5;

/** Sélectionne le bon jeu de méthodes api.* selon le mode (deux portes, un seul composant). */
function bindApi(mode: Mode, idOrSlug: string, token: string) {
  return mode === 'referee' ? {
    get: (tid: string) => api.getRefereeMarkTable(idOrSlug, tid, token),
    setPresence: (tid: string, r: string, s: MarkTableSide, p: 'UNSEEN' | 'PRESENT' | 'ABSENT') => api.refereeSetPresence(idOrSlug, tid, r, s, p, token),
    forfeit: (tid: string, r: string, s: MarkTableSide) => api.refereeForfeit(idOrSlug, tid, r, s, token),
    replace: (tid: string, r: string, s: MarkTableSide, u: string, release: string | null) => api.refereeReplacePlayer(idOrSlug, tid, r, s, u, token, release),
    addWalkIn: (tid: string, u: string) => api.refereeAddToBench(idOrSlug, tid, u, token),
    removeBench: (tid: string, u: string) => api.refereeRemoveFromBench(idOrSlug, tid, u, token),
    pair: (tid: string, a: string, b: string) => api.refereePairFromBench(idOrSlug, tid, a, b, token),
    addLate: (tid: string, a: string, b: string) => api.refereeAddLateRegistration(idOrSlug, tid, a, b, token),
    promote: (tid: string, r: string) => api.refereeMarkTablePromote(idOrSlug, tid, r, token),
    remove: (tid: string, r: string) => api.refereeMarkTableRemove(idOrSlug, tid, r, token),
  } : {
    get: (tid: string) => api.adminGetMarkTable(idOrSlug, tid, token),
    setPresence: (tid: string, r: string, s: MarkTableSide, p: 'UNSEEN' | 'PRESENT' | 'ABSENT') => api.adminSetPresence(idOrSlug, tid, r, s, p, token),
    forfeit: (tid: string, r: string, s: MarkTableSide) => api.adminForfeit(idOrSlug, tid, r, s, token),
    replace: (tid: string, r: string, s: MarkTableSide, u: string, release: string | null) => api.adminReplacePlayer(idOrSlug, tid, r, s, u, token, release),
    addWalkIn: (tid: string, u: string) => api.adminAddToBench(idOrSlug, tid, u, token),
    removeBench: (tid: string, u: string) => api.adminRemoveFromBench(idOrSlug, tid, u, token),
    pair: (tid: string, a: string, b: string) => api.adminPairFromBench(idOrSlug, tid, a, b, token),
    addLate: (tid: string, a: string, b: string) => api.adminAddLateRegistration(idOrSlug, tid, a, b, token),
    promote: (tid: string, r: string) => api.adminMarkTablePromote(idOrSlug, tid, r, token),
    remove: (tid: string, r: string) => api.adminMarkTableRemove(idOrSlug, tid, r, token),
  };
}

const GENDER_LABEL: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };

/** Intertitre de section (Tableau / Liste d'attente) — même graisse que les kickers du site. */
function SectionTitle({ children, count, tone }: { children: string; count: number; tone?: string }) {
  const { th } = useTheme();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '18px 0 9px' }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0, color: tone ?? th.textMute }}>
        {children}
      </span>
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint }}>{count}</span>
      <span style={{ flex: 1, height: 1, background: th.line }} />
    </div>
  );
}

/**
 * Orchestrateur de la table de marque — pointage, geste banc→place (remplacement/appariement),
 * retardataire, et menu contextuel ⋮ (forfait/appeler/promouvoir). Un seul composant partagé
 * entre l'espace J/A (`mode="referee"`, scopé par `slug`) et le back-office staff
 * (`mode="staff"`, scopé par `clubId`) — cf. `bindApi`.
 *
 * L'écran est un remplaçant de feuille de papier, tenu debout derrière une table pendant que
 * les joueurs se présentent : le bandeau porte l'avancement (la seule question du J/A — qui
 * manque-t-il ?), la grille porte les binômes, et le banc reste sous le pouce. La liste
 * d'attente est une SECTION à part et non des tuiles mêlées au tableau : promouvoir n'est pas
 * pointer.
 *
 * Le forfait est une action lourde (annule toute l'inscription) : il ne se déclenche JAMAIS
 * directement depuis le menu, toujours via `ConfirmDialog` (cf. plan, Task 14, note
 * d'implémenteur).
 */
export function MarkTable({ mode, slug, clubId, tournamentId, token, memberSearchSlug }: {
  mode: Mode;
  slug?: string;      // requis en mode 'referee'
  clubId?: string;    // requis en mode 'staff'
  tournamentId: string;
  token: string;
  memberSearchSlug: string; // GET /members/search est scopé par slug dans les deux cas
}) {
  const { th } = useTheme();
  /**
   * ⚠️ Le bandeau portait `HERO_GRADIENT`, la brume de l'AGENDA — pas le papier de la section.
   * Il est désormais sur la même paire que la fiche tournoi, l'écran de salle et le tirage, et
   * il a donc une version de nuit. Tout ce qui s'écrit dessus sort d'ici.
   */
  const paper = tournoiPaper(th.mode);
  const idOrSlug = (mode === 'referee' ? slug : clubId)!;
  const bound = useMemo(() => bindApi(mode, idOrSlug, token), [mode, idOrSlug, token]);

  const [view, setView] = useState<MarkTableView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showWalkIn, setShowWalkIn] = useState(false);
  // Menu contextuel ⋮ (forfait / appeler / promouvoir) + confirmation avant l'acte lourd.
  const [menuFor, setMenuFor] = useState<{ regId: string; side: MarkTableSide } | null>(null);
  const [pairMenuFor, setPairMenuFor] = useState<string | null>(null);
  const [confirmForfeit, setConfirmForfeit] = useState<{ regId: string; side: MarkTableSide } | null>(null);
  // Retrait sec d'un binôme (désinscription, distincte du forfait qui envoie le survivant au banc).
  const [confirmRemove, setConfirmRemove] = useState<{ regId: string } | null>(null);
  // Composeur de binôme : les deux emplacements sont visibles en même temps (l'enchaînement de
  // deux MemberPicker en série ne montrait jamais le premier choix).
  const [pairSheet, setPairSheet] = useState<{ first: PairSlotValue | null; second: PairSlotValue | null } | null>(null);
  const [pairSearch, setPairSearch] = useState<PairSlotKey | null>(null);
  // Le vivier : ouvert depuis la feuille d'un joueur du tableau, il vise UNE place précise.
  const [substituteFor, setSubstituteFor] = useState<{ regId: string; side: MarkTableSide } | null>(null);
  // Confirmation du seul cas à effet de bord : le remplaçant vient d'un binôme en attente.
  const [confirmRelease, setConfirmRelease] = useState<{ regId: string; side: MarkTableSide; candidate: SubstituteCandidate } | null>(null);
  // Recherche d'un membre ouverte DEPUIS le vivier (repli quand banc et attente sont vides).
  const [substituteSearch, setSubstituteSearch] = useState(false);
  // Feuille miroir : partir d'un joueur seul (le banc) pour lui trouver une place.
  const [placeFor, setPlaceFor] = useState<string | null>(null);
  // Messagerie posée sur l'écran (jamais le widget global `openDm()`, cf. `ContactSheet`).
  const [contact, setContact] = useState<{ conversation: ConversationSummary; draft: string | undefined } | null>(null);

  const load = useCallback(async () => {
    try { setError(null); setView(await bound.get(tournamentId)); }
    catch (e) { setError(markTableErrorLabel(e)); }
  }, [bound, tournamentId]);

  useEffect(() => { void load(); }, [load]);

  // Si la vue se recharge et que la registration ciblée par le menu/la confirmation a
  // disparu (ex. promotion qui fait bouger les ids), on ferme proprement plutôt que de
  // laisser un état pointant sur du vide (le rendu est déjà gardé, mais autant nettoyer).
  useEffect(() => {
    if (!view) return;
    if (menuFor && !view.registrations.some((r) => r.id === menuFor.regId)) setMenuFor(null);
    if (pairMenuFor && !view.registrations.some((r) => r.id === pairMenuFor)) setPairMenuFor(null);
  }, [view, menuFor, pairMenuFor]);
  useEffect(() => {
    if (!view) return;
    if (confirmForfeit && !view.registrations.some((r) => r.id === confirmForfeit.regId)) setConfirmForfeit(null);
  }, [view, confirmForfeit]);
  useEffect(() => {
    if (!view) return;
    if (confirmRemove && !view.registrations.some((r) => r.id === confirmRemove.regId)) setConfirmRemove(null);
  }, [view, confirmRemove]);

  const withReload = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load(); }
    catch (e) { setError(markTableErrorLabel(e)); }
  };

  // Chat de groupe : hors `bindApi` (pas d'action de pointage) — bascule immédiate, pas
  // optimiste, la vue se recharge pour refléter l'état serveur (cf. Task 16 du plan).
  const toggleGroupChat = (enabled: boolean) => withReload(() => (
    mode === 'referee'
      ? api.refereeToggleTournamentGroupChat(idOrSlug, tournamentId, enabled, token)
      : api.adminToggleTournamentGroupChat(idOrSlug, tournamentId, enabled, token)
  ));

  const tapPlayer = (regId: string, side: MarkTableSide) => {
    if (!view) return;
    const reg = view.registrations.find((r) => r.id === regId);
    if (!reg) return;
    const current = side === 'CAPTAIN' ? reg.captain.presence : reg.partner.presence;
    void withReload(() => bound.setPresence(tournamentId, regId, side, nextPresence(current)));
  };

  /** Pointage groupé : « Valider tous » passe tout le monde à présent d'un geste, et devient
   *  « Tout dépointer » pour rembobiner un pointage lancé par erreur. La liste d'attente n'a
   *  pas de place à pointer, elle n'entre jamais dans le calcul. */
  const setAllPresence = (target: MarkTablePresence) => {
    if (!view) return;
    const ops: Promise<unknown>[] = [];
    for (const r of view.registrations) {
      if (r.status === 'WAITLISTED') continue;
      if (r.captain.presence !== target) ops.push(bound.setPresence(tournamentId, r.id, 'CAPTAIN', target));
      if (r.partner.presence !== target) ops.push(bound.setPresence(tournamentId, r.id, 'PARTNER', target));
    }
    if (ops.length === 0) return;
    void withReload(() => Promise.all(ops));
  };

  // Tableau lancé : la composition est figée (le banc ne sert qu'aux remplacements).
  const drawLocked = view != null && (view.tournament.drawStatus === 'RUNNING' || view.tournament.drawStatus === 'COMPLETED');

  /** Applique un remplacement. `release` non nul ⇒ l'inscription en attente est libérée serveur. */
  const doReplace = (regId: string, side: MarkTableSide, userId: string, releaseRegId: string | null) => {
    setSubstituteFor(null);
    void withReload(() => bound.replace(tournamentId, regId, side, userId, releaseRegId));
  };

  /** Un candidat du banc ou de la recherche part directement ; seul l'emprunt à la liste
   *  d'attente passe par une confirmation — c'est le seul cas qui coûte sa place à un tiers. */
  const pickSubstitute = (c: SubstituteCandidate) => {
    if (!substituteFor) return;
    if (c.release) { setConfirmRelease({ ...substituteFor, candidate: c }); setSubstituteFor(null); return; }
    doReplace(substituteFor.regId, substituteFor.side, c.userId, null);
  };

  const doForfeitConfirmed = () => {
    if (!confirmForfeit) return;
    const { regId, side } = confirmForfeit;
    setConfirmForfeit(null);
    void withReload(() => bound.forfeit(tournamentId, regId, side));
  };

  const doRemoveConfirmed = () => {
    if (!confirmRemove) return;
    const { regId } = confirmRemove;
    setConfirmRemove(null);
    void withReload(() => bound.remove(tournamentId, regId));
  };

  if (!view) {
    return (
      <div style={{ minHeight: '100vh', background: th.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 14, color: error ? th.danger : th.textFaint, textAlign: 'center' }}>
          {error ?? 'Chargement…'}
        </span>
      </div>
    );
  }

  // Calculés seulement une fois `view` garanti non-null (TS narrowing du early-return ci-dessus).
  const menuReg = menuFor ? view.registrations.find((r) => r.id === menuFor.regId) : undefined;
  const pairMenuReg = pairMenuFor ? view.registrations.find((r) => r.id === pairMenuFor) : undefined;
  const menuPlayer = menuReg && menuFor ? (menuFor.side === 'CAPTAIN' ? menuReg.captain : menuReg.partner) : undefined;
  const confirmReg = confirmForfeit ? view.registrations.find((r) => r.id === confirmForfeit.regId) : undefined;
  const confirmPlayer = confirmReg && confirmForfeit ? (confirmForfeit.side === 'CAPTAIN' ? confirmReg.captain : confirmReg.partner) : undefined;

  const counts = presenceCounts(view.registrations);
  const allValidated = counts.slots > 0 && counts.unseen === 0 && counts.absent === 0;
  const shown = view.registrations.filter((r) => registrationMatches(r, query));
  const draw = shown.filter((r) => r.status !== 'WAITLISTED');
  const waiting = shown.filter((r) => r.status === 'WAITLISTED');
  const searching = query.trim().length > 0;
  const showSearch = view.registrations.length >= SEARCH_FROM_TEAMS;

  /** Heure de début du tournoi, pour le brouillon. `null` si la date est inexploitable —
   *  `contactDraft` sait alors se passer de la parenthèse. */
  const startLabel = (() => {
    const d = new Date(view.tournament.startTime);
    return Number.isNaN(d.getTime()) ? null : `${d.getHours()}h${String(d.getMinutes()).padStart(2, '0')}`;
  })();

  const contactApi = (userId: string) => (mode === 'referee'
    ? api.refereeMarkTableContact(idOrSlug, tournamentId, userId, token)
    : api.adminMarkTableContact(idOrSlug, tournamentId, userId, token));

  /** Ouvre la conversation SANS quitter l'écran : jamais `openDm()` (le widget global navigue
   *  hors page sur mobile — le J/A perdrait sa table en plein pointage). */
  const openContactByUser = async (userId: string, context: 'DRAW' | 'WAITLIST' | 'BENCH', firstName: string, presence: MarkTablePresence | null) => {
    try {
      const conversation = await contactApi(userId);
      setContact({
        conversation,
        draft: contactDraft({ firstName, tournamentName: view.tournament.name, startLabel, context, presence }),
      });
    } catch (e) { setError(markTableErrorLabel(e)); }
  };

  const openContact = async (regId: string, side: MarkTableSide) => {
    const reg = view.registrations.find((r) => r.id === regId);
    if (!reg) return;
    const p = side === 'CAPTAIN' ? reg.captain : reg.partner;
    await openContactByUser(p.userId, reg.status === 'WAITLISTED' ? 'WAITLIST' : 'DRAW', p.firstName, p.presence);
  };

  // `key` reste passée explicitement au JSX (React refuse une clé arrivée par spread).
  const tileProps = (reg: MarkTableRegistration) => ({
    reg,
    onTapPlayer: tapPlayer,
    onOpenMenu: (regId: string, side: MarkTableSide) => setMenuFor({ regId, side }),
    onOpenPairMenu: (regId: string) => setPairMenuFor(regId),
  });

  const gridStyle: React.CSSProperties = {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(248px, 1fr))', gap: 10, alignContent: 'start',
  };

  return (
    <div style={{
      minHeight: '100vh', background: th.bg, display: 'flex', flexDirection: 'column',
      // Consommés par .mt-row / .mt-icon-btn (globals.css) : ni :hover ni :focus-visible ne
      // s'expriment en style inline, mais la teinte dépend du thème — elle descend d'ici.
      ['--mt-row-hover' as string]: th.surface2,
      ['--mt-accent' as string]: th.accent,
    }}>
      {/* ⚠️ L'ombre chaude ne se voit pas sur un fond de nuit : c'est le filet qui détache le
          bandeau collant du contenu qui défile dessous, et il tient dans les deux modes. */}
      <header style={{ position: 'sticky', top: 0, zIndex: 40, background: paper.background, color: paper.ink, boxShadow: `0 1px 12px rgba(24,21,14,.10), inset 0 -1px 0 ${paper.rule}` }}>
        <div style={{ maxWidth: MAX_W, margin: '0 auto', padding: '13px 16px 12px' }}>
          {/* paddingRight : les contrôles flottants des pages hôtes (jour/nuit + Fermer) sont
              fixed en haut à droite. ⚠️ Ils sont DEUX depuis le 2026-09-22 — réserver la place
              d'un seul faisait passer le nom du tournoi dessous. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingRight: CONTROLS_GUTTER }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 10, letterSpacing: 0, fontWeight: 600, color: paper.inkMuted }}>GESTION DES BINÔMES</span>
            <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, color: paper.inkMuted }}>
              {view.tournament.category}
              {GENDER_LABEL[view.tournament.gender] ? ` · ${GENDER_LABEL[view.tournament.gender]}` : ''}
            </span>
          </div>
          <h1 style={{ fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 700, letterSpacing: -0.4, margin: '3px 0 0', lineHeight: 1.15, paddingRight: CONTROLS_GUTTER }}>
            {view.tournament.name}
          </h1>

          {counts.slots > 0 ? (
            <>
              {/* Jauge d'appel : une cellule par PLACE du tableau, pas un pourcentage — le J/A
                  compte des personnes, et voir « il en manque 4 » vaut mieux que « 66 % ». */}
              <div aria-hidden="true" style={{ display: 'flex', gap: 2, marginTop: 11, height: 9 }}>
                {counts.slots <= SEGMENTED_GAUGE_MAX_SLOTS
                  ? [
                    ...Array<string>(counts.present).fill(ACCENTS.emerald),
                    ...Array<string>(counts.absent).fill(ACCENTS.coral),
                    // ⚠️ Les cellules « à pointer » venaient d'un noir transparent : sur le
                    // papier de nuit elles DISPARAISSAIENT, et la jauge d'appel — l'objet le
                    // plus regardé de l'écran — cessait de dire combien il en manque.
                    ...Array<string>(counts.unseen).fill(paper.track),
                  ].map((c, i) => (
                    <span key={i} style={{ flex: 1, borderRadius: 2, background: c, transition: 'background .25s ease' }} />
                  ))
                  : (
                    <span style={{ flex: 1, display: 'flex', borderRadius: 3, overflow: 'hidden', background: paper.track }}>
                      <span style={{ width: `${(counts.present / counts.slots) * 100}%`, background: ACCENTS.emerald }} />
                      <span style={{ width: `${(counts.absent / counts.slots) * 100}%`, background: ACCENTS.coral }} />
                    </span>
                  )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 8, flexWrap: 'wrap' }}>
                <span style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 600 }}>
                  {counts.present} présent{counts.present > 1 ? 's' : ''} sur {counts.slots}
                </span>
                {counts.absent > 0 && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: ACCENTS.coral }}>
                    {counts.absent} absent{counts.absent > 1 ? 's' : ''}
                  </span>
                )}
                {counts.unseen > 0 && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: paper.inkMuted }}>
                    {counts.unseen} à pointer
                  </span>
                )}
                {counts.unseen === 0 && counts.absent === 0 && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: ACCENTS.emerald }}>tout le monde est là</span>
                )}
                <span style={{ flex: 1 }} />
                <button type="button" onClick={() => setAllPresence(allValidated ? 'UNSEEN' : 'PRESENT')}
                  style={{
                    fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer',
                    borderRadius: 999, padding: '7px 13px',
                    border: allValidated ? `1px solid ${paper.rule}` : 'none',
                    background: allValidated ? 'transparent' : paper.veil,
                    color: allValidated ? paper.inkMuted : paper.ink,
                  }}>
                  {allValidated ? 'Tout dépointer' : 'Valider tous'}
                </button>
                <GroupChatSwitch enabled={view.tournament.groupChatEnabled} onChange={(v) => void toggleGroupChat(v)} />
              </div>
            </>
          ) : (
            <div style={{ fontFamily: th.fontUI, fontSize: 13, color: paper.inkMuted, marginTop: 8, display: 'flex', alignItems: 'center', gap: 9 }}>
              Aucun binôme dans le tableau.
              <span style={{ flex: 1 }} />
              <GroupChatSwitch enabled={view.tournament.groupChatEnabled} onChange={(v) => void toggleGroupChat(v)} />
            </div>
          )}

          {showSearch && (
            <div style={{ position: 'relative', marginTop: 10 }}>
              <span aria-hidden style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
                <Icon name="search" size={15} color={paper.inkMuted} />
              </span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Chercher un joueur"
                placeholder="Chercher un joueur ou une licence…"
                style={{
                  width: '100%', boxSizing: 'border-box', border: 'none', borderRadius: 10,
                  // ⚠️ Le lavis du papier, pas un blanc à 72 % : posé sur le papier de nuit,
                  // celui-ci faisait un pavé laiteux au milieu du bandeau.
                  background: paper.veil, color: paper.ink, height: 42,
                  padding: '0 34px 0 33px', fontFamily: th.fontUI, fontSize: 14, outline: 'none',
                }} />
              {searching && (
                <button type="button" onClick={() => setQuery('')} aria-label="Effacer la recherche"
                  style={{
                    position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)',
                    width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent',
                    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                  <Icon name="x" size={14} color={paper.inkMuted} />
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <div style={{ flex: 1, width: '100%', maxWidth: MAX_W, margin: '0 auto', padding: '0 16px 16px', boxSizing: 'border-box' }}>
        {error && (
          <div role="alert" style={{
            marginTop: 12, background: `${ACCENTS.coral}1f`, color: th.danger,
            boxShadow: `inset 0 0 0 1px ${ACCENTS.coral}55`, borderRadius: 10, padding: '10px 12px',
            fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600,
          }}>{error}</div>
        )}

        {drawLocked && (
          <div role="status" style={{
            marginTop: 12, background: th.surface2, color: th.text,
            boxShadow: `inset 0 0 0 1px ${th.line}`, borderRadius: 10, padding: '10px 12px',
            fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
          }}>
            <span>Tableau lancé — composition figée. Les remplacements restent possibles.</span>
            <a href={mode === 'referee' ? `/me/refereeing/${tournamentId}/tableaux` : `/admin/tournaments/${tournamentId}/tableaux`}
              style={{ marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.accentInk, textDecoration: 'none' }}>
              Ouvrir les tableaux →
            </a>
          </div>
        )}

        {view.registrations.length === 0 ? (
          <EmptyNote>Personne d&apos;inscrit pour l&apos;instant. Ajoutez un binôme quand les joueurs se présentent.</EmptyNote>
        ) : searching && shown.length === 0 ? (
          <EmptyNote>Aucun joueur ne correspond à « {query.trim()} ».</EmptyNote>
        ) : null}

        {draw.length > 0 && (
          <>
            <SectionTitle count={draw.length}>Tableau</SectionTitle>
            <div style={gridStyle}>
              {draw.map((reg) => <MarkTableTile key={reg.id} {...tileProps(reg)} />)}
              {!searching && !drawLocked && (
                <button type="button" className="mt-row"
                  onClick={() => setPairSheet({ first: null, second: null })}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 96,
                    border: `1.5px dashed ${th.lineStrong}`, borderRadius: 14, background: 'transparent',
                    cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.textMute,
                  }}>
                  <Icon name="plus" size={16} color={th.textMute} />
                  Ajouter un binôme
                </button>
              )}
            </div>
          </>
        )}

        {waiting.length > 0 && (
          <>
            <SectionTitle count={waiting.length} tone={ACCENTS.violet}>Liste d&apos;attente</SectionTitle>
            <div style={gridStyle}>
              {waiting.map((reg) => <MarkTableTile key={reg.id} {...tileProps(reg)} />)}
            </div>
          </>
        )}

        {/* Binôme tardif : sans tableau (donc sans grille), le geste doit rester atteignable. */}
        {draw.length === 0 && !searching && !drawLocked && (
          <button type="button" className="mt-row"
            onClick={() => setPairSheet({ first: null, second: null })}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%',
              minHeight: 52, marginTop: 14, border: `1.5px dashed ${th.lineStrong}`, borderRadius: 14,
              background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5,
              fontWeight: 700, color: th.textMute,
            }}>
            <Icon name="plus" size={16} color={th.textMute} />
            Ajouter un binôme
          </button>
        )}

        <div style={{ marginTop: 18 }}>
          <MarkTableJournal entries={view.recentLog} />
        </div>
      </div>

      <BenchBar bench={view.bench} onTapPlayer={(u) => setPlaceFor(u)} onAddWalkIn={() => setShowWalkIn(true)} />

      {/* Feuille miroir du vivier : on part du joueur SEUL (le banc) pour lui trouver une place,
          au lieu de faire basculer toute la grille dans un état modal (cf. plan, Task 14). */}
      {placeFor && (() => {
        const b = view.bench.find((x) => x.userId === placeFor);
        if (!b) return null;
        return (
          <PlacePicker
            playerName={`${b.firstName} ${b.lastName}`.trim()}
            slots={buildOpenSlots(view, b.sex)}
            lonely={view.bench.filter((x) => x.userId !== placeFor)}
            onTakeSlot={(s) => { setPlaceFor(null); void withReload(() => bound.replace(tournamentId, s.regId, s.side, b.userId, null)); }}
            onPairWith={(other) => { setPlaceFor(null); void withReload(() => bound.pair(tournamentId, b.userId, other)); }}
            onRemove={() => { setPlaceFor(null); void withReload(() => bound.removeBench(tournamentId, b.userId)); }}
            onClose={() => setPlaceFor(null)}
          />
        );
      })()}

      {showWalkIn && (
        <MemberPicker slug={memberSearchSlug} token={token} onClose={() => setShowWalkIn(false)}
          onPick={(userId) => { setShowWalkIn(false); void withReload(() => bound.addWalkIn(tournamentId, userId)); }} />
      )}

      {/* Binôme tardif : les deux emplacements (capitaine/partenaire) sont visibles en même
          temps dans PairComposer, qui délègue la recherche elle-même à MemberPicker — même
          annuaire qu'avant, juste orchestré autrement (cf. plan, Task 15). */}
      {pairSheet && (
        <PairComposer first={pairSheet.first} second={pairSheet.second}
          onOpenSearch={(k) => setPairSearch(k)}
          onClear={(k) => setPairSheet({ ...pairSheet, [k]: null })}
          onConfirm={(a, b) => { setPairSheet(null); void withReload(() => bound.addLate(tournamentId, a, b)); }}
          onClose={() => { setPairSheet(null); setPairSearch(null); }} />
      )}

      {pairSearch && pairSheet && (
        <MemberPicker slug={memberSearchSlug} token={token}
          hint={pairSearch === 'second' && pairSheet.first ? `Coéquipier de ${pairSheet.first.name}` : undefined}
          onClose={() => setPairSearch(null)}
          onPick={(userId, name) => { setPairSheet({ ...pairSheet, [pairSearch]: { userId, name } }); setPairSearch(null); }} />
      )}

      {/* Menu contextuel ⋮ — de vraies options (remplacer/écrire/appeler/abandon), jamais une
          action directe. Ferme au clic sur le backdrop. */}
      {menuFor && menuPlayer && menuReg && (
        <div role="dialog" aria-modal="true" aria-label={`Options pour ${menuPlayer.firstName} ${menuPlayer.lastName}`}
          style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 65, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setMenuFor(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: th.bg, borderRadius: 18, padding: '14px 14px 16px',
            width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 8,
            ['--mt-row-hover' as string]: th.surfaceHi,
          }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textMute, padding: '0 4px 2px' }}>
              {menuPlayer.firstName} {menuPlayer.lastName}
            </span>

            {/* Geste PRIMAIRE. Aucun gate de présence : le cas réel le plus fréquent est
                « il vient d'appeler pour dire qu'il ne vient pas » — il est encore UNSEEN.
                Le serveur n'a jamais eu ce garde-fou, c'était l'UI qui le posait.
                ⚠️ PAS de `!drawLocked` ici : `replacePlayer` reste PERMIS tableau lancé
                (invariant CLAUDE.md « Tableaux TMC »). Seuls l'abandon et la composition
                sont gelés. */}
            {menuReg.status !== 'WAITLISTED' && (
              <button type="button" className="mt-row"
                onClick={() => { const t = menuFor; setMenuFor(null); setSubstituteFor(t); }}
                style={{ ...sheetItem(th.accent, th.onAccent) }}>
                <Icon name="arrowR" size={17} color={th.onAccent} />
                Remplacer {menuPlayer.firstName} {menuPlayer.lastName}
              </button>
            )}

            <button type="button" className="mt-row"
              onClick={() => { const t = menuFor; setMenuFor(null); void openContact(t.regId, t.side); }}
              style={sheetItem(th.surface, th.text)}>
              <Icon name="chat" size={17} color={th.accentInk} />
              Écrire à {menuPlayer.firstName}
            </button>

            {menuPlayer.phone && (
              <a href={`tel:${menuPlayer.phone}`} onClick={() => setMenuFor(null)} className="mt-row"
                style={{ ...sheetItem(th.surface, th.text), textDecoration: 'none' }}>
                <Icon name="phone" size={17} color={th.textMute} />
                Appeler {menuPlayer.phone}
              </a>
            )}

            {!drawLocked && (
              <>
                <span style={{ height: 1, background: th.line, margin: '4px 6px' }} />
                {/* Renommé : « Déclarer forfait » décrivait le geste, pas sa conséquence — et
                    c'était la SEULE issue du menu, ce qui poussait le J/A à détruire la place
                    du binôme là où il voulait juste un remplaçant. */}
                <button type="button" className="mt-row"
                  onClick={() => { setMenuFor(null); setConfirmForfeit({ regId: menuFor.regId, side: menuFor.side }); }}
                  style={sheetItem(th.surface, th.danger)}>
                  <Icon name="x" size={17} color={th.danger} />
                  Le binôme abandonne
                </button>
              </>
            )}
            {drawLocked && (
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, padding: '4px 6px' }}>
                Tableau lancé : seuls le pointage et les remplacements restent possibles.
              </span>
            )}
          </div>
        </div>
      )}

      {substituteFor && (() => {
        const reg = view.registrations.find((r) => r.id === substituteFor.regId);
        if (!reg) return null;
        const replaced = substituteFor.side === 'CAPTAIN' ? reg.captain : reg.partner;
        return (
          <SubstitutePicker
            replacedName={`${replaced.firstName} ${replaced.lastName}`.trim()}
            candidates={buildSubstitutes(view, substituteFor.regId, substituteFor.side)}
            onPick={pickSubstitute}
            // Ferme le vivier AVANT l'appel réseau : sur échec, le banner d'erreur se pose dans
            // le corps de page, qui est masqué par l'overlay pleine-hauteur de SubstitutePicker
            // (zIndex 70) — sans ça le J/A ne voit jamais l'erreur (même convention que
            // `doReplace`/`doForfeitConfirmed`/`doRemoveConfirmed`/le menu joueur).
            onContact={(c) => { setSubstituteFor(null); void openContactByUser(c.userId, c.origin === 'WAITLIST' ? 'WAITLIST' : 'BENCH', c.firstName, null); }}
            onSearch={() => setSubstituteSearch(true)}
            onClose={() => setSubstituteFor(null)}
          />
        );
      })()}

      {substituteSearch && substituteFor && (
        <MemberPicker slug={memberSearchSlug} token={token} onClose={() => setSubstituteSearch(false)}
          onPick={(userId) => {
            const target = substituteFor;
            setSubstituteSearch(false);
            doReplace(target.regId, target.side, userId, null);
          }} />
      )}

      {confirmRelease && (
        <ConfirmDialog
          title="Le faire entrer ?"
          detail={`${confirmRelease.candidate.firstName} ${confirmRelease.candidate.lastName}`}
          message={`Son binôme quitte la liste d'attente. ${confirmRelease.candidate.release!.partnerName} passe au banc et pourra être replacé.`}
          confirmLabel="Confirmer"
          onConfirm={() => {
            const c = confirmRelease;
            setConfirmRelease(null);
            doReplace(c.regId, c.side, c.candidate.userId, c.candidate.release!.regId);
          }}
          onCancel={() => setConfirmRelease(null)} />
      )}

      {contact && (
        <ContactSheet conversation={contact.conversation} viewerToken={token} draft={contact.draft}
          onClose={() => setContact(null)} />
      )}

      {/* Feuille du BINÔME — ouverte par le liseré d'état. Promouvoir et retirer portent sur la
          paire entière : les loger dans le menu d'un joueur obligeait à choisir une personne pour
          agir sur l'équipe, et c'est ce qui les rendait introuvables. */}
      {pairMenuFor && pairMenuReg && (
        <div role="dialog" aria-modal="true"
          aria-label={`Options du binôme ${pairMenuReg.captain.firstName} ${pairMenuReg.captain.lastName} & ${pairMenuReg.partner.firstName} ${pairMenuReg.partner.lastName}`}
          style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 65, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setPairMenuFor(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: th.bg, borderRadius: 18, padding: '14px 14px 16px',
            width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 8,
            ['--mt-row-hover' as string]: th.surfaceHi,
          }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textMute, padding: '0 4px 2px' }}>
              {pairMenuReg.captain.firstName} {pairMenuReg.captain.lastName} &amp; {pairMenuReg.partner.firstName} {pairMenuReg.partner.lastName}
            </span>
            {pairMenuReg.status === 'WAITLISTED' && !drawLocked && (
              <button type="button" className="mt-row"
                onClick={() => { const regId = pairMenuFor; setPairMenuFor(null); void withReload(() => bound.promote(tournamentId, regId)); }}
                style={sheetItem(th.surface, th.text)}>
                <Icon name="arrowR" size={17} color={th.accentInk} />
                Promouvoir dans le tableau
              </button>
            )}
            {/* Retrait sec (désinscription). Distinct du forfait : personne ne descend au banc,
                la place se libère (promotion auto du 1er en attente). */}
            {!drawLocked && (
              <button type="button" className="mt-row"
                onClick={() => { const regId = pairMenuFor; setPairMenuFor(null); setConfirmRemove({ regId }); }}
                style={sheetItem(th.surface, th.danger)}>
                <Icon name="trash" size={17} color={th.danger} />
                Retirer le binôme
              </button>
            )}
            {drawLocked && (
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, padding: '4px 6px' }}>
                Tableau lancé : la composition est figée, seuls les remplacements restent possibles.
              </span>
            )}
          </div>
        </div>
      )}

      {confirmForfeit && confirmPlayer && (
        <ConfirmDialog title="Déclarer forfait ?"
          message={`${confirmPlayer.firstName} ${confirmPlayer.lastName} et son binôme quittent le tournoi. Le premier en attente sera promu.`}
          confirmLabel="Confirmer" onConfirm={doForfeitConfirmed} onCancel={() => setConfirmForfeit(null)} />
      )}

      {confirmRemove && (() => {
        const reg = view.registrations.find((r) => r.id === confirmRemove.regId);
        if (!reg) return null;
        return (
          <ConfirmDialog title="Retirer le binôme ?"
            message={`${reg.captain.firstName} ${reg.captain.lastName} & ${reg.partner.firstName} ${reg.partner.lastName} seront désinscrits. La place se libère et le premier en attente sera promu.`}
            confirmLabel="Retirer" onConfirm={doRemoveConfirmed} onCancel={() => setConfirmRemove(null)} />
        );
      })()}
    </div>
  );
}

function sheetItem(bg: string, color: string): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', border: 'none', background: bg,
    borderRadius: 12, padding: '13px 14px', fontSize: 14.5, fontWeight: 700, color, cursor: 'pointer',
    minHeight: 50, boxSizing: 'border-box',
  };
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  const { th } = useTheme();
  return (
    <div style={{
      marginTop: 16, padding: '22px 18px', borderRadius: 14, background: th.surface,
      boxShadow: `inset 0 0 0 1px ${th.line}`, fontFamily: th.fontUI, fontSize: 13.5,
      color: th.textMute, textAlign: 'center', lineHeight: 1.5,
    }}>{children}</div>
  );
}

/**
 * Interrupteur « Chat de groupe » — vraie case à cocher (donc clavier + lecteur d'écran +
 * `getByRole('checkbox')`), superposée invisible sur la piste dessinée. Un réglage du tournoi
 * n'a pas à peser autant qu'une action de pointage : il reste discret, en bout de la ligne
 * d'avancement.
 */
function GroupChatSwitch({ enabled, onChange }: { enabled: boolean; onChange: (v: boolean) => void }) {
  const { th } = useTheme();
  // ⚠️ Il vit SUR le bandeau, donc il s'habille du papier et pas du thème de page.
  const paper = tournoiPaper(th.mode);
  // `padding` vertical : sans lui la zone cliquable fait la hauteur de la piste (19 px) — trop
  // fin pour un pouce. Le libellé fait partie de la cible (l'input invisible couvre le label).
  return (
    <label style={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer',
      padding: '7px 0', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, color: paper.inkMuted, flexShrink: 0,
    }}>
      <input type="checkbox" checked={enabled} onChange={(e) => onChange(e.target.checked)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, margin: 0, cursor: 'pointer' }} />
      {/* Bleu accent et pas vert : dans cet écran le vert veut dire « présent » et rien
          d'autre — un réglage qui l'emprunte brouille la lecture de la grille. */}
      <span aria-hidden="true" style={{
        width: 32, height: 19, borderRadius: 999, flexShrink: 0, position: 'relative',
        // ⚠️ La piste ÉTEINTE venait d'un noir transparent : sur le papier de nuit elle
        // disparaissait, et on ne distinguait plus l'interrupteur allumé de l'éteint.
        background: enabled ? th.accent : paper.track, transition: 'background .18s ease',
      }}>
        <span style={{
          position: 'absolute', top: 2.5, left: enabled ? 15.5 : 2.5, width: 14, height: 14,
          // La pastille est un aplat : son encre suit le fond sur lequel elle se pose.
          borderRadius: '50%', background: enabled ? th.onAccent : paper.ink, transition: 'left .18s ease',
          boxShadow: '0 1px 2px rgba(24,21,14,.3)',
        }} />
      </span>
      Chat de groupe
    </label>
  );
}
