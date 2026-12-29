'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, DUE_TINT, moneyStyle, tintInk } from '@/lib/theme/theme';
import { fmtEuros } from '@/lib/caisse/caisse';
import { AccountingCommitments } from '@/lib/api';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { SplitBar, ChartNote } from '@/components/admin/stats/MiniCharts';
import { DetailPanel as Panel } from '@/components/admin/members/memberCardUi';

/**
 * « Ce que le club doit encore » et « Le mois prochain » — deux chiffres calculables depuis
 * toujours, affichés nulle part.
 *
 * ⚠️ Le chiffre COMPTABLE est l'argent encaissé d'avance (produits constatés d'avance), pas la
 * valeur de prestation. La distinction est écrite à l'écran, parce qu'elle n'est pas évidente :
 * un porte-monnaie « 200 € pour 180 € » à moitié consommé, ce sont 90 € d'argent et 100 € de
 * terrain à rendre — deux chiffres justes qui répondent à deux questions différentes.
 *
 * ⚠️ Les entrées et les euros ne s'additionnent JAMAIS : ils sont posés côte à côte, nommés,
 * et c'est seulement l'argent qui se totalise.
 */
export function CommitmentsPanels({ data }: { data: AccountingCommitments }) {
  const { th } = useTheme();
  const { prepaid, recurring } = data;
  const rienDeDu = prepaid.deferredCents === 0 && prepaid.entriesRemaining === 0 && prepaid.walletRemainingCents === 0;

  return (
    <>
      <Panel
        title="Ce qui est déjà payé, pas encore joué"
        tint={ACCENTS.apricot}
        action={prepaid.holders > 0 ? (
          <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
            {prepaid.holders} membre{prepaid.holders > 1 ? 's' : ''} concerné{prepaid.holders > 1 ? 's' : ''}
          </span>
        ) : undefined}
      >
        {rienDeDu ? (
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0 }}>
            Aucun carnet ni porte-monnaie en cours : tout ce qui a été vendu a été joué.
          </p>
        ) : (
          <>
            <TileRow>
              <StatTile
                label="Encaissé d’avance" value={fmtEuros(prepaid.deferredCents)} icon="wallet"
                tint={ACCENTS.apricot}
                hint="de l’argent déjà en caisse, contre une prestation à rendre"
              />
              <StatTile
                label="Entrées restantes" value={prepaid.entriesRemaining} icon="ticket"
                tint={ACCENTS.emerald}
                hint={prepaid.entriesRemaining > 0 ? 'sur les carnets en cours' : 'aucun carnet en cours'}
              />
              <StatTile
                label="Porte-monnaie" value={fmtEuros(prepaid.walletRemainingCents)} icon="card"
                tint={ACCENTS.cyan}
                hint="crédit encore utilisable par les membres"
              />
              {/* Libellé COURT : « Expire sous 30 j » se repliait sur deux lignes dans la
                  tuile, le « j » atterrissant seul sous le reste (vu en capture). */}
              <StatTile
                label="Expire bientôt"
                value={prepaid.expiringSoon.count === 0 ? '—' : fmtEuros(prepaid.expiringSoon.deferredCents)}
                icon="clock" tint={ACCENTS.coral}
                tone={prepaid.expiringSoon.count > 0 ? 'due' : 'neutral'}
                hint={prepaid.expiringSoon.count > 0
                  ? `${prepaid.expiringSoon.count} solde${prepaid.expiringSoon.count > 1 ? 's' : ''} à relancer sous 30 jours`
                  : 'rien n’expire dans les 30 jours'}
              />
            </TileRow>

            {/* La distinction argent / prestation n'est pas évidente : elle est écrite, pas
                seulement suggérée par la disposition des tuiles. */}
            <ChartNote>
              <span aria-hidden>💡</span>
              <span>
                « Encaissé d’avance » est ce que la caisse a reçu et n’a pas encore gagné : un
                carnet vendu 200 € et consommé de moitié y pèse 100 €. Les entrées et le crédit,
                à côté, disent ce qu’il reste à FAIRE JOUER — deux questions différentes, jamais
                le même total.
              </span>
            </ChartNote>

            {prepaid.expiringSoon.count > 0 && (
              <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: tintInk(th.mode, ACCENTS.coral), fontWeight: 600 }}>
                {prepaid.expiringSoon.count} solde{prepaid.expiringSoon.count > 1 ? 's expirent' : ' expire'} dans
                les 30 jours. Passé la date, le membre perd son crédit — c’est le moment de
                l’appeler, pas après.
              </div>
            )}
          </>
        )}
      </Panel>

      <Panel title="Le mois prochain" tint={ACCENTS.violet}>
        {recurring.activeCount === 0 && recurring.pastDueCount === 0 ? (
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0 }}>
            Aucun abonnement en cours : tout le chiffre d’affaires se rejoue chaque mois.
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ ...moneyStyle(th, 'xl') }}>{fmtEuros(recurring.monthlyCents)}</span>
              <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>
                par mois, de {recurring.activeCount} abonné{recurring.activeCount > 1 ? 's' : ''}
              </span>
            </div>
            {/* ⚠️ La barre n'apparaît QUE s'il y a quelque chose à répartir. À une seule part —
                le cas de loin le plus fréquent, aucun impayé — elle est pleine à 100 % et se
                lit comme un séparateur violet, pas comme une mesure. Même défaut que la jauge
                de progression posée puis retirée du panneau d'attente le 2026-09-09. */}
            {recurring.pastDueCount > 0 && (
              <div style={{ marginTop: 12 }}>
                <SplitBar
                  slices={[
                    { key: 'ok', label: 'À jour', value: recurring.activeCount, color: ACCENTS.violet, display: String(recurring.activeCount) },
                    { key: 'due', label: 'Impayé', value: recurring.pastDueCount, color: DUE_TINT, display: String(recurring.pastDueCount) },
                  ]}
                />
              </div>
            )}
            {/* ⚠️ Un impayé n'est PAS un abonné perdu : Stripe relance, et la couverture des
                créneaux continue (elle dépend de la date, pas du statut). Le dire, sinon le
                club croit avoir perdu des abonnés qu'il a seulement à rappeler. */}
            <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
              {recurring.pastDueCount > 0 ? (
                <>
                  {recurring.pastDueCount} abonnement{recurring.pastDueCount > 1 ? 's sont' : ' est'} en
                  impayé et n’entre{recurring.pastDueCount > 1 ? 'nt' : ''} pas dans ce montant — leurs
                  créneaux restent couverts, c’est la facture qui coince.
                </>
              ) : (
                <>Ce que les abonnements en cours rapporteront le mois prochain, à effectif constant.</>
              )}
            </div>
          </>
        )}
      </Panel>
    </>
  );
}
