'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { LeaderboardEntry } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { playerLabel } from '@/lib/names';
import { PlayerLink } from '@/components/player/PlayerLink';

/**
 * L'échelle du club : tous les joueurs classés posés sur l'axe des niveaux, et la bande
 * « à ta portée » autour du lecteur.
 *
 * ⚠️ **Ce n'est pas une décoration du classement, c'est sa reformulation.** Une liste de 1 à N
 * répond à « qui est le meilleur ? » — une question à laquelle le niveau Palova ne prétend pas
 * répondre (c'est une estimation d'habileté, pas un score gagné), et qui n'aide personne à
 * décider quoi que ce soit. La question d'un joueur est « avec QUI puis-je jouer un match
 * serré ? ». L'échelle la montre d'un coup d'œil : la forme du club, ma place dedans, et les
 * gens de ma bande.
 *
 * ⚠️ **La bande vaut ±`REACH`, pas un palier.** Les paliers (Débutant/Élémentaire/…) sont des
 * tranches fixes : deux joueurs séparés de 0,2 peuvent y tomber de part et d'autre d'une
 * frontière et paraître incompatibles, alors qu'ils font le match le plus serré du club.
 * La proximité se mesure en écart de niveau, jamais en étiquette.
 *
 * ⚠️ **Axe borné au club, pas à 0-8.** Un club dont tout le monde vit entre 3 et 5,5 verrait
 * son échelle écrasée au tiers central, avec deux moitiés vides — on ne lirait plus rien.
 * L'axe s'ouvre d'une demi-graduation de chaque côté pour que les extrêmes ne collent pas au
 * bord. Sous un seul joueur classé, il n'y a pas d'échelle : le composant se tait.
 */

/** Demi-largeur de la bande « à ta portée », en niveaux. */
export const REACH = 0.5;

/** Empilement : deux joueurs à moins de ce delta partagent une colonne (avatars en pile). */
const CLUSTER = 0.25;

/**
 * Gabarit d'une pile. ⚠️ **La hauteur du bloc est DÉDUITE de la plus haute colonne, jamais
 * devinée** : elle valait 118 px en dur, taillée pour 3 avatars — au premier club où cinq
 * joueurs partagent un niveau, la pile sortait par le haut et passait par-dessus le bord de la
 * carte. Un nombre fixe ne peut pas borner un contenu dont on ne connaît pas la taille.
 */
const AVATAR = 26;
const AVATAR_ME = 30;
const PILE_GAP = 3;
/** Le repère « vous », au sommet de sa colonne. */
const LABEL_H = 14;
/** Sous les piles : l'axe, ses graduations et leurs chiffres. */
const AXIS_ROOM = 32;
/** L'anneau du lecteur ne doit pas raser le bord du bloc. */
const TOP_ROOM = 4;
/**
 * Au-delà, la pile se replie sur une pastille « +N ». ⚠️ Une colonne ne doit pas devenir une
 * tour : dans un club où 40 membres vivent autour de 4,5, la hauteur déduite serait juste mais
 * illisible — c'est la FORME du club qu'on lit ici, pas un trombinoscope.
 */
const MAX_PILE = 6;

/**
 * Ce qu'une colonne montre, et la hauteur que ça prend. Pur — c'est lui qui borne le bloc.
 * ⚠️ Le lecteur n'est JAMAIS replié dans la pastille : sa place est le seul repère personnel
 * de l'échelle.
 */
export function pileLayout(col: LeaderboardEntry[], viewerUserId: string | null) {
  const meIndex = col.findIndex((e) => e.userId === viewerUserId);
  const shown = meIndex >= MAX_PILE
    ? [...col.slice(0, MAX_PILE - 1), col[meIndex]]
    : col.slice(0, MAX_PILE);
  const hidden = col.length - shown.length;
  const hasMe = meIndex >= 0;
  const height =
    shown.reduce((s, e) => s + (e.userId === viewerUserId ? AVATAR_ME : AVATAR), 0)
    + Math.max(0, shown.length - 1) * PILE_GAP
    + (hidden > 0 ? AVATAR + PILE_GAP : 0)
    + (hasMe ? PILE_GAP + LABEL_H : 0);
  return { shown, hidden, hasMe, height };
}

export function LevelScale({ entries, viewerUserId }: {
  entries: LeaderboardEntry[];
  viewerUserId: string | null;
}) {
  const { th } = useTheme();
  if (entries.length < 2) return null;

  const levels = entries.map((e) => e.level);
  const lo = Math.max(0, Math.floor(Math.min(...levels) * 2) / 2 - 0.5);
  const hi = Math.min(8, Math.ceil(Math.max(...levels) * 2) / 2 + 0.5);
  const span = hi - lo || 1;
  const pct = (lv: number) => ((lv - lo) / span) * 100;

  const me = viewerUserId ? entries.find((e) => e.userId === viewerUserId) ?? null : null;
  const reachable = me ? entries.filter((e) => e.userId !== me.userId && Math.abs(e.level - me.level) <= REACH) : [];

  // Colonnes : joueurs proches regroupés, du plus faible au plus fort. Une colonne porte la
  // moyenne de ses occupants — c'est elle qui est posée sur l'axe.
  const sorted = entries.slice().sort((a, b) => a.level - b.level);
  const columns: LeaderboardEntry[][] = [];
  for (const e of sorted) {
    const last = columns[columns.length - 1];
    if (last && e.level - last[last.length - 1].level <= CLUSTER) last.push(e);
    else columns.push([e]);
  }

  const tickLevels: number[] = [];
  for (let v = Math.ceil(lo); v <= Math.floor(hi); v++) tickLevels.push(v);

  const piles = columns.map((col) => pileLayout(col, viewerUserId));
  const trackHeight = AXIS_ROOM + TOP_ROOM + Math.max(...piles.map((p) => p.height));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
          L’échelle du club
        </span>
        {me && (
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
            {reachable.length > 0
              ? <>Vous êtes à <strong style={{ color: th.text }}>{me.level.toFixed(1)}</strong> — <strong style={{ color: th.text }}>{reachable.length} joueur{reachable.length > 1 ? 's' : ''}</strong> à votre portée</>
              : <>Vous êtes à <strong style={{ color: th.text }}>{me.level.toFixed(1)}</strong> — personne à moins de {REACH.toFixed(1)} pour l’instant</>}
          </span>
        )}
      </div>

      {/* Hauteur réservée : les piles montent depuis l'axe, donc le bloc vaut la plus haute
          d'entre elles — mesurée, pas supposée (cf. le gabarit plus haut). */}
      <div style={{ position: 'relative', height: trackHeight, marginTop: 4 }}>
        {/* Bande « à ta portée » — posée SOUS les avatars, jamais par-dessus.
            ⚠️ Pas de cadre arrondi : encadrée, elle se lisait comme un panneau sélectionné, un
            objet d'interface qu'on croit pouvoir fermer. Ce n'est pas une boîte, c'est une
            ZONE de l'axe : deux montants verticaux qui descendent sur la ligne, et un lavis
            entre eux. Elle s'arrête net sur l'axe, comme une plage de graduation. */}
        {me && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute', top: 8, bottom: 27,
              left: `${Math.max(0, pct(me.level - REACH))}%`,
              right: `${Math.max(0, 100 - pct(me.level + REACH))}%`,
              background: `linear-gradient(${th.accent}00, ${th.accent}1c)`,
              borderLeft: `1px dashed ${th.accent}55`, borderRight: `1px dashed ${th.accent}55`,
            }}
          />
        )}

        {/* Axe + graduations */}
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 26, height: 2, background: th.line, borderRadius: 2 }} />
        {tickLevels.map((v) => (
          <div key={v} aria-hidden="true" style={{ position: 'absolute', left: `${pct(v)}%`, bottom: 0, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 1, height: 6, background: th.lineStrong }} />
            <span style={{ fontFamily: th.fontUI, fontSize: 11, color: th.textFaint, fontVariantNumeric: 'tabular-nums' }}>{v}</span>
          </div>
        ))}

        {/* Colonnes de joueurs : la pile pousse vers le HAUT depuis l'axe. */}
        {piles.map((pile, i) => {
          const col = columns[i];
          const at = col.reduce((s, e) => s + e.level, 0) / col.length;
          return (
            <div
              key={col[0].userId}
              style={{
                position: 'absolute', left: `${pct(at)}%`, bottom: AXIS_ROOM, transform: 'translateX(-50%)',
                display: 'flex', flexDirection: 'column-reverse', alignItems: 'center', gap: PILE_GAP,
              }}
            >
              {pile.shown.map((e) => {
                const mine = e.userId === viewerUserId;
                return (
                  <PlayerLink key={e.userId} userId={e.userId}>
                    {/* ⚠️ Boîte EXACTE, jamais laissée au contenu : la hauteur du bloc est
                        déduite de ces constantes, donc un avatar qui prend un pixel de plus
                        que sa taille déclarée fait sortir la pile par le haut de la carte.
                        C'est ce qui arrivait aux joueurs À PHOTO : `Avatar` rend alors un
                        `<img>`, un élément INLINE — posé dans un wrapper `display: block`, il
                        s'aligne sur la ligne de base et laisse le descendant de la fonte
                        sous lui (~4 px par avatar, davantage sur mobile où le navigateur
                        gonfle le texte hérité). Six photos empilées = 24 px hors budget.
                        `display: flex` + dimensions posées ferment le contexte de ligne : la
                        variante photo et la variante initiales occupent enfin la même case. */}
                    <span
                      title={`${playerLabel(e)} · ${e.level.toFixed(1)}`}
                      style={{
                        display: 'flex', flexShrink: 0,
                        width: mine ? AVATAR_ME : AVATAR, height: mine ? AVATAR_ME : AVATAR,
                        borderRadius: '50%', boxShadow: mine ? `0 0 0 2px ${th.accent}` : 'none',
                      }}
                    >
                      <Avatar firstName={e.firstName} lastName={e.lastName} avatarUrl={e.avatarUrl} size={mine ? AVATAR_ME : AVATAR} color={colorForSeed(e.userId)} />
                    </span>
                  </PlayerLink>
                );
              })}
              {/* Le reste de la pile, replié au SOMMET : on lit d'abord des visages, le nombre
                  ensuite. La pastille ne mène nulle part — la liste complète, c'est le
                  classement juste en dessous. */}
              {pile.hidden > 0 && (
                <span
                  title={`${pile.hidden} autre${pile.hidden > 1 ? 's' : ''} joueur${pile.hidden > 1 ? 's' : ''} à ce niveau`}
                  style={{
                    width: AVATAR, height: AVATAR, borderRadius: '50%',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: th.bg, border: `1px dashed ${th.lineStrong}`,
                    fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, color: th.textMute,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  +{pile.hidden}
                </span>
              )}
              {/* Le repère « vous » est porté par la colonne, pas par l'avatar : dans une pile,
                  une étiquette par tête se chevaucherait. */}
              {pile.hasMe && (
                <span style={{ height: LABEL_H, lineHeight: `${LABEL_H}px`, fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.3, textTransform: 'uppercase', color: th.accentInk }}>
                  vous
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
