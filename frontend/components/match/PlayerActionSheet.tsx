'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { LevelChip } from '@/components/player/LevelChip';
import { colorForSeed } from '@/lib/theme/playerColors';
import { SheetShell } from '@/components/ui/SheetShell';
import { playingSideAndHandLabel } from '@/lib/playingSide';
import type { MatchPlayerData } from '@/components/match/MatchTeams';

// LA feuille d'un joueur, ouverte au tap sur sa cellule du mini-terrain — pour TOUT le monde,
// plus seulement l'organisateur. Elle nomme ses destinations en toutes lettres (« Voir son
// profil » = niveau + stats, « Envoyer un message » = conversation) au lieu de router en
// silence vers l'une ou l'autre selon la surface, ce que rien à l'écran n'annonçait.
// Les gestes d'organisation (déplacer / remplacer / retirer) restent en dessous, inchangés.
export function PlayerActionSheet({
  player,
  playerName,
  slotLabel,
  teamColor,
  team,
  busy = false,
  canMove,
  canReplace,
  canRemove,
  profileHref,
  onMessage,
  switchSideLabel,
  onSwitchSide,
  onMove,
  onReplace,
  onRemove,
  onClose,
}: {
  player: MatchPlayerData;
  playerName: string;
  slotLabel?: string;
  teamColor: string;
  team: 1 | 2;
  busy?: boolean;
  canMove: boolean;
  canReplace: boolean;
  canRemove: boolean;
  /** Fiche publique du joueur. Absent (ex. sa propre cellule) ⇒ rangée masquée. */
  profileHref?: string;
  /** Ouvre la conversation avec ce joueur. Absent ⇒ rangée masquée. */
  onMessage?: () => void;
  /** « Je change de côté » : libellé de la DESTINATION (« gauche »/« droite »), absent ⇒ rangée
   *  masquée. Réservé à SA PROPRE cellule — on ne déplace pas quelqu'un d'autre depuis sa feuille. */
  switchSideLabel?: string;
  onSwitchSide?: () => void;
  onMove: () => void;
  onReplace: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const other = team === 1 ? 2 : 1;
  const sideLabel = playingSideAndHandLabel(player.playingSide ?? null, null);
  const row: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    textAlign: 'left',
    border: 'none',
    background: 'transparent',
    borderRadius: 11,
    padding: '12px 10px',
    fontFamily: th.fontUI,
    fontSize: 14.5,
    fontWeight: 600,
    color: th.text,
    cursor: busy ? 'default' : 'pointer',
  };

  return (
    <SheetShell onClose={onClose} label={`Actions pour ${playerName}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 4px 8px' }}>
        <Avatar
          firstName={player.firstName}
          lastName={player.lastName}
          avatarUrl={player.avatarUrl ?? null}
          size={30}
          color={colorForSeed(player.userId)}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 800, color: th.text }}>
            {playerName}
          </span>
          {/* Côté déclaré au profil : c'est ici, et nulle part ailleurs, qu'on peut savoir qui
              tient à quelle place avant d'arbitrer un échange. `playingSideAndHandLabel` rend
              `null` quand rien n'est déclaré — jamais de phrase sur une donnée absente. */}
          {sideLabel && (
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>{sideLabel}</span>
          )}
        </div>
        <LevelChip level={player.level} size="xs" />
        <span
          style={{
            marginLeft: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            background: `${teamColor}22`,
            borderRadius: 999,
            padding: '3px 10px',
            fontFamily: th.fontUI,
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: 0.3,
            color: th.text,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: teamColor,
              flexShrink: 0,
            }}
          />
          {`ÉQ. ${team}${slotLabel ? ` · ${slotLabel}` : ''}`}
        </span>
      </div>
      <div aria-hidden="true" style={{ height: 1, background: th.line, marginBottom: 4 }} />
      {profileHref && (
        <Link
          href={profileHref}
          style={{ ...row, textDecoration: 'none', cursor: 'pointer' }}
          onMouseEnter={(e) => { e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          <Icon name="user" size={17} color={th.textMute} />
          Voir son profil
        </Link>
      )}
      {onMessage && (
        <button
          type="button"
          disabled={busy}
          style={row}
          onClick={onMessage}
          onMouseEnter={(e) => { if (!busy) e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          <Icon name="chat" size={17} color={th.textMute} />
          Envoyer un message
        </button>
      )}
      {/* Séparateur entre les gestes « joueur » et les gestes d'organisation, seulement quand
          les deux familles sont présentes (sinon un trait flotterait sous l'identité). */}
      {(profileHref || onMessage) && (canMove || canReplace || canRemove || !!onSwitchSide) && (
        <div aria-hidden="true" style={{ height: 1, background: th.line, margin: '4px 10px' }} />
      )}
      {onSwitchSide && switchSideLabel && (
        <button
          type="button"
          disabled={busy}
          style={row}
          onClick={onSwitchSide}
          onMouseEnter={(e) => { if (!busy) e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          {/* ⚠️ Pas la flèche d'`arrowR` : elle est déjà celle de « Passer dans l'équipe N », juste
              en dessous — deux rangées voisines au même glyphe pour deux gestes différents. La
              double flèche d'échange dit le mouvement latéral, le libellé dit la destination. */}
          <Icon name="repeat" size={17} color={th.textMute} />
          {`Passer à ${switchSideLabel}`}
        </button>
      )}
      {canMove && (
        <button
          type="button"
          disabled={busy}
          style={row}
          onClick={onMove}
          onMouseEnter={(e) => { if (!busy) e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          <span style={{ display: 'inline-flex', transform: team === 2 ? 'scaleX(-1)' : undefined }}>
            <Icon name="arrowR" size={17} color={th.textMute} />
          </span>
          {`Passer dans l'équipe ${other}`}
        </button>
      )}
      {canReplace && (
        <button
          type="button"
          disabled={busy}
          style={row}
          onClick={onReplace}
          onMouseEnter={(e) => { if (!busy) e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          <Icon name="search" size={16} color={th.textMute} />
          Remplacer par un autre joueur
        </button>
      )}
      {canRemove && (
        <button
          type="button"
          disabled={busy}
          style={{ ...row, color: ACCENTS.coral }}
          onClick={onRemove}
          onMouseEnter={(e) => { if (!busy) e.currentTarget.style.background = th.surface2; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        >
          <Icon name="x" size={17} color={ACCENTS.coral} />
          Retirer de la partie
        </button>
      )}
      <button
        type="button"
        style={{ ...row, justifyContent: 'center', color: th.textMute }}
        onClick={onClose}
        onMouseEnter={(e) => { e.currentTarget.style.background = th.surface2; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
      >
        Annuler
      </button>
    </SheetShell>
  );
}
