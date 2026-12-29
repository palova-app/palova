'use client';
import { useEffect, useState } from 'react';
import type { MyRating } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { LEVEL_TIERS } from '@/lib/level/level';

/** Ce qu'il manque pour le palier suivant, au dixième comme le niveau affiché (jamais « 0,0 »
 *  tant que le palier n'est pas franchi). `step` vient du NOM du palier servi par le serveur ;
 *  le palier k couvre [k − 0,5 ; k + 0,5[ (`namedTier` = `round`). `null` au dernier palier. */
export function nextTierGap(level: number, step: number): { gap: number; name: string } | null {
  if (step >= LEVEL_TIERS.length) return null;
  return {
    gap: Math.max(0.1, Math.ceil((step + 0.5 - level) * 10 - 1e-9) / 10),
    name: LEVEL_TIERS[step].name,
  };
}
import { ReliabilityMeter } from '@/components/player/ReliabilityMeter';
import { mascotForTier } from '@/lib/level/levelMascot';
import { randomQuip } from '@/lib/level/levelQuips';
import type { Portrait } from '@/lib/level/leaderboardPortrait';

/**
 * Mon niveau, en tête de « Mon profil › Niveau ».
 *
 * ⚠️ **C'est le sujet de la page, il doit se lire comme tel.** Avant, le chiffre le plus
 * important de l'écran tenait dans une pilule grise de 14 px (`LevelBadge`) posée à côté d'un
 * lien souligné à 70 % d'opacité — la carte la plus pauvre de la page était celle qui la
 * titrait. Le chiffre est ici le héros, le geste est un vrai bouton.
 *
 * ⚠️ **Aucun chiffre de jeu ici.** Le pourcentage de victoires, la série, la forme, les
 * habitudes et les partenaires ont chacun leur carte plus bas sur la même page : les répéter
 * mettrait deux fois la même valeur dans le champ de vision (c'est exactement ce qui a dû être
 * corrigé sur le classement, où « 4,9 Confirmé » s'affichait deux fois à 40 px d'écart). Ne
 * remontent ici que ce qu'aucune autre carte ne dit : la TRAJECTOIRE (`portrait.lead`) et les
 * TRAITS DE CARACTÈRE (`portrait.tags`), qui sont des qualificatifs, pas des mesures.
 *
 * ⚠️ **Les traits ne sont pas des boutons** : capitales fines séparées par des points médians,
 * jamais des pastilles pleines. Une pastille dit « clique-moi » ; ces mots ne mènent nulle part.
 *
 * ⚠️ `LevelBadge` reste en service sur la fiche joueur (`PlayerProfileClient`), où le niveau
 * vit dans un en-tête d'identité et non dans une carte à lui. Les deux ne sont pas des jumeaux :
 * celui-ci ne sert QUE ma propre page.
 */
export function LevelHero({ rating, portrait, onRecalibrate }: {
  rating: MyRating;
  /** `null` quand il n'y a rien à raconter — la tuile se réduit alors au chiffre. */
  portrait: Portrait | null;
  onRecalibrate: () => void;
}) {
  const { th } = useTheme();
  const level = rating.level;

  // ⚠️ La vanne est TIRÉE AU SORT : `Math.random()` au rendu donnerait un écart d'hydratation
  // (même règle que l'horloge de `Leaderboard`). Elle vient de `levelQuips.ts`, la table qui
  // existe déjà — ne jamais en écrire une seconde, elles divergeraient.
  const [quip, setQuip] = useState<string | null>(null);
  useEffect(() => {
    setQuip(level == null ? null : randomQuip(mascotForTier(rating.tier, level)));
  }, [rating.tier, level]);

  if (level == null) return null;

  const accentInk = th.accentInk;
  const step = mascotForTier(rating.tier, level);
  const next = nextTierGap(level, step);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{
              fontFamily: th.fontDisplay, fontSize: 46, fontWeight: 800, lineHeight: 0.95,
              letterSpacing: -2, color: th.text, fontVariantNumeric: 'tabular-nums',
            }}>
              {level.toFixed(1)}
            </strong>
            <span style={{ fontFamily: th.fontUI, fontSize: 17, fontWeight: 700, color: th.textMute }}>
              {rating.tier}
            </span>
            {rating.isProvisional && (
              <span style={{
                borderRadius: 999, padding: '3px 8px', fontFamily: th.fontUI, fontSize: 10,
                fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase',
                background: th.warning, color: inkOn(th.warning),
              }}>
                en calibrage
              </span>
            )}
          </div>
          <ReliabilityMeter pct={rating.reliability} />
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, lineHeight: 1.4 }}>
            {next ? (
              <>
                Encore <strong style={{ color: accentInk, fontVariantNumeric: 'tabular-nums' }}>
                  +{next.gap.toFixed(1).replace('.', ',')}
                </strong> pour passer <strong style={{ color: th.text }}>{next.name}</strong>
              </>
            ) : (
              <>Tout en haut de l&apos;échelle.</>
            )}
          </span>
        </div>

        {/* ⚠️ Un vrai bouton, pas un lien souligné à 70 % d'opacité : c'est une action, et
            c'est la seule de la carte. Même dessin que « Voir ma fiche » plus bas, pour que la
            page n'ait qu'un seul langage de bouton secondaire. */}
        <button
          type="button"
          onClick={onRecalibrate}
          style={{
            flex: '0 0 auto', alignSelf: 'center', cursor: 'pointer',
            border: `1px solid ${th.line}`, borderRadius: 999, padding: '9px 16px',
            background: th.surface, color: th.text,
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
          }}
        >
          Réévaluer
        </button>
      </div>

      {quip && (
        // Un filet d'accent à gauche marque la citation. Sans lui, l'italique seul se lisait
        // comme une note de bas de page.
        <p style={{
          margin: 0, paddingLeft: 12, borderLeft: `3px solid ${th.accent}59`,
          fontFamily: th.fontUI, fontSize: 13.5, fontStyle: 'italic',
          color: th.textMute, lineHeight: 1.5,
        }}>
          {quip}
        </p>
      )}

      {portrait?.lead && (
        <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 14.5, color: th.text, lineHeight: 1.5 }}>
          {portrait.lead}
        </p>
      )}

      {portrait && portrait.tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
          {portrait.tags.map((t, i) => (
            <span key={t} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
              {i > 0 && <span aria-hidden="true" style={{ color: th.textFaint, fontSize: 12 }}>·</span>}
              <span style={{
                fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 0.7,
                textTransform: 'uppercase', color: accentInk,
              }}>
                {t}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
