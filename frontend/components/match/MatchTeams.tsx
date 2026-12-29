'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, blend, inkOn } from '@/lib/theme/theme';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { PlayingSide, UserLevel } from '@/lib/api';
import { LevelChip } from '@/components/player/LevelChip';
import { shortNamesById } from '@/lib/names';
import { PlayerActionSheet } from '@/components/match/PlayerActionSheet';

export interface MatchPlayerData {
  userId: string;
  firstName: string;
  lastName: string;
  /** Toléré parce que les payloads API le portent encore, mais JAMAIS affiché depuis le
   *  retrait du pseudo du site (2026-07-29) — cf. `playerLabel` dans `lib/names`. */
  pseudo?: string | null;
  avatarUrl?: string | null;
  isOrganizer?: boolean;
  participantId?: string;
  level?: UserLevel | null;
  team: 1 | 2;
  /** Place au sein de l'équipe (0=G, 1=D), persistée côté serveur — fait foi au rendu. */
  slot?: number | null;
  /** Côté de jeu DÉCLARÉ au profil (socle public d'un joueur, comme la main). Lu dans la feuille
   *  du joueur, jamais sur le terrain — il est déjà dense, et c'est la place effective qui compte
   *  au rendu. ⚠️ Ne sert JAMAIS à placer qui que ce soit : la préférence s'applique à l'écriture
   *  (`sidePlacement` côté serveur), sinon changer son profil déplacerait des parties organisées. */
  playingSide?: PlayingSide | null;
}

// Couleurs d'équipe (Éq.1 bleu / Éq.2 corail) — partagées avec les feuilles d'ajout/actions.
export const SIDE_COLOR: Record<1 | 2, string> = { 1: ACCENTS.blue, 2: ACCENTS.coral };
export const SLOT_LABELS = ['G', 'D'] as const;
// Sous cette largeur (px) du composant, les noms passent en « Prénom N. » (spec noms abrégés).
export const NARROW_WIDTH = 380;

// Mini-terrain de padel vu de dessus (spec 2026-07-02) : deux moitiés teintées côte à côte,
// filet central pointillé + badge VS, chaque quadrant = une place précise (G = slot 0, D = slot 1).
// ⚠️ L'équipe 2 est rendue de bas en haut (cf. `rowOrder`) : les deux « G » face à face étaient
// faux, un joueur de gauche joue dans la DIAGONALE du joueur de gauche d'en face.
// Emplacements FIXES par équipe, pilotés par la donnée : priorité au `slot` serveur
// (spec places G/D persistées), puis mémoire de session (intervalle optimiste entre une
// action et le reload, brouillons locaux), puis premier emplacement libre — retirer le
// joueur de gauche laisse un trou à gauche et le droit reste à droite, même après remontage.
// Un tap sur un joueur ouvre SA FEUILLE D'OPTIONS (`PlayerActionSheet`), pour TOUT le monde et
// plus seulement l'organisateur : elle nomme ses destinations en toutes lettres (« Voir son
// profil », « Envoyer un message ») et porte, en dessous, les gestes d'organisation de qui les
// a. ⚠️ La feuille ne s'ouvre que si elle a de quoi la remplir : quand un seul geste est
// offert (le cas courant hors messagerie — `profileLinks` seul), la cellule reste un vrai LIEN
// vers `/joueurs/:id`, ouvrable dans un onglet. Une feuille à une ligne serait un clic de trop.
// En `editable`, chaque place libre est un « + » d'ajout ciblé → `onAddToTeam(team, slot)`.
// Hors editable, si `onJoinFree` est fourni (viewer non-participant), chaque place libre
// est un bouton « Rejoindre » ciblé → `onJoinFree(team, slot)`.
export function MatchTeams({
  players, capacity, friendIds, size = 'md', busy = false,
  onRemove, canRemove, onReplace, canReplace, onAddToTeam, editable = false, onSetTeams,
  onJoinFree, activeTarget, onMessagePlayer, profileLinks = false, viewerUserId, showTeamLabels = false,
  onSwitchSide, appearance = 'default',
}: {
  players: MatchPlayerData[];
  capacity: number;
  friendIds?: Set<string>;
  size?: 'sm' | 'md';
  /** Présentation seule ; équipes, places et actions restent identiques. */
  appearance?: 'default' | 'featured';
  busy?: boolean;
  /** Force la rangée « ÉQUIPE 1/2 » même en taille compacte (sm) — ex. carte de rail, qui
   *  veut la densité du sm mais garde ce repère. Sans effet en taille md (déjà affichée). */
  showTeamLabels?: boolean;
  onRemove?: (player: MatchPlayerData) => void;
  canRemove?: (player: MatchPlayerData) => boolean;
  onReplace?: (player: MatchPlayerData) => void;
  canReplace?: (player: MatchPlayerData) => boolean;
  /** Tap sur une place libre : côté + emplacement visé (0=G, 1=D). */
  onAddToTeam?: (team: 1 | 2, slot?: number) => void;
  /** Tap sur une place libre pour SE rajouter (viewer non-participant) — indépendant d'`editable`. */
  onJoinFree?: (team: 1 | 2, slot: number) => void;
  editable?: boolean;
  /** Réorganisation : maps complètes équipe + place (0=G, 1=D) par userId. */
  onSetTeams?: (teamsByUserId: Record<string, 1 | 2>, slotsByUserId: Record<string, number>) => void;
  /** Place visée par la feuille d'ajout ouverte → reste en surbrillance. */
  activeTarget?: { team: 1 | 2; slot?: number } | null;
  /** Ouvre la conversation avec ce joueur — utilisé UNIQUEMENT par la feuille de l'organisateur
   *  (qui l'a déjà ouverte pour ses gestes). Partout ailleurs, on écrit depuis la fiche. */
  onMessagePlayer?: (userId: string) => void;
  /** Opt-in : la cellule d'un AUTRE joueur devient un lien vers sa fiche (`/joueurs/:id`).
   *  Volontairement pas le défaut — la carte de rail est déjà tout entière une ancre, et une
   *  ancre dans une ancre est un markup invalide. */
  profileLinks?: boolean;
  viewerUserId?: string;
  /** « Je change de côté » (participant, SA propre cellule) : reçoit la place visée (0=G, 1=D).
   *  L'équipe ne change jamais — cf. `onSetTeams` pour le réarrangement de l'organisateur. */
  onSwitchSide?: (slot: number) => void;
}) {
  const { th } = useTheme();
  const featured = appearance === 'featured';
  const av = size === 'sm' ? 34 : featured ? 40 : 38;
  const fs = size === 'sm' ? 12 : featured ? 13 : 12.5;
  // Compacité agenda (spec 2026-07-25) : en taille sm, la rangée « ÉQUIPE 1/ÉQUIPE 2 » est
  // omise (les moitiés teintées + le badge VS le disent déjà) et les cellules perdent le vide
  // qui ne portait aucune information — avatars/noms/pastilles gardent leur taille.
  const compact = size === 'sm';
  // Hauteur mini identique pour TOUTES les cellules (joueur ou place libre) : avatar + nom +
  // rangée pastille niveau/orga tiennent dedans. Garantit deux colonnes de hauteur égale (donc
  // pas d'étirement asymétrique) → avatars et noms parfaitement alignés d'une équipe à l'autre,
  // qu'un joueur ait une pastille et l'autre non.
  const cellMinH = av + (compact ? 52 : 68);
  const cellPad = compact ? '8px 5px 7px' : featured ? '14px 8px 12px' : '12px 6px 10px';
  const cellGap = compact ? 3 : featured ? 6 : 4;
  const half = Math.max(1, Math.floor(capacity / 2));
  const showGD = half >= 2;               // repère Gauche/Droite seulement en double
  const canMove = editable && !!onSetTeams;

  // Étroit → noms « Prénom N. » (mesure du conteneur, pas du viewport ; 1er rendu = large,
  // hydration-safe, et le stub jsdom neutre laisse les tests en noms complets).
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width ?? 0;
      // setState seulement au franchissement du seuil (identité conservée sinon).
      setNarrow((prev) => { const next = w > 0 && w < NARROW_WIDTH; return next === prev ? prev : next; });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shortNames = narrow
    ? shortNamesById(players.map((p) => ({ id: p.userId, firstName: p.firstName, lastName: p.lastName })))
    : null;
  const fullName = (p: MatchPlayerData) => `${p.firstName} ${p.lastName}`;
  const displayName = (p: MatchPlayerData) => shortNames?.[p.userId] ?? fullName(p);

  // Position mémorisée par joueur (équipe + emplacement), stable sur la session.
  const posRef = useRef<Record<string, { team: 1 | 2; slot: number }>>({});

  // Layout : chaque équipe = `half` emplacements. Priorité au `slot` serveur (la donnée
  // fait foi au montage — durable après F5 et remontage), puis à la position mémorisée,
  // puis au 1er emplacement libre — d'où la stabilité au retrait.
  const layout: Record<1 | 2, (MatchPlayerData | null)[]> = {
    1: new Array<MatchPlayerData | null>(half).fill(null),
    2: new Array<MatchPlayerData | null>(half).fill(null),
  };
  for (const p of players) {
    const s = p.slot;
    if (typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < half && layout[p.team][s] === null) {
      layout[p.team][s] = p;
      posRef.current[p.userId] = { team: p.team, slot: s };
    }
  }
  for (const p of players) {
    if (layout[1].includes(p) || layout[2].includes(p)) continue;
    const rem = posRef.current[p.userId];
    if (rem && rem.team === p.team && rem.slot < half && layout[p.team][rem.slot] === null) {
      layout[p.team][rem.slot] = p;
    }
  }
  for (const p of players) {
    if (layout[1].includes(p) || layout[2].includes(p)) continue;
    const arr = layout[p.team];
    let slot = arr.findIndex((s) => s === null);
    if (slot < 0) slot = 0;
    arr[slot] = p;
    posRef.current[p.userId] = { team: p.team, slot };
  }

  const currentTeams = (): Record<string, 1 | 2> =>
    Object.fromEntries(players.map((p) => [p.userId, p.team]));
  // Places courantes de TOUS les joueurs, dérivées du layout rendu.
  const currentSlots = (): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const side of [1, 2] as const) {
      layout[side].forEach((pl, i) => { if (pl) out[pl.userId] = i; });
    }
    return out;
  };

  // Déplace le joueur dans l'autre équipe : place libre → déplacement (même emplacement si
  // libre) ; sinon échange avec le joueur du même emplacement en face. Émet les maps complètes
  // (équipes + places) pour persistance serveur.
  const onMove = (p: MatchPlayerData) => {
    if (busy) return;
    const target: 1 | 2 = p.team === 1 ? 2 : 1;
    const pSlot = layout[p.team].indexOf(p);
    const next = currentTeams();
    const nextSlots = currentSlots();
    const freeInTarget = layout[target].findIndex((s) => s === null);
    if (freeInTarget >= 0) {
      const dest = layout[target][pSlot] === null ? pSlot : freeInTarget;
      next[p.userId] = target;
      nextSlots[p.userId] = dest;
      posRef.current[p.userId] = { team: target, slot: dest };
    } else {
      const opp = layout[target][pSlot];
      next[p.userId] = target;
      nextSlots[p.userId] = pSlot;
      posRef.current[p.userId] = { team: target, slot: pSlot };
      if (opp) {
        next[opp.userId] = p.team;
        nextSlots[opp.userId] = pSlot;
        posRef.current[opp.userId] = { team: p.team, slot: pSlot };
      }
    }
    onSetTeams?.(next, nextSlots);
  };

  // Feuille d'actions : joueur sélectionné (re-résolu à chaque rendu — un joueur retiré
  // pendant que la feuille est ouverte la fait disparaître proprement).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? players.find((p) => p.userId === selectedId) ?? null : null;
  // Place RENDUE du joueur sélectionné (le layout fait foi, pas `p.slot` qui peut être absent).
  const selectedSlot = selected
    ? Math.max(0, layout[selected.team].findIndex((x) => x?.userId === selected.userId))
    : 0;

  // ⚠️ Les gestes d'organisation restent gardés par `editable` : la feuille s'ouvrant désormais
  // pour tout le monde, sans ce garde un appelant qui passe `onRemove` sans être en édition
  // offrirait « Retirer de la partie » au premier venu.
  const repAllowed = (p: MatchPlayerData) => editable && !!onReplace && (canReplace ? canReplace(p) : !p.isOrganizer);
  const remAllowed = (p: MatchPlayerData) => editable && !!onRemove && (canRemove ? canRemove(p) : !p.isOrganizer);
  const orgActions = (p: MatchPlayerData) => canMove || repAllowed(p) || remAllowed(p);
  // Gestes « joueur » : sur les AUTRES seulement (on ne s'écrit pas à soi-même, et sa propre
  // fiche n'apprend rien). `viewerUserId` absent ⇒ le viewer n'est pas dans la partie.
  const isSelf = (p: MatchPlayerData) => viewerUserId != null && p.userId === viewerUserId;
  const canSeeProfile = (p: MatchPlayerData) => profileLinks && !isSelf(p);
  const canMessage = (p: MatchPlayerData) => !!onMessagePlayer && !isSelf(p);
  // Changer de côté : à l'INVERSE des deux précédents, seulement sur SA propre cellule, et
  // seulement s'il y a deux places par équipe (en simple, il n'y a pas de côté à choisir).
  const canSwitchSide = (p: MatchPlayerData) => !!onSwitchSide && showGD && isSelf(p);
  // Combien de rangées la feuille porterait pour ce joueur — c'est ce compte, et non le rôle du
  // viewer, qui décide feuille ou lien direct.
  const sheetRows = (p: MatchPlayerData) =>
    (canSeeProfile(p) ? 1 : 0) + (canMessage(p) ? 1 : 0)
    + (canMove ? 1 : 0) + (repAllowed(p) ? 1 : 0) + (remAllowed(p) ? 1 : 0);

  const renderPlayer = (p: MatchPlayerData, idx: number) => {
    const c = colorForSeed(p.userId);           // couleur individuelle → avatar
    const teamColor = SIDE_COLOR[p.team];       // couleur d'équipe → quadrant
    const isFriend = !!friendIds?.has(p.userId);
    const isSelected = selected?.userId === p.userId;
    // Les gestes d'organisation priment : l'organisateur doit garder sa feuille, sinon il ne
    // peut plus déplacer ni retirer personne. Les autres l'ouvrent dès qu'elle a au moins deux
    // rangées à offrir (profil + message) ; à une seule, la cellule reste un lien.
    // ⚠️ `canSwitchSide` ouvre la feuille À LUI SEUL : sa propre cellule n'a par construction ni
    // profil ni message, donc sans ça le geste serait offert sur une cellule qu'on ne peut pas
    // taper. C'est la seule rangée qui échappe au seuil de deux.
    const tappable = orgActions(p) || canSwitchSide(p) || sheetRows(p) >= 2;
    // Cellule-lien vers la fiche : le nom porte le MÊME souligné pointillé que partout ailleurs
    // (cf. PlayerLink), sinon rien à l'écran ne dit que la cellule mène quelque part.
    const asLink = !tappable && profileLinks && !isSelf(p);
    const portrait = <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={p.avatarUrl ?? null} size={featured ? av - 4 : av} color={featured ? blend(c, th.surface, th.mode === 'floodlit' ? 0.85 : 0.8) : c} />;
    const avatar = featured
      ? <span style={{ display: 'inline-flex', padding: 2, borderRadius: '50%', background: th.surface, boxShadow: `0 0 0 1px ${th.lineStrong}, 0 2px 4px rgba(0,0,0,0.06)` }}>{portrait}</span>
      : portrait;
    const inner = (
      <>
        {showGD && (
          <span aria-label={idx === 0 ? 'Côté gauche' : 'Côté droit'}
            style={{ position: 'absolute', top: 6, [p.team === 1 ? 'left' : 'right']: 6, fontSize: 9, fontWeight: 800, lineHeight: 1, padding: '2px 5px', borderRadius: 5, background: teamColor, color: inkOn(teamColor), letterSpacing: 0.3 }}>
            {SLOT_LABELS[idx]}
          </span>
        )}
        {isFriend ? (
          <span title="Vous suivez ce joueur" style={{ display: 'inline-flex', borderRadius: '50%', padding: 1.5, background: th.accent }}>{avatar}</span>
        ) : avatar}
        <span title={fullName(p)} style={{
          maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontFamily: th.fontUI, fontSize: fs, fontWeight: 700, color: th.text,
          ...(asLink ? {
            textDecoration: 'underline', textDecorationStyle: 'dotted' as const,
            textDecorationThickness: 1, textUnderlineOffset: 3,
          } : null),
        }}>
          {displayName(p)}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', justifyContent: 'center' }}>
          <LevelChip level={p.level} size="xs" />
          {/* Ma place sur le terrain — sans ça, mon avatar est indiscernable des trois autres
              (l'anneau d'accent, lui, est déjà pris par « vous suivez ce joueur »). */}
          {viewerUserId && p.userId === viewerUserId && (
            <span style={{ fontSize: 9.5, fontWeight: 800, lineHeight: 1, padding: '3px 5px', borderRadius: 5, background: th.accent, color: th.onAccent, textTransform: 'uppercase', letterSpacing: 0.4, fontFamily: th.fontUI }}>vous</span>
          )}
          {p.isOrganizer && (
            <span style={{ fontSize: featured ? 10 : 9.5, fontWeight: featured ? 600 : 800, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.4, fontFamily: th.fontUI }}>orga</span>
          )}
        </span>
      </>
    );
    const cellStyle: React.CSSProperties = {
      position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: cellGap,
      width: '100%', boxSizing: 'border-box', minWidth: 0, minHeight: cellMinH, padding: cellPad,
      border: 'none', background: isSelected ? `${teamColor}1c` : featured ? 'var(--match-seat-bg, transparent)' : 'transparent', borderRadius: 12,
      outline: featured ? undefined : isSelected ? `2.5px solid ${teamColor}` : 'none',
      outlineOffset: featured ? undefined : -2.5,
      boxShadow: featured && isSelected ? `inset 0 0 0 2px ${teamColor}` : undefined,
      ...(featured ? { '--match-seat-hover': `${teamColor}0c` } as React.CSSProperties : {}),
    };
    if (!tappable) {
      // Destination unique et explicite : la fiche du joueur (niveau, bilan, et le bouton
      // « Envoyer un message » y vit). Un vrai lien, donc ouvrable dans un onglet.
      if (profileLinks && !isSelf(p)) {
        return (
          <Link href={`/joueurs/${encodeURIComponent(p.userId)}`} data-player-slot={SLOT_LABELS[idx]}
            aria-label={`Voir la fiche de ${displayName(p)}`}
            style={{ ...cellStyle, textDecoration: 'none', color: 'inherit', cursor: 'pointer', pointerEvents: 'auto' }}>
            {inner}
          </Link>
        );
      }
      return <div data-player-slot={SLOT_LABELS[idx]} style={cellStyle}>{inner}</div>;
    }
    return (
      <button type="button" data-player-slot={SLOT_LABELS[idx]} disabled={busy}
        aria-label={`Actions pour ${displayName(p)}`} onClick={() => setSelectedId(p.userId)}
        style={{ ...cellStyle, cursor: busy ? 'default' : 'pointer', font: 'inherit', pointerEvents: 'auto' }}>
        {inner}
      </button>
    );
  };

  const renderFree = (side: 1 | 2, slotIdx: number) => {
    const teamColor = SIDE_COLOR[side];
    const isTarget = !!activeTarget && activeTarget.team === side && (activeTarget.slot == null || activeTarget.slot === slotIdx);
    const base: React.CSSProperties = {
      position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: cellGap,
      width: '100%', boxSizing: 'border-box', minHeight: cellMinH, padding: cellPad, border: 'none', borderRadius: 12,
      background: isTarget ? `${teamColor}1c` : featured ? 'var(--match-seat-bg, transparent)' : 'transparent',
      outline: featured ? undefined : isTarget ? `2px dashed ${teamColor}` : 'none',
      outlineOffset: featured ? undefined : -4,
      boxShadow: featured && isTarget ? `inset 0 0 0 2px ${teamColor}` : undefined,
      ...(featured ? { '--match-seat-hover': `${teamColor}0c` } as React.CSSProperties : {}),
      fontFamily: th.fontUI,
    };
    const badge = showGD ? (
      <span aria-hidden="true" style={{ position: 'absolute', top: 6, [side === 1 ? 'left' : 'right']: 6, fontSize: 9, fontWeight: 800, lineHeight: 1, padding: '2px 5px', borderRadius: 5, background: `${teamColor}55`, color: inkOn(teamColor), letterSpacing: 0.3 }}>
        {SLOT_LABELS[slotIdx]}
      </span>
    ) : null;
    if (editable && onAddToTeam) {
      return (
        <button type="button" disabled={busy} data-target={isTarget || undefined} data-match-seat data-testid="empty-seat"
          aria-label={`Ajouter un joueur à l'équipe ${side}`}
          onClick={() => onAddToTeam(side, slotIdx)}
          style={{ ...base, cursor: busy ? 'default' : 'pointer', pointerEvents: 'auto' }}>
          {badge}
          <span aria-hidden="true" style={{ width: av, height: av, borderRadius: '50%', border: featured ? `1.5px solid ${teamColor}` : `1.5px dashed ${teamColor}`, background: featured ? `${teamColor}0a` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center', color: teamColor, fontSize: 17, lineHeight: 1 }}>+</span>
          <span style={{ fontSize: featured ? 12 : 11.5, fontWeight: 700, color: teamColor }}>Ajouter</span>
        </button>
      );
    }
    if (onJoinFree) {
      return (
        <button type="button" disabled={busy} data-match-seat data-testid="empty-seat"
          aria-label={`Rejoindre l'équipe ${side}`}
          onClick={() => onJoinFree(side, slotIdx)}
          style={{ ...base, cursor: busy ? 'default' : 'pointer', pointerEvents: 'auto' }}>
          {badge}
          <span aria-hidden="true" style={{ width: av, height: av, borderRadius: '50%', border: featured ? `1.5px solid ${teamColor}` : `1.5px dashed ${teamColor}`, background: featured ? `${teamColor}0a` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center', color: teamColor, fontSize: 17, lineHeight: 1 }}>+</span>
          <span style={{ fontSize: featured ? 12 : 11.5, fontWeight: 700, color: teamColor }}>Rejoindre</span>
        </button>
      );
    }
    return (
      <div data-match-seat data-testid="empty-seat" style={base}>
        {badge}
        <span aria-hidden="true" style={{ width: av, height: av, borderRadius: '50%', border: featured ? `1px solid ${th.lineStrong}` : `1.5px dashed ${th.lineStrong}` }} />
        <span style={{ fontSize: featured ? 12 : 11.5, color: featured ? th.textMute : th.textFaint }}>Place libre</span>
      </div>
    );
  };

  // Ordre de RENDU vertical d'une moitié, en emplacements logiques. L'équipe 2 est inversée :
  // face au filet, chaque joueur a sa gauche du côté opposé à celle de son vis-à-vis — le
  // joueur de gauche de l'équipe 2 joue donc dans la diagonale de celui de l'équipe 1.
  // ⚠️ Seule la POSITION à l'écran change : le slot 0 reste « G » et reste le slot 0 partout
  // ailleurs (badge, aria-label, `onAddToTeam`/`onJoinFree`, maps envoyées au serveur).
  const rowOrder = (side: 1 | 2): number[] => {
    const idx = layout[side].map((_, i) => i);
    return side === 2 ? idx.reverse() : idx;
  };

  const halfCol = (side: 1 | 2) => {
    const teamColor = SIDE_COLOR[side];
    // Dégradé léger orienté vers le filet (moitié 1 vers la droite, moitié 2 vers la gauche).
    const grad = featured ? `linear-gradient(${side === 1 ? 135 : 225}deg, ${teamColor}10, ${teamColor}26)` : side === 1
      ? `linear-gradient(160deg, ${teamColor}10, ${teamColor}26)`
      : `linear-gradient(200deg, ${teamColor}10, ${teamColor}26)`;
    return (
      <div style={{ flex: 1, minWidth: 0, background: grad, borderTop: `3px solid ${teamColor}`, display: 'flex', flexDirection: 'column' }}>
        {rowOrder(side).map((i, row) => {
          const p = layout[side][i];
          return (
            // Contenu épinglé en haut du quadrant (flex-start) + `cellMinH` égal sur toutes les
            // cellules → colonnes de hauteur identique, avatars et noms alignés d'une équipe à
            // l'autre, qu'un joueur ait une pastille niveau/orga et l'autre non.
            // ⚠️ Le liseré sépare deux rangées VISUELLES (`row`), pas deux slots logiques.
            <div key={p ? p.userId : `free-${side}-${i}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start' }}>
              {row > 0 && <div aria-hidden="true" style={{ height: 1, background: th.line, margin: '0 8px' }} />}
              {p ? renderPlayer(p, i) : renderFree(side, i)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={rootRef} className={featured ? 'pl-open-match-teams' : undefined} style={featured ? { '--match-focus': th.text } as React.CSSProperties : undefined}>
      {/* Libellés d'équipe au-dessus du terrain — omis en sm (compacité agenda) : les moitiés
          teintées + le badge VS communiquent déjà l'équipe, et les aria-label des cellules
          (« Ajouter un joueur à l'équipe N », « Rejoindre l'équipe N ») restent nommés. Le
          rail de découverte force cette rangée via `showTeamLabels` malgré la taille sm. */}
      {(!compact || showTeamLabels) && (
        <div style={{ display: 'flex', marginBottom: featured ? 8 : 6 }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: featured ? 6 : 8, height: featured ? 6 : 8, borderRadius: '50%', background: SIDE_COLOR[1], flexShrink: 0 }} />
            <span style={{ fontFamily: th.fontUI, fontWeight: featured ? 600 : 700, fontSize: featured ? 11 : 11.5, letterSpacing: featured ? 0.6 : 0.3, textTransform: 'uppercase', color: th.textMute }}>Équipe 1</span>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
            <span style={{ fontFamily: th.fontUI, fontWeight: featured ? 600 : 700, fontSize: featured ? 11 : 11.5, letterSpacing: featured ? 0.6 : 0.3, textTransform: 'uppercase', color: th.textMute }}>Équipe 2</span>
            <span style={{ width: featured ? 6 : 8, height: featured ? 6 : 8, borderRadius: '50%', background: SIDE_COLOR[2], flexShrink: 0 }} />
          </div>
        </div>
      )}
      {/* Terrain : moitiés teintées, filet pointillé, badge VS */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'stretch', borderRadius: featured ? 16 : 14, overflow: 'hidden', border: `1px solid ${th.lineStrong}` }}>
        {halfCol(1)}
        <div aria-hidden="true" style={{ width: 0, borderLeft: `${featured ? 1 : 2}px dashed ${th.lineStrong}` }} />
        {halfCol(2)}
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: featured ? 26 : 32, height: featured ? 26 : 32, borderRadius: '50%', background: th.surface, border: `1px solid ${th.lineStrong}`, boxShadow: featured ? 'none' : th.shadowSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, fontSize: featured ? 9 : 10, fontWeight: featured ? 700 : 800, color: th.textMute, letterSpacing: 0.5, pointerEvents: 'none' }}>VS</div>
      </div>
      {selected && (
        <PlayerActionSheet
          player={selected}
          playerName={displayName(selected)}
          slotLabel={showGD ? SLOT_LABELS[selectedSlot] : undefined}
          teamColor={SIDE_COLOR[selected.team]}
          team={selected.team}
          busy={busy}
          profileHref={canSeeProfile(selected) ? `/joueurs/${encodeURIComponent(selected.userId)}` : undefined}
          onMessage={canMessage(selected)
            ? () => { setSelectedId(null); onMessagePlayer!(selected.userId); }
            : undefined}
          switchSideLabel={canSwitchSide(selected) ? (selectedSlot === 0 ? 'droite' : 'gauche') : undefined}
          onSwitchSide={canSwitchSide(selected)
            ? () => { setSelectedId(null); onSwitchSide!(selectedSlot === 0 ? 1 : 0); }
            : undefined}
          canMove={canMove}
          canReplace={repAllowed(selected)}
          canRemove={remAllowed(selected)}
          onMove={() => { setSelectedId(null); onMove(selected); }}
          onReplace={() => { setSelectedId(null); onReplace!(selected); }}
          onRemove={() => { setSelectedId(null); onRemove!(selected); }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
