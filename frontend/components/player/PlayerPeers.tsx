'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import type { PlayerPeerStat } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { playerLabel } from '@/lib/names';
import { PlayerLink } from '@/components/player/PlayerLink';

/**
 * Avec qui il joue, contre qui il joue. Deux colonnes symétriques.
 *
 * ⚠️ **Le bilan affiché est toujours celui du SUJET de la fiche**, jamais celui du pair :
 * « 3 V ensemble » côté partenaire, « 3 V contre lui » côté adversaire. Les deux viennent du
 * même champ `wins` (cf. PeerStat côté serveur) — c'est le libellé qui porte la différence,
 * et l'inverser ferait dire au bloc le contraire de la vérité sans qu'aucun test de type
 * ne s'en aperçoive.
 *
 * ⚠️ Les noms sont des liens : une fiche joueur doit mener aux autres fiches, sinon chaque
 * profil est un cul-de-sac (même raison que les noms cliquables de l'historique).
 *
 * ⚠️ **`self` bascule les quatre TITRES**, pour mon propre onglet Niveau — et eux seuls : le
 * suffixe « contre lui » désigne le PAIR de la ligne, pas le sujet, donc il reste juste dans
 * les deux sens (« 3 V contre lui » = le sujet a battu ce joueur 3 fois, que le sujet soit moi
 * ou un autre). Le passer à « contre moi » inverserait le sens de la ligne.
 */
export function PlayerPeers({ partners, opponents, nemesis, favouriteOpponent, self = false }: {
  partners: PlayerPeerStat[];
  opponents: PlayerPeerStat[];
  /** Rivalités tranchées — absentes tant qu'aucune ne l'est franchement. */
  nemesis?: PlayerPeerStat | null;
  favouriteOpponent?: PlayerPeerStat | null;
  /** Le sujet est le lecteur (« Mes partenaires », « contre moi »). */
  self?: boolean;
}) {
  const { th } = useTheme();
  if (partners.length === 0 && opponents.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(228px, 1fr))', gap: 18 }}>
        <PeerColumn title={self ? 'Mes partenaires' : 'Ses partenaires'} peers={partners} suffix="ensemble" tint={ACCENTS.emerald} />
        <PeerColumn title={self ? 'Mes adversaires' : 'Ses adversaires'} peers={opponents} suffix="contre lui" tint={ACCENTS.blue} />
      </div>
      {(nemesis || favouriteOpponent) && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(228px, 1fr))', gap: 12,
          borderTop: `1px solid ${th.line}`, paddingTop: 14,
        }}>
          {/* Libellés du registre sportif français, tranchés par Emil le 2026-08-10.
              Historique, pour ne pas refaire le tour : « Sa bête noire » / « Son client »
              d'abord (écartés — registre abandonné), puis « Bilan le plus
              difficile » / « le plus favorable » (neutres, écartés à leur tour comme trop
              plats). ⚠️ **Ne pas les re-neutraliser** : l'objection « ça étiquette un tiers,
              qui a lui aussi une fiche » a été posée et écartée en connaissance de cause.
              La paire doit rester SYMÉTRIQUE — un seul des deux côtés imagé donnerait
              l'impression que seul le mauvais bilan mérite un nom. */}
          {nemesis && <Rivalry label={self ? 'Mon bourreau' : 'Son bourreau'} peer={nemesis} tint={ACCENTS.coral} />}
          {favouriteOpponent && <Rivalry label={self ? 'Ma victime' : 'Sa victime'} peer={favouriteOpponent} tint={ACCENTS.emerald} />}
        </div>
      )}
    </div>
  );
}

/**
 * Une rivalité tranchée. Le bilan est dit du point de vue du SUJET (« 1 V · 3 D »), comme
 * partout ailleurs sur la fiche.
 *
 * ⚠️ Ce n'est pas un doublon des colonnes ci-dessus : celles-ci classent par FRÉQUENCE, celle-ci
 * par RÉSULTAT. Le même joueur peut figurer dans les deux, ou dans une seule — un adversaire
 * jamais battu mais croisé trois fois n'apparaît que là.
 */
function Rivalry({ label, peer, tint }: { label: string; peer: PlayerPeerStat; tint: string }) {
  const { th } = useTheme();
  const losses = peer.played - peer.wins;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <Avatar firstName={peer.firstName} lastName={peer.lastName} avatarUrl={null} size={34} color={colorForSeed(peer.userId)} />
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.3, textTransform: 'uppercase', color: tint }}>
          {label}
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          <PlayerLink userId={peer.userId}>{playerLabel(peer)}</PlayerLink>
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
          {peer.wins} V · {losses} D en {peer.played} match{peer.played > 1 ? 's' : ''}
        </span>
      </span>
    </div>
  );
}

function PeerColumn({ title, peers, suffix, tint }: {
  title: string; peers: PlayerPeerStat[]; suffix: string; tint: string;
}) {
  const { th } = useTheme();
  if (peers.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
        <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: tint }} />
        {title}
      </span>
      {peers.map((p) => (
        <div key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={null} size={30} color={colorForSeed(p.userId)} />
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <PlayerLink userId={p.userId}>{playerLabel(p)}</PlayerLink>
            </span>
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
              {p.played} match{p.played > 1 ? 's' : ''} · {p.wins} V {suffix}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
