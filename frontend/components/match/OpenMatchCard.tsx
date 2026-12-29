'use client';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { OpenMatch, JoinTarget, PlayingSide } from '@/lib/api';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm } from '@/lib/chat/messages';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, blend } from '@/lib/theme/theme';
import { Btn, PlayingFlag } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { AddPlayerSheet } from '@/components/match/AddPlayerSheet';
import type { PlayerPillData } from '@/components/player/PlayerPills';
import { MatchTeams, MatchPlayerData } from '@/components/match/MatchTeams';
import { MatchBalanceHint } from '@/components/match/MatchBalanceHint';
import { playerLabel } from '@/lib/names';
import { rangeLabel } from '@/lib/level/levelMatch';
import { MatchShareButton } from '@/components/match/MatchShareButton';
import { matchShareUrl, matchShareText } from '@/lib/match/matchShare';
import { AgendaBillet } from '@/components/calendar/AgendaBillet';
import { durationLabel } from '@/lib/booking/duration';

function fmtHour(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}
function fmtDate(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
}

// Pastilles propres à cette vignette : les Chip des autres écrans gardent leur style.
function MatchCardChip({ children, tone = 'mute', onBand = false }: { children: ReactNode; tone?: 'mute' | 'line' | 'accent'; onBand?: boolean }) {
  const { th } = useTheme();
  const accented = tone === 'accent';
  const blueInk = th.mode === 'floodlit' ? '#bad6f7' : '#254f7e';
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', padding: '5px 9px', minHeight: 28,
      borderRadius: 8, fontFamily: th.fontUI, fontSize: 12, fontWeight: onBand ? 700 : 600, lineHeight: 1.25,
      whiteSpace: 'nowrap',
      color: onBand ? (accented ? blueInk : th.textMute) : accented ? th.text : th.textMute,
      background: onBand ? th.surface : accented ? blend(th.accent, th.surface, 0.12) : blend(th.text, th.surface, 0.035),
      border: `1px solid ${onBand ? ACCENTS.blue + '30' : accented ? blend(th.accent, th.surface, 0.28) : th.line}`,
    }}>{children}</span>
  );
}

export interface OpenMatchCardProps {
  match: OpenMatch;
  timezone: string;
  slug: string;
  token: string;
  busy: boolean;
  addingOpen: boolean;
  onJoin: (m: OpenMatch, target?: JoinTarget) => void;
  onLeave: (m: OpenMatch) => void;
  onRemovePlayer: (m: OpenMatch, p: PlayerPillData) => void;
  onSetTeams: (m: OpenMatch, teams: Record<string, 1 | 2>, slots?: Record<string, number>) => void;
  /** « Je change de côté » — offert à tout participant, organisateur compris. */
  onSwitchSide: (m: OpenMatch, slot: number) => void;
  onAddPlayer: (m: OpenMatch, memberId: string, team?: 1 | 2, slot?: number) => void;
  onReplacePlayer: (m: OpenMatch, oldPlayer: MatchPlayerData, memberId: string) => void;
  onToggleAdd: (m: OpenMatch) => void;
  onCancelAdd: () => void;
  onRecordResult: (m: OpenMatch) => void;
  canRecordResult: boolean;
  /** Le club fait-il du classement par niveau (Glicko) ? Désactivé → ni fourchette de
   *  niveau ni badge Classée/Amicale (un résultat n'y change jamais rien). */
  levelSystemEnabled: boolean;
  onOpenChat: (m: OpenMatch) => void;
  showSport?: boolean; // club multi-sport → chip sport près du terrain
  /** Visiteur non connecté : taper une place libre invite à s'inscrire ; actions membres masquées. */
  isAnonymous?: boolean;
  onAuthPrompt: (m: OpenMatch) => void;
  /** Ids des joueurs suivis (amis) du viewer : anneau d'accent + ligne de preuve sociale. */
  friendIds?: Set<string>;
  /** Additif (messagerie) : id du viewer — tap sur un AUTRE joueur du mini-terrain → messagerie. */
  viewerUserId?: string | null;
  /** Nom du club (même vignette « billet » qu'agenda : titre + club sur la même ligne). */
  clubName?: string;
  /** Niveau du viewer (padel) — sert la phrase d'équilibre de la place libre. */
  myLevel?: number | null;
  /** Côté déclaré du viewer — sert la mention « ton côté » de la phrase d'équilibre. */
  viewerSide?: PlayingSide | null;
}

// Carte d'une partie ouverte, sur la coquille AgendaBillet — même vignette que Mon agenda
// (bandeau horaire teinté + carte à ombre douce), spécifique au discovery : preuve sociale
// amis, mini-terrain en taille md, chat/résultat/partage.
// Extraite d'OpenMatches pour être réutilisée dans les sections (« Vos parties », « À votre niveau »…).
export function OpenMatchCard({
  match: m, timezone, slug, token, busy, addingOpen,
  onJoin, onLeave, onRemovePlayer, onSetTeams, onSwitchSide, onAddPlayer, onReplacePlayer, onToggleAdd, onCancelAdd, onRecordResult, canRecordResult,
  levelSystemEnabled, onOpenChat, showSport, isAnonymous = false, onAuthPrompt, friendIds, viewerUserId, clubName = '',
  myLevel = null, viewerSide = null,
}: OpenMatchCardProps) {
  const { th } = useTheme();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  // Messagerie 1-à-1 : widget ancré en desktop, page /me/messages en mobile.
  const message = (userId: string) => openDm(userId, { isDesktop, navigate: (h) => router.push(h) });
  // Cible de la recherche de joueur : ajouter à une équipe précise, ou remplacer un joueur.
  const [addMode, setAddMode] = useState<{ kind: 'add'; team: 1 | 2; slot?: number } | { kind: 'replace'; player: MatchPlayerData } | null>(null);
  const friendCount = m.players.filter((p) => friendIds?.has(p.userId)).length;
  const actionBtn: CSSProperties = {
    height: 44, fontSize: 14, fontWeight: 600, padding: '0 16px', borderRadius: 12,
    background: 'var(--match-action-bg, var(--match-action-rest))', color: th.text,
    boxShadow: `inset 0 0 0 1px ${th.line}`,
  };
  const actionVars = {
    '--match-action-rest': blend(th.surface2, th.surface, 0.6),
    '--match-action-hover': th.surface2,
    '--match-chat-rest': ACCENTS.blue,
    '--match-chat-hover': '#085cae',
    '--match-focus': th.text,
  } as CSSProperties;
  // Le mini-terrain est LE geste pour rejoindre : cellules libres cliquables pour un viewer
  // non-inscrit, sur une partie à venir et non complète (l'anonyme est renvoyé vers l'invite).
  const joinable = !m.viewerIsOrganizer && !m.viewerIsParticipant && !m.full
    && new Date(m.startTime).getTime() > Date.now();
  // « Je suis déjà dedans » — marqué à TROIS distances de lecture, parce que dans une grille
  // de cartes blanches identiques rien ne le disait avant de descendre jusqu'au bouton
  // « Quitter » : anneau d'accent (échelle page), fanion plein dans le bandeau (échelle
  // carte), pastille « vous » sur ma place du mini-terrain (échelle terrain, cf. MatchTeams).
  const joined = m.viewerIsParticipant || m.viewerIsOrganizer;
  // Une partie DÉJÀ JOUÉE reste consultable — le lien partagé et la notification de chat y
  // mènent, et c'est là qu'on saisit le résultat — mais ce n'est plus une offre : ni places à
  // prendre, ni composition à retoucher, ni départ à négocier. Le serveur refusait déjà
  // (`MATCH_IN_PAST`) ; c'est l'écran qui promettait « 2 places » le lendemain de la partie.
  const ended = new Date(m.endTime).getTime() <= Date.now();
  const durationMin = Math.round((new Date(m.endTime).getTime() - new Date(m.startTime).getTime()) / 60000);
  return (
    // id ciblable + borderRadius (même rayon que la carte) : après avoir rejoint/quitté, la
    // liste (OpenMatches) fait pulser cette carte — anneau box-shadow posé sur ce wrapper,
    // DEHORS, distinct de l'anneau permanent « vous jouez » qui vit dans le billet.
    <div id={`open-match-${m.id}`} style={{ borderRadius: 20, minWidth: 0 }}>
      <AgendaBillet
        appearance="featured"
        accent={th.accent}
        ring={joined ? th.accent : null}
        kindIcon="calendar"
        kindLabel="Partie ouverte"
        timeLabel={`${fmtHour(m.startTime, timezone)}–${fmtHour(m.endTime, timezone)}`}
        dayLabel={`${fmtDate(m.startTime, timezone)} · ${durationLabel(durationMin)}`}
        status={
          // Le fanion passe AVANT les places restantes et peut passer à la ligne avec elles
          // (flexWrap) : sur une carte étroite il ne pousse jamais le statut sur l'horaire.
          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 6 }}>
            {joined && <PlayingFlag>{m.viewerIsOrganizer ? 'Vous organisez' : 'Vous jouez'}</PlayingFlag>}
            {ended
              ? <MatchCardChip onBand tone="mute">Terminée</MatchCardChip>
              : <MatchCardChip onBand tone={m.full ? 'mute' : 'accent'}>{m.full ? 'Complet' : `${m.spotsLeft} place${m.spotsLeft > 1 ? 's' : ''}`}</MatchCardChip>}
          </span>
        }
        title={m.resourceName}
        clubLabel={clubName}
        chips={
          <>
            {showSport && m.sport && <MatchCardChip tone="line">{m.sport.name}</MatchCardChip>}
            {levelSystemEnabled && (m.targetLevelMin != null || m.targetLevelMax != null) && (
              <MatchCardChip tone="line">{rangeLabel(m.targetLevelMin ?? null, m.targetLevelMax ?? null)}</MatchCardChip>
            )}
            {m.gender === 'WOMEN' && <MatchCardChip tone="line">Féminine</MatchCardChip>}
            {m.gender === 'MIXED' && <MatchCardChip tone="line">Mixte</MatchCardChip>}
            {/* Preuve sociale « favoris » : minWidth:0 + ellipsis → sur une carte étroite la
                ligne se tronque au lieu de pousser la pastille de type ou de faire déborder. */}
            {friendCount > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.accentInk }}>
                <Icon name="users" size={14} color={th.accentInk} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {friendCount === 1 ? '1 de vos favoris joue ici' : `${friendCount} de vos favoris jouent ici`}
                </span>
              </span>
            )}
            {levelSystemEnabled && (
              <span style={{ marginLeft: 'auto', flexShrink: 0 }}>
                {m.competitive === false
                  ? <MatchCardChip tone="line">Amicale</MatchCardChip>
                  : <MatchCardChip tone="accent">Classée</MatchCardChip>}
              </span>
            )}
          </>
        }
      >
      <div style={{ marginTop: 16 }}>
      <MatchTeams
        appearance="featured"
        players={m.players.map((p) => ({
          userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
          avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, level: p.level,
          team: (p.team ?? 1) as 1 | 2,
          slot: p.slot,
          playingSide: p.playingSide,
        }))}
        capacity={m.maxPlayers}
        friendIds={friendIds}
        busy={busy}
        editable={m.viewerIsOrganizer && !ended}
        onSetTeams={(teams, slots) => onSetTeams(m, teams, slots)}
        onSwitchSide={joined && !ended && !isAnonymous ? ((slot) => onSwitchSide(m, slot)) : undefined}
        onRemove={(p) => onRemovePlayer(m, { userId: p.userId, firstName: p.firstName, lastName: p.lastName, isOrganizer: p.isOrganizer })}
        canRemove={(p) => m.viewerIsOrganizer && !p.isOrganizer}
        onReplace={m.viewerIsOrganizer ? ((p) => { setAddMode({ kind: 'replace', player: p }); if (!addingOpen) onToggleAdd(m); }) : undefined}
        canReplace={(p) => m.viewerIsOrganizer && !p.isOrganizer}
        onAddToTeam={m.viewerIsOrganizer ? ((team, slot) => { setAddMode({ kind: 'add', team, slot }); if (!addingOpen) onToggleAdd(m); }) : undefined}
        onJoinFree={joinable ? ((team, slot) => (isAnonymous ? onAuthPrompt(m) : onJoin(m, { team, slot }))) : undefined}
        activeTarget={addingOpen && addMode?.kind === 'add' ? { team: addMode.team, slot: addMode.slot } : null}
        profileLinks={!isAnonymous}
        onMessagePlayer={!isAnonymous ? message : undefined}
        viewerUserId={viewerUserId ?? undefined}
      />
      {joinable && !isAnonymous && (
        <MatchBalanceHint
          players={m.players.map((p) => ({ team: (p.team ?? 1) as 1 | 2, slot: p.slot, level: p.level?.level ?? null, isProvisional: p.level?.isProvisional }))}
          capacity={m.maxPlayers}
          viewerLevel={myLevel}
          viewerSide={viewerSide}
          levelSystemEnabled={levelSystemEnabled}
        />
      )}
      </div>

      {/* Barre d'actions : secondaires (Discuter / résultat) à gauche, action principale à droite.
          « Discuter » est ouvert à tous : l'anonyme est renvoyé vers l'invite à s'inscrire. */}
      <div className="pl-open-match-actions" style={{ ...actionVars, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 16, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <Btn variant="surface" style={{ ...actionBtn, background: 'var(--match-chat-bg, var(--match-chat-rest))', color: '#ffffff', boxShadow: 'none' }} onClick={() => (isAnonymous ? onAuthPrompt(m) : onOpenChat(m))}>
            Discuter
          </Btn>
          {!isAnonymous && m.messageCount > 0 && (
            <span
              aria-label={m.unreadCount > 0 ? `${m.unreadCount} non lus` : `${m.messageCount} message${m.messageCount > 1 ? 's' : ''}`}
              style={{
                position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9,
                background: m.unreadCount > 0 ? th.danger : th.surface2,
                color: m.unreadCount > 0 ? '#fff' : th.textMute,
                fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI,
                boxShadow: m.unreadCount > 0 ? 'none' : `inset 0 0 0 1px ${th.line}`,
              }}
            >
              {m.messageCount > 99 ? '99+' : m.messageCount}
            </span>
          )}
        </span>
        {canRecordResult && ended && m.players.length === 4 && (
          <Btn variant="surface" style={actionBtn} disabled={busy} onClick={() => onRecordResult(m)}>Saisir le résultat</Btn>
        )}
        <MatchShareButton
          compact
          style={actionBtn}
          title={`Partie ouverte · ${m.resourceName}`}
          text={matchShareText(m, clubName || null, timezone)}
          url={typeof window !== 'undefined' ? matchShareUrl(window.location.origin, m) : `/parties/${m.id}`}
        />
        {/* Plus de pastille « Vous organisez » ici : le fanion du bandeau le dit déjà, en haut
            de carte et en couleur pleine. Ne reste que l'ACTION du participant. */}
        {/* Une partie jouée ne se quitte plus (l'agenda l'interdit déjà côté titulaire) : le
            geste n'aurait ni sens ni effet, et il ferait croire à un remboursement possible. */}
        {!m.viewerIsOrganizer && m.viewerIsParticipant && !ended && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center' }}>
            <Btn variant="surface" style={actionBtn} disabled={busy} onClick={() => onLeave(m)}>Quitter</Btn>
          </span>
        )}
      </div>
      </AgendaBillet>
      {m.viewerIsOrganizer && addingOpen && addMode && (
        <AddPlayerSheet
          slug={slug} token={token}
          team={addMode.kind === 'add' ? addMode.team : addMode.player.team}
          slot={addMode.kind === 'add' ? addMode.slot : undefined}
          replaceName={addMode.kind === 'replace' ? playerLabel(addMode.player) : undefined}
          excludeIds={m.players.map((p) => p.userId)}
          busy={busy}
          onPick={(member) => {
            if (addMode.kind === 'replace') onReplacePlayer(m, addMode.player, member.id);
            else onAddPlayer(m, member.id, addMode.team, addMode.slot);
            setAddMode(null); onCancelAdd();
          }}
          onClose={() => { setAddMode(null); onCancelAdd(); }}
        />
      )}
    </div>
  );
}
