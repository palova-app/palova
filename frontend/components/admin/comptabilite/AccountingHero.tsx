'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { moneyStyle, kicker } from '@/lib/theme/theme';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { dayLabel, deltaPercent } from '@/lib/caisse/accounting';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';

/**
 * Le chiffre du mois, sur la brume bleue — même traitement que le bandeau de « Ventes &
 * journée », pour qu'une surface d'argent se reconnaisse d'un écran à l'autre.
 *
 * ⚠️ Purement présentationnel : aucun total n'est calculé ici. « Encaissé net » vient du
 * serveur, et c'est le SEUL endroit de la page où il est écrit en gros — les tuiles en dessous
 * portent les autres notions. Deux fois le même chiffre dans la même page, c'est deux fois
 * l'occasion de le voir se contredire.
 *
 * ⚠️ Encres FIXES (HERO_INK) et non les jetons du thème : le fond est une brume claire dans
 * les deux modes, `th.text` y deviendrait blanc sur bleu pâle en mode nuit. Même convention
 * que `TrendKpis` et `MemberGauge`.
 */

// Marques bleu encre sur la brume — les accents vifs du thème n'y tiennent pas le contraste.
// Le delta vit sur une pastille blanche, donc en encres foncées (jamais les accents vifs).
const BAR_FILL = '#2c4668';
const BAR_FAINT = 'rgba(44,70,104,0.26)';
const UP_INK = '#1f7a4f';
const DOWN_INK = '#b23c17';

/** Un repère : le libellé, et le pourcentage s'il veut dire quelque chose. */
function Repere({ label, amount, current }: { label: string; amount: string; current: number }) {
  const { th } = useTheme();
  const cents = toCents(amount);
  const pct = deltaPercent(current, cents);
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: HERO_INK_MUTED }}>{label}</span>
      <span style={{ ...moneyStyle(th, 'md'), color: HERO_INK }}>{fmtEuros(cents)}</span>
      {pct !== null && (
        <span style={{
          display: 'inline-flex', background: '#fff', borderRadius: 999, padding: '2px 9px',
          fontFamily: th.fontUI, fontSize: 11, fontWeight: 700,
          color: pct >= 0 ? UP_INK : DOWN_INK,
          boxShadow: '0 1px 3px rgba(24,21,14,0.10)',
        }}>
          {/* U+2212 pour le moins, pas un trait d'union — même convention que `deltaLabel`. */}
          {pct >= 0 ? '▲ +' : '▼ −'}{Math.abs(pct)} %
        </span>
      )}
    </div>
  );
}

export function AccountingHero({
  periodLabel, collected, byDay, salesCount, previous, lastYear,
}: {
  periodLabel: string;
  collected: string;
  byDay: { date: string; net: string }[];
  salesCount: number;
  previous: string;
  lastYear: string;
}) {
  const { th } = useTheme();
  const cents = toCents(collected);

  // Le relief du mois : une barre par jour d'activité. L'échelle se prend sur la valeur
  // ABSOLUE — un jour net négatif (plus remboursé qu'encaissé) doit rester visible, pas
  // s'écraser à zéro.
  const max = byDay.reduce((m, d) => Math.max(m, Math.abs(toCents(d.net))), 0);
  // ⚠️ Largeur de barre CALCULÉE, jamais fixe : à 3 jours d'activité, des barres de 7 px
  // laissaient un bandeau vide avec trois traits perdus dans le coin — on lisait un défaut
  // d'affichage, pas un mois calme. Le ruban occupe donc toujours à peu près la même place.
  const RUBAN = 168;
  const barW = byDay.length > 0 ? Math.max(5, Math.min(26, Math.floor(RUBAN / byDay.length) - 3)) : 0;

  return (
    <div style={{
      background: HERO_GRADIENT, borderRadius: 18, padding: '18px 22px', marginBottom: 18,
      display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap',
    }}>
      <div>
        <div style={{ ...kicker(th), color: HERO_INK_MUTED }}>Encaissé net</div>
        {/* 34 px : la taille du titre de page. Le hero doit dominer les tuiles, qui écrivent
            déjà leurs valeurs en 30 — à taille égale, la hiérarchie disparaissait. */}
        <div style={{ ...moneyStyle(th, 'display'), fontSize: 34, color: HERO_INK, lineHeight: 1.08 }}>
          {fmtEuros(cents)}
        </div>
        {/* ⚠️ Aucun `textTransform: 'capitalize'` ici : il capitalise CHAQUE mot, et cette
            ligne écrivait « Septembre 2026 · 22 Encaissements ». La capitale du mois est
            posée par `monthLabel`, sur sa première lettre seulement. */}
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: HERO_INK_MUTED, marginTop: 2 }}>
          {periodLabel} · {salesCount} encaissement{salesCount > 1 ? 's' : ''}
        </div>
      </div>

      <div aria-hidden style={{ width: 1, alignSelf: 'stretch', background: 'rgba(24,21,14,0.13)', margin: '4px 0' }} />

      {/* Les repères : sans eux, « 91,75 € » n'est ni beaucoup ni peu. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        <Repere label="Mois précédent" amount={previous} current={cents} />
        <Repere label="Il y a un an" amount={lastYear} current={cents} />
      </div>

      {byDay.length > 0 && (
        <div
          role="img"
          aria-label={`Relief du mois sur ${byDay.length} jour${byDay.length > 1 ? 's' : ''} d’activité`}
          style={{ marginLeft: 'auto', display: 'flex', alignItems: 'flex-end', gap: 3, height: 44 }}
        >
          {byDay.map((d) => {
            const v = toCents(d.net);
            const h = max > 0 ? Math.max(4, Math.round((Math.abs(v) / max) * 44)) : 4;
            return (
              <div
                key={d.date}
                title={`${dayLabel(d.date)} : ${fmtEuros(v)}`}
                style={{
                  width: barW, height: h, borderRadius: '3px 3px 0 0',
                  background: v < 0 ? BAR_FAINT : BAR_FILL,
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
