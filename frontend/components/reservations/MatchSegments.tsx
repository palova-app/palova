'use client';
import type { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, tintInk } from '@/lib/theme/theme';

/**
 * Teinte de la paire « Type de partie » — le coral de la MOITIÉ 2 du mini-terrain (SIDE_COLOR[2]),
 * qui vit à 40 px en dessous sur le même écran : c'est le rappel voulu par Emil (18/08).
 *
 * ⚠️ Cette paire SEULE : « Qui peut rejoindre » garde l'accent du club, la teinte ne fuit pas.
 * Les deux paires en coral ont été essayées le 22/08 et refusées le jour même — le rappel du
 * mini-terrain ne vaut que pour « Classée/Amicale », partout ailleurs c'est l'accent qui parle.
 * ⚠️ Plus l'orange pastel de `FILTER_TINTS.typePartie`, et ce n'est pas une dérive : la chip de
 * filtre est une PILL PLEINE (le coral y criait, et posait un faux signal d'alerte — c'est aussi
 * le jeton d'erreur), la carte ici est un LAVIS À LISERÉ. Deux géométries, deux nuances du même
 * orange ; le pastel resterait la bonne teinte pour un aplat, il fait un liseré invisible
 * (1,59:1 contre la carte, contre 2,58:1 pour le coral).
 */
export const TYPE_TINT = ACCENTS.coral;

/**
 * Les deux réglages d'une partie — « Type de partie » (Classée/Amicale) et « Qui peut
 * rejoindre » (Ouverte/Privée) — se règlent sur DEUX surfaces : l'écran de succès de
 * réservation et la carte de Mon agenda, qui montent le même `OpenMatchSettings`.
 *
 * ⚠️ Libellés, sous-lignes, noms accessibles et gabarit vivent ICI, en un seul exemplaire :
 * c'est le même geste, il doit se présenter pareil des deux côtés. L'agenda avait dérivé
 * (cartes sans sous-ligne, sans libellé de groupe, et une pastille grise « Fermer » au lieu
 * du segmenté) — deux langages pour un même réglage à deux écrans d'écart.
 */
export const TYPE_SEGMENTS = [
  { competitive: true, label: 'Classée', sub: 'Le résultat compte pour le niveau' },
  { competitive: false, label: 'Amicale', sub: 'Le niveau ne bouge pas' },
] as const;

export const JOIN_SEGMENTS = [
  { open: true, label: 'Ouverte', sub: 'Les membres peuvent rejoindre', aria: 'Partie ouverte aux membres' },
  { open: false, label: 'Privée', sub: 'Vous ajoutez vos joueurs', aria: 'Réservation privée' },
] as const;

/** Libellé de groupe — partagé aussi par « Genre de la partie », qui vit dans la même pile. */
export const segGroupLabel = (th: { fontUI: string; textMute: string }): CSSProperties =>
  ({ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, fontWeight: 600 });

/**
 * Erreurs de `setReservationVisibility`, traduites.
 *
 * ⚠️ Ce dictionnaire vivait en DEUX exemplaires recopiés mot pour mot, un dans chacune des deux
 * surfaces ci-dessus — et la dérive attendue était déjà là : `MATCH_ALREADY_RECORDED`, que
 * `reservation.service.ts` lève quand on change Classée/Amicale après un score saisi, ne figurait
 * dans AUCUN des deux. L'écran affichait donc son code en UPPER_SNAKE_CASE au joueur.
 * ⚠️ Toute erreur ajoutée à `setReservationVisibility` doit atterrir ici — c'est la seule porte.
 */
export const VISIBILITY_ERR: Record<string, string> = {
  UNAUTHORIZED: "Seul l'organisateur peut ouvrir cette partie.",
  RESERVATION_NOT_ACTIVE: "Cette réservation n'est pas ouvrable.",
  RESERVATION_IN_PAST: 'Trop tard pour ouvrir cette partie.',
  OPEN_MATCH_PADEL_ONLY: 'Seules les parties de padel peuvent être ouvertes.',
  MATCH_ALREADY_RECORDED: 'Le résultat est déjà saisi : le type de partie ne peut plus changer.',
  SEX_REQUIRED: 'Renseignez votre sexe dans votre profil pour les parties genrées.',
  GENDER_NOT_FEMALE: 'Cette partie est réservée aux femmes.',
  GENDER_ORGANIZER_NOT_FEMALE: 'Vous ne pouvez pas créer une partie féminine : elle est réservée aux joueuses.',
  GENDER_TEAM_FULL: 'Cette partie mixte n’a plus de place pour votre catégorie.',
  GENDER_PARTICIPANTS_CONFLICT: 'Les joueurs déjà présents ne correspondent pas à ce type de partie.',
};

export const visibilityErrMsg = (e: string) => VISIBILITY_ERR[e] ?? e;

/** Un réglage annoncé + sa rangée de cartes. */
export function SegmentGroup({ label, children, style }: {
  label: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const { th } = useTheme();
  return (
    <div style={style}>
      <div style={{ ...segGroupLabel(th), marginBottom: 8 }}>{label}</div>
      <div style={{ display: 'flex', gap: 8 }}>{children}</div>
    </div>
  );
}

/**
 * Carte d'un segmenté. ⚠️ Ce n'est pas un interrupteur : c'est à l'appelant de ne RIEN faire
 * quand on tape la carte déjà active (republier à l'identique ferait clignoter l'écran).
 *
 * `tint` teinte la paire au lieu de l'accent du club — « Type de partie » porte le coral de la
 * moitié 2 du mini-terrain (cf. `TYPE_TINT`).
 *
 * ⚠️ Les DEUX états teintés se présentent comme la paire à l'accent : lavis + liseré + libellé
 * coloré, jamais un aplat plein. L'aplat pastel qui a précédé (18/08) criait sur l'écran de
 * succès, et surtout il parlait un troisième langage à 40 px de la moitié 2 du terrain, qui dit
 * la même couleur en lavis à liseré. Ce qui rend le lavis lisible n'est pas son fond (1,04:1
 * contre la carte — c'est le cas du terrain aussi) mais son LISERÉ (2,58:1) : c'est lui qui porte
 * l'état actif, d'où le coral plutôt que le pastel, trop pâle pour un trait.
 * ⚠️ Le libellé passe par `tintInk`, jamais `inkOn` : l'encre est posée sur le lavis, pas sur la
 * teinte pure — `inkOn(coral)` choisirait une encre sombre correcte sur un aplat coral et
 * délavée sur son lavis.
 */
export function SegmentCard({ active, disabled, onClick, label, sub, ariaLabel, tint }: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
  sub: string;
  ariaLabel?: string;
  tint?: string;
}) {
  const { th } = useTheme();
  const line = tint ?? th.accent;
  const ink = tint ? tintInk(th.mode, tint) : th.accentInk;
  // Lavis plus soutenu pour une teinte claire que pour le bleu de marque (8 %) : à 8 %, un orange
  // ne se distingue plus du blanc de la carte. 15 % = le bout sombre du dégradé de la moitié 2.
  const wash = tint ? `${tint}26` : `${th.accent}14`;
  return (
    <button type="button" disabled={disabled} aria-label={ariaLabel} aria-pressed={active}
      onClick={onClick}
      style={{
        flex: 1, textAlign: 'left', cursor: disabled ? 'not-allowed' : 'pointer', borderRadius: 12,
        padding: '9px 12px',
        border: `1.5px solid ${active ? line : th.line}`,
        background: active ? wash : 'transparent',
        opacity: disabled ? 0.6 : 1,
      }}>
      <div style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: active ? ink : th.text }}>{label}</div>
      {/* Le lavis reste quasi celui de la carte : la sous-ligne garde `textFaint` dans les deux
          états — c'est ce qui faisait défaut à l'aplat, où le gris clair s'effaçait. */}
      <div style={{ fontFamily: th.fontUI, fontSize: 10.5, marginTop: 2, lineHeight: 1.3, color: th.textFaint }}>{sub}</div>
    </button>
  );
}
