'use client';
import type { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { OpenMatchGender } from '@/lib/api';
import { GenderPicker } from '@/components/reservations/GenderPicker';
import { LevelRangeSlider } from '@/components/player/LevelRangeSlider';
import { segGroupLabel } from '@/components/reservations/MatchSegments';

/**
 * Les réglages fins d'une partie OUVERTE — genre, puis fourchette de niveau — en UN seul
 * exemplaire, comme le gabarit des deux paires segmentées (`MatchSegments`).
 *
 * ⚠️ Ils se règlent sur DEUX surfaces : l'écran de succès de réservation et la carte de Mon
 * agenda. Les deux copies avaient DÉJÀ divergé — ordre inversé (niveau avant genre dans
 * l'agenda), interrupteur à gauche d'un côté et à droite de l'autre, phrase « Ouverte à tous les
 * niveaux. » d'un seul côté. Même famille que les « DEUX grilles jumelles » : c'est le même
 * réglage, il doit se présenter pareil. Depuis le 2026-09-12, les deux surfaces montent le même
 * composant (`OpenMatchSettings`), donc littéralement le même bloc.
 *
 * ⚠️ Purement PRÉSENTIEL : aucune republication ici. L'appelant garde sa logique d'écriture
 * (immédiate pour le genre et l'interrupteur, débouncée pour les bornes).
 *
 * ⚠️ Le genre AVANT le niveau, et pas l'inverse : c'est un réglage de « qui peut rejoindre »,
 * il suit donc immédiatement le choix Ouverte/Privée dont il précise la réponse.
 *
 * ⚠️ UN SEUL rendu, déroulé. Deux formes propres à l'agenda ont été essayées et abandonnées :
 * le panneau replié derrière un tap sur la carte « Ouverte » déjà active (2026-08-19 → 09-05),
 * que rien n'annonçait et qui cachait le genre de la partie ; puis les pastilles compactes
 * portant leur valeur (2026-09-05 → 09-12), écartées parce qu'Emil veut le MÊME affichage des
 * deux côtés. Ne pas réintroduire un mode d'affichage par surface.
 */
export function MatchFineSettings({
  showGender, gender, onGender, viewerSex,
  showLevel, limited, onLimited, min, max, onRange,
  busy, style,
}: {
  /** Padel seul : le serveur force `matchGender: null` ailleurs (`genderOk`), et « mixte » sur
   *  un simple de tennis mettrait l'homme et la femme face à face. */
  showGender: boolean;
  gender: OpenMatchGender | null;
  onGender: (next: OpenMatchGender | null) => void;
  /** Sert uniquement à griser « Féminine » en amont — le serveur reste la garde. */
  viewerSex: 'MALE' | 'FEMALE' | null;
  /** Padel ET club à classement activé. */
  showLevel: boolean;
  limited: boolean;
  onLimited: (next: boolean) => void;
  min: number;
  max: number;
  onRange: (a: number, b: number) => void;
  busy?: boolean;
  style?: CSSProperties;
}) {
  const { th } = useTheme();
  const groupLabel: CSSProperties = { ...segGroupLabel(th), marginBottom: 8 };

  // Au tennis il n'y a RIEN à montrer : sans ce garde, la partie ouverte porterait un bloc vide
  // entre le segmenté et les joueurs.
  if (!showGender && !showLevel) return null;

  const genderBlock = (
    <div>
      <div style={groupLabel}>Genre de la partie</div>
      <GenderPicker value={gender} onChange={onGender} disabled={busy} viewerSex={viewerSex} />
    </div>
  );

  const levelBlock = (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ ...segGroupLabel(th) }}>Limiter le niveau des joueurs</span>
        <button type="button" role="switch" aria-checked={limited} aria-label="Limiter le niveau"
          disabled={busy} onClick={() => onLimited(!limited)}
          style={{ width: 40, height: 24, borderRadius: 999, border: 'none', cursor: busy ? 'not-allowed' : 'pointer', background: limited ? th.accent : th.textFaint, position: 'relative', flexShrink: 0, opacity: busy ? 0.6 : 1 }}>
          <span style={{ position: 'absolute', top: 3, left: limited ? 19 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
        </button>
      </div>
      {limited ? (
        <div style={{ marginTop: 12 }}>
          <LevelRangeSlider min={min} max={max} onChange={onRange} disabled={busy} />
        </div>
      ) : (
        // ⚠️ Dire l'état plutôt que laisser un vide : décoché, l'agenda ne montrait plus rien
        // sous l'interrupteur — on ne savait pas si le réglage était perdu ou sans effet.
        <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, marginTop: 6, lineHeight: 1.4 }}>Ouverte à tous les niveaux.</div>
      )}
    </div>
  );

  return (
    <div style={style}>
      {showGender && genderBlock}
      {showLevel && <div style={{ marginTop: showGender ? 14 : 0 }}>{levelBlock}</div>}
    </div>
  );
}
