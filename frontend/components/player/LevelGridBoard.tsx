'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { LEVEL_GRID, type LevelGridRow } from '@/lib/level/levelGrid';
import { LEVEL_SOURCE_URL } from '@/lib/level/levelSource';
import { Icon } from '@/components/ui/Icon';
import { RacketGauge } from '@/components/player/RacketGauge';

// Corps de la page /niveaux : les 8 paliers de padel, leurs critères de jeu et leur
// équivalence compétition.
//
// ⚠️ **Un seul rendu de la grille.** Elle vivait dans une feuille modale (`LevelGridSheet`,
// supprimée le 2026-08-12) ouverte depuis la mention de source du profil : pas d'URL, rien à
// envoyer à un joueur qui demande « ça veut dire quoi, 4,3 ? », et rien vers quoi pointer
// depuis les deux FAQ. En garder deux rendus les ferait dériver (cf. ParticipantsGrid /
// TeamsGrid, réalignés à la main le 28/07) : ce composant est le seul, la page son seul hôte.
//
// ⚠️ **Le texte des paliers reste celui de `levelGrid.ts`**, déjà reformulé : recopier mot pour
// mot la prose de l'affiche d'origine (French Padel Shop / Padel Magazine) serait une reprise
// servile. Le crédit à la source est en pied de page, et il y reste.
//
// ⚠️ **La couleur PORTE le palier, elle ne décore pas** : un même dégradé d'accent monte du
// palier 1 au palier 8 sur trois éléments solidaires — le liseré, le lavis de la carte et la
// pastille. C'est ce qui fait qu'on lit une ÉCHELLE et pas huit fiches indépendantes, et c'est
// pour ça qu'il n'y a **pas huit teintes différentes** comme sur l'affiche d'origine : huit
// couleurs arbitraires n'ordonnent rien, et elles entreraient en conflit avec l'accent que le
// club a choisi (le même qui teinte le reste de son site).

const MAX_LEVEL = 8;

export function LevelGridBoard() {
  const { th } = useTheme();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <header>
        {/* ⚠️ Aucun millésime dans le titre : l'affiche d'origine s'appelait « Niveaux de padel
            2025 » et se périmait toute seule au 1er janvier, sans que personne ne s'en aperçoive. */}
        <h1 style={{ fontFamily: th.fontUI, fontSize: 28, fontWeight: 800, letterSpacing: -0.4, color: th.text, margin: 0 }}>
          Les 8 niveaux de padel
        </h1>
        <p style={{ fontFamily: th.fontUI, fontSize: 15, color: th.textMute, lineHeight: 1.6, margin: '10px 0 0', maxWidth: 620 }}>
          Du premier échange à la P2000. Le niveau Palova est une échelle continue de 0 à 8, affichée
          au dixième (« 4,3 ») : le nom qui s’affiche est celui du palier le plus proche. Repérez le
          vôtre, et vous saurez avec qui le match sera serré.
        </p>
      </header>

      {/* ⚠️ `auto-fill`, jamais `auto-fit` : la largeur d'une colonne ne doit pas dépendre du
          nombre de cartes, sinon une rangée incomplète étire ses cartes et plus rien ne s'aligne
          d'une rangée à l'autre. Dans la largeur applicative (1080 px), ça donne 3 colonnes —
          la disposition 3/3/2 de l'affiche d'origine — puis 2 et 1 en descendant.
          ⚠️ `alignItems: start` : chaque carte prend SA hauteur. Étirées à la plus haute de leur
          rangée, les courtes (Élite, une seule ligne) creusaient un trou de 100 px. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14, alignItems: 'start' }}>
        {LEVEL_GRID.map((row) => <LevelCard key={row.level} row={row} />)}
      </div>

      <footer style={{ borderTop: `1px solid ${th.line}`, paddingTop: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flex: '1 1 260px', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, lineHeight: 1.45 }}>
          <Icon name="info" size={14} color={th.textFaint} />
          <span>
            Échelle de niveaux d’après la{' '}
            <a
              href={LEVEL_SOURCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: th.textFaint, textDecoration: 'underline' }}
            >
              grille Padel Magazine
            </a>.
          </span>
        </span>
        <Link
          href="/me/profile?tab=niveau"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 7, textDecoration: 'none',
            background: th.accent, color: th.onAccent, borderRadius: 999, padding: '10px 18px',
            fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap',
          }}
        >
          <Icon name="racket" size={16} color={th.onAccent} />
          Situer mon niveau
        </Link>
      </footer>
    </div>
  );
}

function LevelCard({ row }: { row: LevelGridRow }) {
  const { th } = useTheme();
  // Crescendo : le palier 1 est presque blanc, le palier 8 franchement teinté.
  // ⚠️ **Aplats OPAQUES calculés, pas l'accent en alpha** : il faut la couleur réelle de la
  // pastille pour choisir l'encre, `inkOn` jugeant une luminance et non une transparence.
  // Posée en alpha avec une encre fixe (ce que faisait la feuille d'origine), la lisibilité du
  // chiffre dépendait de la teinte choisie par le club — un accent sombre à 0,78 mettait du
  // texte sombre sur du sombre. Même piège que la pastille du 1ᵉʳ au classement.
  const frac = (row.level - 1) / (MAX_LEVEL - 1);
  const chip = blend(th.accent, th.surface, 0.16 + frac * 0.62);
  const wash = blend(th.accent, th.surface, 0.02 + frac * 0.09);
  const rail = blend(th.accent, th.surface, 0.35 + frac * 0.65);
  return (
    <article
      aria-label={`Niveau ${row.level} — ${row.name}`}
      style={{
        display: 'flex', flexDirection: 'column', gap: 11,
        background: wash, border: `1px solid ${th.line}`, borderLeft: `4px solid ${rail}`,
        borderRadius: 16, padding: '14px 16px 16px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span
          aria-hidden="true"
          style={{
            flex: '0 0 auto', width: 46, height: 46, borderRadius: 14,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: chip, color: inkOn(chip),
            fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 22, lineHeight: 1,
          }}
        >
          {row.level}
        </span>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontFamily: th.fontUI, fontSize: 17, fontWeight: 700, color: th.text, letterSpacing: -0.2, margin: 0, lineHeight: 1.2 }}>
            {row.name}
          </h2>
          <div style={{ marginTop: 5 }}>
            <RacketGauge level={row.level} />
          </div>
        </div>
      </div>

      <Criteria lines={row.play} marker={rail} />

      {/* Le partage jeu / compétition est celui de l'affiche : un joueur se situe par ce qu'il
          sait faire, un compétiteur par son classement. Les deux volets restent distincts —
          d'où l'encart, posé sur le fond de la PAGE pour se détacher du lavis de la carte. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, background: th.bgElev, borderRadius: 12, padding: '10px 12px' }}>
        {/* ⚠️ L'absence n'a pas droit au même traitement que la présence : en capitales espacées,
            « PAS ENCORE DE COMPÉTITION À CE NIVEAU » criait sur deux lignes un fait qui n'est
            qu'un constat. Titre de section quand il y a quelque chose à titrer, phrase discrète
            sinon. */}
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Icon name="trophy" size={14} color={row.comp.length ? th.accentInk : th.textFaint} />
          {row.comp.length ? (
            <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
              En compétition
            </span>
          ) : (
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
              Pas encore de compétition à ce niveau.
            </span>
          )}
        </span>
        {row.comp.length > 0 && <Criteria lines={row.comp} marker={rail} size={12} />}
      </div>
    </article>
  );
}

/** Une liste de critères, un par ligne — la forme de l'affiche d'origine, et la seule qui se
 *  parcoure : on descend en cochant ce qu'on sait faire. En paragraphe, les paliers 5 et 6
 *  faisaient six lignes pleines que personne ne relisait. */
function Criteria({ lines, marker, size = 13 }: { lines: string[]; marker: string; size?: number }) {
  const { th } = useTheme();
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
      {lines.map((line) => (
        <li key={line} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <span aria-hidden="true" style={{ flex: '0 0 auto', width: 5, height: 5, borderRadius: 999, background: marker, marginTop: size * 0.55 }} />
          <span style={{ fontFamily: th.fontUI, fontSize: size, color: th.textMute, lineHeight: 1.45 }}>{line}</span>
        </li>
      ))}
    </ul>
  );
}

/** Aplat opaque équivalent à `fg` posé à `alpha` sur `bg`. Les deux jetons concernés
 *  (`accent`, `surface`) sont toujours des `#rrggbb` ; toute autre forme retombe sur l'accent
 *  tel quel plutôt que de rendre du `#NaNNaNNaN`. */
function blend(fg: string, bg: string, alpha: number): string {
  const hex = /^#[0-9a-f]{6}$/i;
  if (!hex.test(fg) || !hex.test(bg)) return fg;
  const part = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const mix = (i: number) =>
    Math.round(part(fg, i) * alpha + part(bg, i) * (1 - alpha)).toString(16).padStart(2, '0');
  return `#${mix(0)}${mix(1)}${mix(2)}`;
}
