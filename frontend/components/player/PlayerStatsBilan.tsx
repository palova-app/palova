'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';
import type { PlayerAggregate } from '@/lib/api';
import { WinDonut } from '@/components/player/WinDonut';
import { Icon } from '@/components/ui/Icon';
import { playPatternSentence } from '@/lib/level/playerStats';

/**
 * Bilan d'un joueur : anneau de victoires, série, sets et jeux, forme.
 *
 * ⚠️ **Il consomme l'agrégat du SERVEUR, calculé sur l'historique COMPLET — jamais un agrégat
 * refait depuis les matchs affichés.** La page servie n'est que de 10 matchs : le bilan
 * annonçait « 10 matchs » à 40 px d'un en-tête qui en annonçait 13, et le plus gros des deux
 * chiffres était le faux. Toute réécriture qui repart des matchs affichés refait ce bug.
 *
 * ⚠️ **Servi par DEUX écrans depuis le 2026-08-11** : la fiche d'un autre joueur et mon propre
 * onglet « Mon profil › Niveau », qui avait jusque-là son propre panneau de stats — même
 * matière, deux dessins, deux calculs. Seul `self` les distingue, et uniquement pour la
 * personne grammaticale.
 */
export function PlayerStatsBilan({ stats, self = false }: { stats: PlayerAggregate; self?: boolean }) {
  const { th } = useTheme();

  if (stats.played === 0) {
    return (
      <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textFaint, margin: 0 }}>
        Aucun match confirmé pour l’instant.
      </p>
    );
  }

  const streakN = Math.abs(stats.currentStreak);
  const streakUp = stats.currentStreak > 0;
  const pattern = playPatternSentence(stats.playPattern, self);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ⚠️ **DEUX COLONNES au-delà de ~640 px de carte** (2026-08-11) : empilés, l'anneau, les
          jauges et la forme faisaient chacun une bande large de 440 px maximum dans une carte
          qui en fait 1000 — plus de la moitié de la carte était du vide à droite, sur toute sa
          hauteur. Les jauges ne peuvent pas s'allonger pour combler (leur pourcentage se
          détacherait des chiffres, cf. plus bas) : c'est donc la COLONNE de droite qui prend
          la place, pas les barres.
          ⚠️ `auto-fit` et non `auto-fill` : à l'étroit on veut UNE colonne pleine largeur, pas
          une colonne de 300 px suivie d'une piste vide. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px 28px', alignItems: 'start' }}>
        {/* Anneau + chiffres clés. `flex-wrap` pour que les chiffres passent sous l'anneau
            sur les très petits écrans plutôt que de le comprimer. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
          <WinDonut wins={stats.wins} losses={stats.losses} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minWidth: 150 }}>
            <KeyFigure value={String(stats.played)} label={`match${stats.played > 1 ? 's' : ''} joué${stats.played > 1 ? 's' : ''}`} />
            <div style={{ display: 'flex', gap: 8 }}>
              <Pill color={ACCENTS.emerald} value={stats.wins} label="V" />
              <Pill color={ACCENTS.coral} value={stats.losses} label="D" />
            </div>
            {/* ⚠️ La série s'écrit en toutes lettres, jamais « 3 D » : abrégée, elle était le
                sosie du compteur de défaites affiché juste au-dessus — deux « 3 D » sur la même
                carte, l'un comptant TOUTES les défaites, l'autre les trois dernières d'affilée. */}
            <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
              {streakN > 0 ? (
                <>
                  Série en cours <strong style={{ color: streakUp ? ACCENTS.emerald : ACCENTS.coral, fontWeight: 800 }}>
                    {streakN} {streakUp ? 'victoire' : 'défaite'}{streakN > 1 ? 's' : ''}
                  </strong>
                  {stats.bestWinStreak > 0 && <> · record {stats.bestWinStreak} d’affilée</>}
                </>
              ) : (
                <>Aucune série en cours</>
              )}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* ⚠️ Bornées : laissées libres, ces barres traversaient 700 px de carte sur desktop et
              rejetaient leur pourcentage si loin des chiffres qu'on ne lisait plus la ligne d'un
              coup d'œil. Une jauge se compare à l'œil, elle n'a pas besoin d'être longue. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11, maxWidth: 440 }}>
            <RatioBar label="Sets" won={stats.setsWon} lost={stats.setsLost} />
            <RatioBar label="Jeux" won={stats.gamesWon} lost={stats.gamesLost} />
          </div>

          {stats.form.length > 0 && <FormStrip form={stats.form} />}
        </div>
      </div>

      {/* Habitudes de jeu — dérivées des dates de matchs, jamais déclarées, et absentes tant
          que rien ne se dégage (le serveur ne renvoie `playPattern` qu'au-delà d'un seuil). */}
      {pattern && (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 8,
          fontFamily: th.fontUI, fontSize: 13, color: th.textMute,
          borderTop: `1px solid ${th.line}`, paddingTop: 12,
        }}>
          <Icon name="clock" size={15} color={th.textFaint} />
          {pattern}
        </span>
      )}
    </div>
  );
}

function KeyFigure({ value, label }: { value: string; label: string }) {
  const { th } = useTheme();
  return (
    <span style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 30, fontWeight: 800, color: th.text, lineHeight: 1 }}>{value}</span>
      <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>{label}</span>
    </span>
  );
}

/** Compteur V / D — la couleur porte le sens, la lettre le redit pour qui ne la distingue pas. */
function Pill({ color, value, label }: { color: string; value: number; label: string }) {
  const { th } = useTheme();
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, borderRadius: 999,
      padding: '5px 12px', background: `${color}1f`,
      fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text,
    }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
      {value} {label}
    </span>
  );
}

/**
 * Barre « gagnés vs perdus » avec le pourcentage en bout de ligne.
 * ⚠️ Le pourcentage est celui des unités GAGNÉES sur le total joué — il ne peut pas être lu
 * depuis la barre elle-même quand les totaux sont gros (142 jeux contre 98 : l'œil ne fait pas
 * la division), et c'est justement le chiffre qui parle le plus.
 */
function RatioBar({ label, won, lost }: { label: string; won: number; lost: number }) {
  const { th } = useTheme();
  const total = won + lost;
  if (total === 0) return null;
  const pct = Math.round((won / total) * 100);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, width: 34, flexShrink: 0 }}>{label}</span>
      <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, width: 34, textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{won}</span>
      <span aria-hidden="true" style={{ flex: 1, display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: `${ACCENTS.coral}2e`, minWidth: 60 }}>
        <span style={{ width: `${(won / total) * 100}%`, background: ACCENTS.blue }} />
      </span>
      <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.textMute, width: 34, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{lost}</span>
      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text, width: 40, textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{pct} %</span>
    </div>
  );
}

/**
 * Bande de forme — les derniers résultats, du plus ancien au plus récent.
 * ⚠️ Le sens de lecture est écrit à l'écran (« ancien → récent ») : sans ça, une bande de dix
 * pastilles se lit dans les deux sens, et « 3 défaites » à gauche ou à droite ne raconte
 * pas du tout la même histoire.
 */
function FormStrip({ form }: { form: ('W' | 'L')[] }) {
  const { th } = useTheme();
  return (
    // Même largeur maximale que les jauges juste au-dessus : sans le plafond, l'étiquette
    // « ancien → récent » partait se coller au bord de la colonne, loin de sa bande.
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 440 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>Forme</span>
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>
          {form.length} derniers · ancien → récent
        </span>
      </div>
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        {form.map((r, i) => {
          const bg = r === 'W' ? ACCENTS.emerald : ACCENTS.coral;
          return (
            <span
              key={i}
              title={r === 'W' ? 'Victoire' : 'Défaite'}
              style={{
                width: 26, height: 26, borderRadius: 9, background: bg, color: inkOn(bg),
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: th.fontUI, fontSize: 12, fontWeight: 800,
              }}
            >
              {r === 'W' ? 'V' : 'D'}
            </span>
          );
        })}
      </div>
    </div>
  );
}
