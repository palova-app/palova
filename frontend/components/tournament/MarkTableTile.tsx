'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';
import { presenceLabel, teamState } from '@/lib/tournament/markTable';
import { PresencePip, teamColor } from './PresencePip';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import type { MarkTableRegistration, MarkTableSide } from '@/lib/api';

/**
 * Une tuile binôme de la grille. Tap sur une ligne = pointage (cycle).
 *
 * Le liseré vertical gauche porte l'état du BINÔME (`teamState`) : c'est la seule chose que le
 * J/A lit à distance, debout derrière sa table — un mur de liserés verts = rien à faire, un
 * liseré coral = ce binôme demande une action. Sur un binôme en attente, ce même liseré
 * s'élargit et porte son rang réel dans la file (la seule numérotation vraie de l'écran :
 * numéroter les binômes du tableau serait une décoration, l'ordre d'inscription n'est pas un
 * classement).
 *
 * Purement présentationnelle : ni état ni réseau — le parent possède la vue et les actions.
 * `onOpenMenu` ne fait qu'annoncer un tap sur « ⋮ » ; le vrai menu contextuel
 * (forfait/appeler/promouvoir) et sa confirmation vivent dans l'orchestrateur.
 */
export function MarkTableTile({
  reg, onTapPlayer, onOpenMenu, onOpenPairMenu,
}: {
  reg: MarkTableRegistration;
  onTapPlayer: (regId: string, side: MarkTableSide) => void;
  onOpenMenu: (regId: string, side: MarkTableSide) => void;
  /** Gestes qui portent sur le BINÔME entier (promouvoir, retirer), pas sur un joueur. */
  onOpenPairMenu: (regId: string) => void;
}) {
  const { th } = useTheme();
  const state = teamState(reg);
  const spine = teamColor(state, th);
  const waiting = state === 'WAITING';

  const row = (player: MarkTableRegistration['captain'], side: MarkTableSide, last: boolean) => {
    const name = `${player.firstName} ${player.lastName}`;

    return (
      <div key={side} style={{
        display: 'flex', alignItems: 'center',
        borderBottom: last ? 'none' : `1px solid ${th.line}`,
      }}>
        <button type="button" className="mt-row"
          onClick={() => onTapPlayer(reg.id, side)}
          aria-label={`${name} — ${presenceLabel(player.presence)}`}
          style={{
            display: 'flex', alignItems: 'center', gap: 9, flex: 1, minWidth: 0, textAlign: 'left',
            border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 9,
            padding: '8px 4px 8px 8px', minHeight: 48, fontFamily: th.fontUI, boxSizing: 'border-box',
          }}>
          <PresencePip presence={player.presence} />
          <Avatar firstName={player.firstName} lastName={player.lastName} avatarUrl={player.avatarUrl}
            size={28} color={colorForSeed(player.userId)} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{
              display: 'block', fontSize: 14, fontWeight: 700, lineHeight: 1.25,
              color: player.presence === 'ABSENT' ? th.danger : th.text,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              textDecoration: player.presence === 'ABSENT' ? 'line-through' : 'none',
              textDecorationThickness: '1.5px',
            }}>{name}</span>
            {/* Le J/A contrôle les licences à la table : la donnée est déjà dans le payload,
                elle doit être lisible sans ouvrir un menu. */}
            {player.membershipNo && (
              <span style={{ display: 'block', fontFamily: th.fontMono, fontSize: 10.5, color: th.textMute, marginTop: 1 }}>
                {player.membershipNo}
              </span>
            )}
          </span>
        </button>
        <button type="button" className="mt-icon-btn" aria-label={`Options pour ${name}`}
          onClick={() => onOpenMenu(reg.id, side)}
          style={{
            flexShrink: 0, width: 44, height: 44, borderRadius: 10, border: 'none',
            background: 'transparent', cursor: 'pointer', color: th.textFaint, fontSize: 15,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
            WebkitTapHighlightColor: 'transparent',
          }}>
          ⋮
        </button>
      </div>
    );
  };

  return (
    <div style={{
      display: 'flex', background: th.surface, borderRadius: 14, overflow: 'hidden',
      boxShadow: `inset 0 0 0 1px ${th.line}, 0 1px 2px rgba(24,21,14,0.05)`,
    }}>
      {/* Le liseré d'état EST la poignée du binôme : il porte déjà la couleur de la paire, on lui
          donne les gestes qui portent sur la paire (promouvoir, retirer). Un troisième « ⋮ » posé
          à côté des deux ⋮ joueurs aurait été illisible, et l'ouvrir depuis un joueur obligeait à
          passer par une personne pour agir sur l'équipe.
          inkOn et pas '#fff' : le violet de la liste d'attente est un violet CLAIR — du blanc
          dessus tombe à ~1.9:1, illisible. inkOn choisit l'encre qui tient sur ce fond. */}
      <button type="button" onClick={() => onOpenPairMenu(reg.id)}
        aria-label={`Options du binôme ${reg.captain.firstName} ${reg.captain.lastName} & ${reg.partner.firstName} ${reg.partner.lastName}`}
        style={{
          flexShrink: 0, width: waiting ? 26 : 20, border: 'none', padding: 0, cursor: 'pointer',
          background: spine, color: inkOn(ACCENTS.violet),
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
          fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, lineHeight: 1,
          transition: 'background .2s ease', WebkitTapHighlightColor: 'transparent',
        }}>
        {waiting && <span>{reg.waitlistPosition}</span>}
        <span aria-hidden="true" style={{ fontSize: 13, opacity: 0.75 }}>⋮</span>
      </button>
      <div style={{ flex: 1, minWidth: 0, padding: '2px 0' }}>
        {row(reg.captain, 'CAPTAIN', false)}
        {row(reg.partner, 'PARTNER', true)}
      </div>
    </div>
  );
}
