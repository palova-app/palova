'use client';
import { activityTint } from '@/lib/theme/activityTheme';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, moneyStyle, tintInk } from '@/lib/theme/theme';
import { MemberHistory } from '@/lib/api';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { Icon } from '@/components/ui/Icon';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ColumnChart, SplitBar, ChartNote } from '@/components/admin/stats/MiniCharts';
import { PaymentMethodChart } from '@/components/admin/stats/PaymentMethodChart';
import { DetailPanel as Panel } from '@/components/admin/members/memberCardUi';
import { spendByMonth, typeBreakdown, moneyPace, outstandingRows, comparePeriods } from '@/lib/admin/memberInsights';
import { methodLabel, RESERVATION_TYPE_LABELS, type ReservationType } from '@/lib/admin/memberStats';

/**
 * Onglet « Finances » de la fiche membre : CE QU'IL VAUT pour le club.
 *
 * ⚠️ Les totaux restent ceux du serveur (`finance.totalSpent`, `averageBasket`, `outstanding`) :
 * ce fichier ne fait que les DÉCOMPOSER (par mois, par type) et les mettre en rythme. Refaire
 * un total ici, c'est se condamner à deux chiffres qui se contredisent à 40 px d'écart.
 * ⚠️ Un montant s'écrit d'UNE façon (`moneyStyle`, `fmtEuros`), toujours tabulaire.
 */


const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export function MemberFinanceTab({
  data, now, onCollect, onPkgAction,
}: {
  data: MemberHistory;
  now: Date;
  onCollect: () => void;
  onPkgAction: (mode: 'recharge' | 'adjust', bal: MemberHistory['finance']['prepaid']['balances'][number]) => void;
}) {
  const { th } = useTheme();
  const TYPE_TINTS: Record<string, string> = {
    COURT: ACCENTS.blue, COACHING: activityTint('lesson', th.mode, th.text),
    TOURNAMENT: activityTint('tournament', th.mode, th.text), EVENT: activityTint('event', th.mode, th.text),
  };
  const { finance, loyalty } = data;

  const totalCents = toCents(finance.totalSpent);
  const dueCents = toCents(finance.outstanding);
  const months = spendByMonth(finance.revenueByMonth, now, 12);
  const pace = moneyPace(months, totalCents, loyalty.tenureDays);
  const byType = typeBreakdown(data.reservations);
  const due = outstandingRows(data.reservations);
  const trend = comparePeriods(data.reservations, now, 90);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TileRow>
        <StatTile
          label="Total dépensé" value={fmtEuros(totalCents)} icon="euro" tone="accent"
          hint={<>depuis le {fmtDate(data.member.since)}</>}
        />
        <StatTile
          label="Par mois" value={fmtEuros(pace.perMonthCents ?? 0)} icon="repeat" tint={ACCENTS.emerald}
          hint={<>moyenne sur {pace.monthsCounted} mois d’ancienneté</>}
        />
        <StatTile
          label="Panier moyen" value={fmtEuros(toCents(finance.averageBasket))} icon="cart" tint={ACCENTS.cyan}
          hint="par réservation réglée"
        />
        <StatTile
          label="Sur 90 jours" value={fmtEuros(trend.spend.current)} icon="chart" tint={ACCENTS.violet}
          hint={trend.spend.previous > 0 ? <>contre {fmtEuros(trend.spend.previous)} aux 90 j précédents</> : 'première période mesurée'}
          trend={trend.spend.deltaPct != null ? {
            value: `${Math.abs(trend.spend.deltaPct)} %`, up: trend.spend.deltaPct >= 0, since: 'vs 90 j précédents',
          } : undefined}
        />
        <StatTile
          label="Reste dû" value={fmtEuros(dueCents)} icon="wallet" tint={ACCENTS.coral}
          tone={dueCents > 0 ? 'due' : 'good'}
          hint={dueCents > 0 ? `sur ${due.length} réservation${due.length > 1 ? 's' : ''}` : 'soldé'}
        />
      </TileRow>

      <Panel
        title="Ce qu’il dépense, mois par mois"
        tint={ACCENTS.emerald}
        action={pace.bestMonth ? (
          <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
            record : {pace.bestMonth.label} {fmtEuros(pace.bestMonth.cents)}
          </span>
        ) : undefined}
      >
        {/* ⚠️ La ligne de repère porte EXACTEMENT le chiffre de la tuile « Par mois » : deux
            moyennes du même argent (l'une sur les mois affichés, l'autre sur les mois
            d'ancienneté) se lisaient comme une contradiction à 300 px d'écart. Une notion,
            un chiffre. */}
        <ColumnChart
          data={months.map((m) => ({
            key: m.key, label: m.label,
            title: `${m.label} : ${fmtEuros(m.cents)}`,
            parts: [{ key: 'net', value: m.cents, color: th.accent, label: 'Encaissé' }],
          }))}
          formatValue={fmtEuros}
          average={pace.perMonthCents}
          averageLabel={`moy. ${fmtEuros(pace.perMonthCents ?? 0)}`}
          emptyLabel="Aucun encaissement à ce jour."
        />
        <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
          Encaissements nets, à la date du paiement. Un mois muet reste une colonne vide : le
          creux doit se voir.
        </div>
      </Panel>

      <div className="mb-split">
        {/* ⚠️ Aucune phrase ne redit ici le moyen de paiement dominant : l'anneau le classe
            déjà, et le nom écrit deux fois dans la même carte ne serait qu'un doublon de plus
            à départager (pour l'œil comme pour un test). */}
        <Panel title="Comment il paie" tint={ACCENTS.blue}>
          <PaymentMethodChart byMethod={finance.paymentsByMethod} />
        </Panel>

        <Panel title="Où va son argent" tint={ACCENTS.violet}>
          <SplitBar
            slices={byType.map((t) => ({
              key: t.type, label: RESERVATION_TYPE_LABELS[t.type as ReservationType] ?? t.type,
              value: t.cents, color: TYPE_TINTS[t.type] ?? th.accentInk, display: fmtEuros(t.cents),
            }))}
            emptyLabel="Rien de payé pour l’instant."
          />
          <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {byType.map((t) => (
              <li key={t.type} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                <span style={{ color: th.text, fontWeight: 600 }}>{RESERVATION_TYPE_LABELS[t.type as ReservationType] ?? t.type}</span>
                <span>{t.count} réservation{t.count > 1 ? 's' : ''}</span>
                <span style={{ marginLeft: 'auto', ...moneyStyle(th, 'md') }}>{fmtEuros(Math.round(t.cents / Math.max(1, t.count)))}</span>
                <span style={{ fontSize: 11.5, color: th.textFaint }}>/ résa</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {due.length > 0 && (
        <Panel
          title="Reste à encaisser"
          tint={ACCENTS.coral}
          action={(
            <button onClick={onCollect} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.accentInk }}>
              Encaisser →
            </button>
          )}
        >
          {/* « 25 € dus » ne dit pas SUR QUOI : au comptoir, c'est la première question du
              membre, et la fiche ne savait pas y répondre. */}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {due.slice(0, 8).map((r) => (
              <li key={r.id} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
                borderBottom: `1px solid ${th.line}`, fontFamily: th.fontUI, fontSize: 13,
              }}>
                <Icon name="calendar" size={15} color={th.textFaint} />
                <span style={{ color: th.text }}>{fmtDateTime(r.startTime)}</span>
                <span style={{ color: th.textMute }}>· {r.resourceName}</span>
                <span style={{ marginLeft: 'auto', ...moneyStyle(th, 'md', 'due') }}>{fmtEuros(r.remainingCents)}</span>
              </li>
            ))}
          </ul>
          {/* ⚠️ Le total du pied est la SOMME DES LIGNES, pas `finance.outstanding` : la tuile
              porte déjà le total du serveur, et deux chiffres censés être le même doivent
              venir du même calcul là où ils se touchent. */}
          {due.length > 8 && (
            <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginTop: 10 }}>
              et {due.length - 8} autre{due.length - 8 > 1 ? 's' : ''} — total {fmtEuros(due.reduce((s, r) => s + r.remainingCents, 0))}.
            </div>
          )}
        </Panel>
      )}

      <Panel title="Prépayé (carnets / porte-monnaie)" tint={ACCENTS.apricot}>
        {finance.prepaid.balances.length === 0 ? (
          <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, margin: 0 }}>Aucune formule prépayée.</p>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {finance.prepaid.balances.map((b) => {
              const expired = !!b.expiresAt && new Date(b.expiresAt).getTime() < now.getTime();
              const entries = b.kind === 'ENTRIES';
              const low = entries && (b.creditsRemaining ?? 0) > 0 && (b.creditsRemaining ?? 0) <= 2;
              const empty = entries ? (b.creditsRemaining ?? 0) === 0 : toCents(b.amountRemaining ?? '0') === 0;
              const tint = expired || empty ? th.textFaint : low ? ACCENTS.coral : ACCENTS.apricot;
              return (
                <div key={b.id} style={{
                  background: th.surface2, borderRadius: 14, padding: '12px 14px', minWidth: 196,
                  boxShadow: `inset 0 0 0 1px ${expired || empty ? th.line : `${tint}44`}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Icon name={entries ? 'ticket' : 'wallet'} size={15} color={tintInk(th.mode, tint)} />
                    <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text }}>{b.name}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, marginTop: 8 }}>
                    <span style={{ ...moneyStyle(th, 'xl', expired || empty ? 'mute' : 'neutral') }}>
                      {entries ? (b.creditsRemaining ?? 0) : fmtEuros(toCents(b.amountRemaining ?? '0'))}
                    </span>
                    {entries && <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, fontWeight: 600 }}>entrée{(b.creditsRemaining ?? 0) > 1 ? 's' : ''}</span>}
                  </div>
                  <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: expired ? th.danger : th.textFaint, marginTop: 4 }}>
                    acheté le {fmtDate(b.purchasedAt)}{b.expiresAt ? ` · ${expired ? 'expiré' : 'expire'} le ${fmtDate(b.expiresAt)}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 11, flexWrap: 'wrap' }}>
                    <button
                      aria-label={`Recharger ${b.name}`}
                      disabled={expired}
                      onClick={() => onPkgAction('recharge', b)}
                      title={expired ? 'Solde expiré — vendez une nouvelle offre' : undefined}
                      style={{ border: `1px solid ${th.line}`, background: th.surface, color: expired ? th.textFaint : th.text, borderRadius: 8, padding: '5px 10px', cursor: expired ? 'default' : 'pointer', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, opacity: expired ? 0.6 : 1 }}
                    >{expired ? 'Expiré' : 'Recharger'}</button>
                    <button
                      aria-label={`Corriger ${b.name}`}
                      onClick={() => onPkgAction('adjust', b)}
                      style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.textMute, borderRadius: 8, padding: '5px 10px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600 }}
                    >Corriger</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {finance.prepaid.consumption.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textMute, marginBottom: 8 }}>
              Dernières utilisations
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {finance.prepaid.consumption.slice(0, 12).map((c, i) => (
                <li key={i} style={{ display: 'flex', gap: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                  <span>{fmtDateTime(c.at)}</span>
                  <span>· {c.packageName}</span>
                  <span style={{ marginLeft: 'auto', fontWeight: 600, color: th.text }}>{methodLabel(c.method)} {fmtEuros(toCents(c.amount))}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      {totalCents === 0 && dueCents === 0 && (
        <ChartNote>
          <span aria-hidden>💡</span>
          <span>Aucun euro encaissé à son nom : soit il ne joue pas encore, soit ses réservations
            sont réglées par quelqu’un d’autre — l’onglet Activité dira lequel des deux.</span>
        </ChartNote>
      )}
    </div>
  );
}
