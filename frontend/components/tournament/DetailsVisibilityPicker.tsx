'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { RADIUS_TAP, signatureMark } from '@/lib/tournament/tournamentTheme';
import {
  DEFAULT_DRAW_VISIBILITY, DEFAULT_PAIRS_VISIBILITY, DRAW_VISIBILITY_HINT, DRAW_VISIBILITY_LABEL,
  PAIRS_VISIBILITY_HINT, PAIRS_VISIBILITY_LABEL, VISIBILITY_ORDER, type Visibility,
} from '@/lib/tournament/detailsVisibility';
import { useTournoiTints } from './TournoiPaletteProvider';
import { Btn } from '@/components/ui/atoms';
import { SwitchRow } from '@/components/ui/SwitchRow';
import type { DrawVisibilityPatch } from '@/lib/api';

/**
 * **Ce que les joueurs voient** — deux réglages indépendants, la liste des paires et le tableau,
 * chacun en quatre choix (dès l'ouverture / le jour J / quand je le décide / jamais).
 *
 * Même gabarit que `PalettePicker` (deux réglages voisins, deux formes de bouton se liraient
 * comme deux natures de geste). La phrase sous chaque choix DIT ce qu'il implique — le groupe
 * de discussion qui passe en annonces, le tirage devant la salle qui ne révèle plus rien.
 */
export function DetailsVisibilityPicker({ pairs, draw, showRankPoints, announceOnly, publish, onChange }: {
  pairs: Visibility | null | undefined;
  draw: Visibility | null | undefined;
  /** Absent = interrupteur non rendu. Défaut `true` : les classements sont publics. */
  showRankPoints?: boolean | null;
  /** Absent = interrupteur non rendu. */
  announceOnly?: boolean | null;
  /**
   * « Publier maintenant » sous « Quand je le décide ». Absent hors d'un tournoi (réglages par
   * défaut du J/A : rien à publier). `drawn` faux = pas encore de tableau à montrer.
   */
  publish?: { drawn: boolean };
  onChange: (v: DrawVisibilityPatch) => void;
}) {
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <Row title="La liste des paires" value={pairs ?? DEFAULT_PAIRS_VISIBILITY}
        labels={PAIRS_VISIBILITY_LABEL} hints={PAIRS_VISIBILITY_HINT}
        onChange={(v) => onChange({ pairsVisibility: v })}
        publish={publish && { label: 'Publier la liste maintenant', ready: true }} />
      {showRankPoints !== undefined && (
        <SwitchRow checked={showRankPoints !== false} onChange={(v) => onChange({ showRankPoints: v })}
          title="Classements et poids de paire"
          description="Affichés à côté des noms. Décoché, les joueurs voient les paires sans les classements." />
      )}
      <Row title="Le tableau" value={draw ?? DEFAULT_DRAW_VISIBILITY}
        labels={DRAW_VISIBILITY_LABEL} hints={DRAW_VISIBILITY_HINT}
        onChange={(v) => onChange({ drawVisibility: v })}
        publish={publish && { label: publish.drawn ? 'Publier le tableau maintenant' : 'À publier après le tirage', ready: publish.drawn }} />
      {announceOnly !== undefined && (
        <SwitchRow checked={announceOnly === true} onChange={(v) => onChange({ groupChatAnnounceOnly: v })}
          title="Groupe de discussion en annonces"
          description="Vous seul y écrivez ; les inscrits lisent. Il l’est déjà tant que la liste des paires est cachée." />
      )}
    </div>
  );
}

function Row({ title, value, labels, hints, publish, onChange }: {
  title: string;
  value: Visibility;
  labels: Record<Visibility, string>;
  hints: Record<Visibility, string>;
  publish?: { label: string; ready: boolean };
  onChange: (v: Visibility) => void;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const head = signatureMark(th.mode, tints.signature);
  return (
    <div>
      <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 650, color: th.text, marginBottom: 8 }}>{title}</div>
      <div role="radiogroup" aria-label={title} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {VISIBILITY_ORDER.map((k) => {
          const on = k === value;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} onClick={() => onChange(k)}
              className="pl-sheet-tap"
              style={{
                flex: '1 1 auto', whiteSpace: 'nowrap', cursor: 'pointer', border: 'none', borderRadius: RADIUS_TAP, padding: '8px 10px',
                background: on ? head : th.surface2,
                boxShadow: on ? 'none' : `inset 0 0 0 1px ${th.line}`,
                fontFamily: th.fontUI, fontSize: 13, fontWeight: on ? 650 : 550,
                color: on ? inkOn(head) : th.text,
              }}>
              {labels[k]}
            </button>
          );
        })}
      </div>
      <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '8px 0 0', lineHeight: 1.5 }}>
        {hints[value]}
      </p>
      {/* Publier = passer à « ouvert » : un seul état, donc rien à défaire de plus que rechoisir. */}
      {publish && value === 'MANUAL' && (
        <Btn disabled={!publish.ready} onClick={() => onChange('OPEN')} style={{ marginTop: 10 }}>{publish.label}</Btn>
      )}
    </div>
  );
}
