'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { NAV_TINTS, ACCENTS } from '@/lib/theme/theme';
import { DetailPanel } from '@/components/admin/members/memberCardUi';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ColumnChart, SplitBar, ChartNote } from '@/components/admin/stats/MiniCharts';
import { fmtAmount } from '@/lib/caisse/accounting';
import type { RevenuePayload } from '@/lib/admin/insights';

const euros = (cents: number) => fmtAmount((cents / 100).toFixed(2));

/**
 * Le même montant, sans son symbole, pour une tuile.
 *
 * ⚠️ `StatTile` pose l'unité à part, dans une rangée qui se replie : laisser le « € » dans la
 * valeur le fait tomber seul à la ligne dès qu'un montant passe le millier (« 15226,99 » puis
 * « € »), et la tuile devient plus haute que ses voisines. Même idiome que les tuiles du jour.
 * ⚠️ Le FORMAT ne change pas pour autant — un montant s'écrit d'une seule façon.
 */
const tuileEuros = (cents: number) => euros(cents).replace(/\s*€$/, '');

/**
 * « Est-ce que ça rentre ? » — la TENDANCE, pas le détail.
 *
 * ⚠️ **Périmètre volontairement réduit.** `/admin/comptabilite` porte le détail du mois et la
 * ventilation par nature ; ce panneau porte ce qu'elle n'a pas — les douze mois, et l'âge de
 * l'ardoise. C'est la règle déjà écrite de cet écran : *le tableau de bord montre et emmène,
 * il ne tranche jamais.* Ne pas y remettre la ventilation.
 *
 * ⚠️ **Gérant/admin seulement** : la barre de gauche cache « Comptabilité » au staff, et
 * hiérarchiser ne doit jamais rendre visible ce qu'un autre écran masque. Le serveur le garde
 * aussi (403), mais l'appel ne doit même pas partir.
 */
export function RevenuePanel({ data }: { data: RevenuePayload }) {
  const { th } = useTheme();
  const tint = NAV_TINTS.finances;
  const dernier = data.byMonth[data.byMonth.length - 1];
  const avant = data.byMonth[data.byMonth.length - 2];
  const vieux = data.outstanding.under90Cents + data.outstanding.over90Cents;

  return (
    <DetailPanel
      title="Est-ce que ça rentre ?"
      tint={tint}
      action={
        <Link href="/admin/comptabilite" style={{
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
          color: th.accentInk, textDecoration: 'none',
        }}>
          Comptabilité →
        </Link>
      }
    >
      <TileRow>
        {/* ⚠️ Cette valeur EST celle de la ligne de repère du graphe, juste en dessous : deux
            moyennes du même objet à 300 px d'écart se lisent comme une contradiction. */}
        <StatTile label="Par mois" value={tuileEuros(data.averageCents)} unit="€" tone="good" icon="euro" tint={tint}
          hint="moyenne sur 12 mois" />
        <StatTile label="Ce mois-ci" value={tuileEuros(dernier?.cents ?? 0)} unit="€" icon="chart" tint={tint}
          trend={avant && dernier && avant.cents !== dernier.cents ? {
            value: euros(Math.abs(dernier.cents - avant.cents)),
            up: dernier.cents > avant.cents,
            since: `vs ${avant.label}`,
          } : undefined}
          hint={avant ? `vs ${avant.label}` : undefined} />
        <StatTile label="Abonnements" value={tuileEuros(data.subscriptionMonthlyCents)} unit="€" icon="card" tint={tint}
          hint="par mois" />
        {/* ⚠️ Devoir de l'argent n'est pas une erreur : `due`, jamais `danger`. */}
        <StatTile label="Reste dû" value={tuileEuros(data.outstanding.totalCents)} unit="€" tone="due" icon="wallet" tint={tint}
          hint={vieux > 0 ? `dont ${euros(vieux)} depuis plus de 30 jours` : 'tout est récent'} />
      </TileRow>

      <div style={{ marginTop: 16 }}>
        <ColumnChart
          data={data.byMonth.map((m) => ({
            key: m.key, label: m.label,
            parts: [{ key: 'net', value: Math.max(0, m.cents), color: th.accent, label: 'encaissé' }],
            title: `${m.label} : ${euros(m.cents)}`,
          }))}
          formatValue={(v) => euros(v)}
          // ⚠️ Passée telle quelle : jamais recalculée côté client.
          average={data.averageCents}
          averageLabel="moyenne"
          emptyLabel="Rien d’encaissé sur les douze derniers mois."
        />
      </div>

      {/* ⚠️ Rien à répartir ⇒ pas de barre du tout : une barre vide n'apprend rien. */}
      {data.outstanding.totalCents > 0 && (
        <div style={{ marginTop: 18 }}>
          <SplitBar slices={[
            { key: 'u30', label: 'moins de 30 j', value: data.outstanding.under30Cents, color: th.accent,      display: euros(data.outstanding.under30Cents) },
            { key: 'u90', label: '30 à 90 j',     value: data.outstanding.under90Cents, color: ACCENTS.apricot, display: euros(data.outstanding.under90Cents) },
            { key: 'o90', label: 'plus de 90 j',  value: data.outstanding.over90Cents,  color: ACCENTS.coral,   display: euros(data.outstanding.over90Cents) },
          ]} />
          <div style={{ marginTop: 10 }}>
            {/* ⚠️ La couleur ne porte jamais seule le sens : chaque tranche est nommée et
                chiffrée dans la légende de `SplitBar` — un club peut avoir choisi un accent
                corail, et les trois tranches se ressembleraient. */}
            <ChartNote tone={vieux > 0 ? 'warn' : 'info'}>
              <span>
                L’âge de l’ardoise se compte depuis le jour joué.{' '}
                <Link href="/admin/encaissement" style={{ color: 'inherit', fontWeight: 700 }}>Encaisser →</Link>
              </span>
            </ChartNote>
          </div>
        </div>
      )}
    </DetailPanel>
  );
}
