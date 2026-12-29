import type { CSSProperties } from 'react';
import type { Theme } from '@/lib/theme/theme';

/**
 * Le vocabulaire visuel des modales de création du back-office — écrit UNE fois, partagé par
 * les TROIS : « Nouvel événement » du planning, « Nouveau tournoi », « Nouvelle animation ».
 *
 * ⚠️ Il en existait cinq dialectes dans le seul panneau du planning : deux styles de libellé
 * (capitales 10,5 px et minuscules 12 px, de poids visuel presque égal, donc sans hiérarchie),
 * trois styles de pastille (durée, heure, moyen de paiement), deux fonds de champ (`th.bg` d'un
 * côté, `th.surface2` de `DateField` de l'autre) et trois rayons de bordure — et les deux
 * modales d'épreuve en ajoutaient deux de plus, avec leurs `input`/`label`/`btn`/`ghost` locaux.
 * Toute retouche passe désormais par ce fichier, jamais par un style posé à la main dans un bloc.
 *
 * ⚠️ Il vit dans `lib/` et non sous `components/admin/planning/` justement parce qu'il n'est
 * plus à personne en particulier : le ranger chez un consommateur inviterait le suivant à s'en
 * refaire une copie.
 */

/** Le fond d'un champ de saisie. Aligné sur le déclencheur de `DateField`, qui vit à côté. */
export function fieldStyle(th: Theme): CSSProperties {
  return {
    border: `1px solid ${th.line}`,
    background: th.surface2,
    color: th.text,
    borderRadius: 12,
    padding: '11px 13px',
    fontFamily: th.fontUI,
    fontSize: 15,
    fontWeight: 500,
  };
}

/**
 * Pastille de choix. UN seul style pour la durée, les heures suggérées, les moyens
 * d'encaissement et « Offert » — ils en avaient trois, à trois tailles.
 */
export function chipStyle(th: Theme, active: boolean): CSSProperties {
  return {
    border: `1px solid ${active ? th.accent : th.line}`,
    background: active ? th.accent : th.surface,
    color: active ? th.onAccent : th.text,
    borderRadius: 999,
    padding: '7px 13px',
    cursor: 'pointer',
    fontFamily: th.fontUI,
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1.2,
    whiteSpace: 'nowrap',
    transition: 'background .12s, border-color .12s',
  };
}

/** Légende d'un champ, sous le titre de sa carte. Rang inférieur au `kicker` de la carte. */
export function fieldLabel(th: Theme): CSSProperties {
  return {
    fontFamily: th.fontUI,
    fontSize: 12,
    fontWeight: 600,
    color: th.textMute,
    display: 'block',
    marginBottom: 6,
  };
}

/** Texte d'aide sous un champ ou un bloc. */
export function hintStyle(th: Theme): CSSProperties {
  return { fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, lineHeight: 1.45 };
}
