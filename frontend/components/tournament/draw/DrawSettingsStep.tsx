'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ScoreFormatPicker } from '../ScoreFormatPicker';
import { PaletteLegend, PalettePicker } from '../PalettePicker';
import { DrawPanel } from './DrawShell';
import type { ScoreFormatKey } from '@/lib/tournament/scoreFormat';
import type { TournoiPaletteKey } from '@/lib/tournament/tournamentPalette';
import type { Visibility } from '@/lib/tournament/detailsVisibility';
import { DetailsVisibilityPicker } from '../DetailsVisibilityPicker';
import type { DrawVisibilityPatch } from '@/lib/api';

/** Aperçu du tableau que produirait l'effectif actuel — sert les phrases d'explication. */
export interface BracketPreview { size: number; byes: number; seedCount: number; teamCount: number }

/**
 * Étape 01 — le format de match : combien de manches sont acceptées à la saisie, et quel temps
 * de repos la fédération impose entre deux matchs d'une même paire.
 *
 * ⚠️ **Le mode de tirage n'est PAS ici.** Il vivait à côté du format, à deux écrans du geste
 * qu'il commande ; il est passé sur l'étape « Tirage », là où l'on tire. Le format, lui, reste
 * un réglage : il ne décide pas de la composition.
 *
 * ⚠️ Le format est enregistré au CLIC, pas au moment de composer : le serveur le refuse une
 * fois le tableau lancé (`DRAW_RUNNING`), donc l'écran doit le poser tant qu'il est reçu.
 */
/**
 * Plafond des rangées de choix. ⚠️ L'étape prend toute la largeur du cockpit (comme le Jour J,
 * pour que rien ne saute d'un onglet à l'autre) : sans plafond, trois boutons s'étiraient sur
 * 1 700 px et ne se lisaient plus comme un choix.
 */
const CHOICE_W = 560;

export function DrawSettingsStep({ scoreFormat, onFormat, palette, onPalette, pairsVisibility, drawVisibility, showRankPoints, announceOnly, onVisibility, drawn, formatLocked = false }: {
  scoreFormat: ScoreFormatKey;
  onFormat: (k: ScoreFormatKey) => void;
  palette: string | null | undefined;
  onPalette: (k: TournoiPaletteKey) => void;
  pairsVisibility?: Visibility | null;
  drawVisibility?: Visibility | null;
  showRankPoints?: boolean;
  announceOnly?: boolean;
  onVisibility: (v: DrawVisibilityPatch) => void;
  /** Un tableau existe : il y a quelque chose à publier. */
  drawn: boolean;
  /** Tableau lancé : le format ne bouge plus (`DRAW_RUNNING` côté serveur). */
  formatLocked?: boolean;
}) {
  const { th } = useTheme();

  return (
    <>
      <DrawPanel title="Format de match">
        <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '8px 0 10px', lineHeight: 1.5 }}>
          Les dix formats officiels de la fédération. Il décide du nombre de manches et du temps
          de repos entre deux matchs d’une même paire.
          {formatLocked && ' Figé depuis le lancement du tableau.'}
        </p>
        <ScoreFormatPicker value={scoreFormat} onChange={onFormat} disabled={formatLocked} />
      </DrawPanel>

      {/* ⚠️ La couleur est un réglage DU TOURNOI, pas une préférence : la page joueur et l'écran
          de salle la portent aussi. C'est pour ça qu'elle vit ici et pas dans un menu de compte —
          et c'est pour ça que la phrase le DIT, sinon le J/A croit ne changer que son écran.
          ⚠️ Elle reste modifiable tableau lancé, contrairement au format juste au-dessus. */}
      <DrawPanel title="Couleur du tournoi">
        <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '8px 0 10px', lineHeight: 1.5 }}>
          Elle habille votre tableau, la page que voient les joueurs et l’écran de la salle.
          Modifiable à tout moment, même une fois le tableau lancé.
        </p>
        <div style={{ maxWidth: CHOICE_W }}>
          <PalettePicker value={palette} onChange={onPalette} />
          <PaletteLegend value={palette} />
        </div>
      </DrawPanel>

      {/* ⚠️ Vit ICI SEULEMENT depuis le 2026-09-23 : l'étape Réglages reste ouverte tableau
          lancé, donc le second montage au Jour J (`DrawRunPanel`) a été retiré. */}
      <DrawPanel title="Ce que voient les joueurs">
        <div style={{ maxWidth: CHOICE_W }}>
          <DetailsVisibilityPicker pairs={pairsVisibility} draw={drawVisibility}
            showRankPoints={showRankPoints ?? true} announceOnly={announceOnly ?? false}
            publish={{ drawn }} onChange={onVisibility} />
        </div>
      </DrawPanel>
    </>
  );
}
