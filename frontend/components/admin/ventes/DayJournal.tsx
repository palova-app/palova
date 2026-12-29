'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { hhmm, isSalePayment, toCents, fmtEuros, paymentMethodLabel } from '@/lib/caisse/caisse';
import { eurosFromString } from '@/lib/caisse/payments';
import { Icon, IconName } from '@/components/ui/Icon';
import { SectionTitle } from '@/components/admin/ventes/SectionTitle';
import type { CaissePayment, PaymentMethod, Refund } from '@/lib/api';
// ⚠️ Source UNIQUE du partage argent / prépayé, alignée sur le backend par un test (la page
// Comptabilité lit la même : deux copies feraient dire deux choses au même club).
import { MONEY_METHODS, PREPAID_METHODS } from '@/lib/caisse/paymentMethods';

export type JournalFilter = 'all' | 'sales' | 'resa';

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Espèces', CARD: 'Carte', TRANSFER: 'Virement', ONLINE: 'En ligne', OTHER: 'Autre',
  VOUCHER: 'Ticket CE', CHEQUE: 'Chèque', CLUB: 'Au club', PACK_CREDIT: 'Carnet', WALLET: 'Porte-monnaie', MEMBER: 'Abo / Membre', SUBSCRIPTION: 'Abonnement',
};
const METHOD_ICON: Record<PaymentMethod, IconName> = {
  CASH: 'euro', CARD: 'card', TRANSFER: 'arrowR', ONLINE: 'card', OTHER: 'euro',
  VOUCHER: 'ticket', CHEQUE: 'ticket', CLUB: 'home', PACK_CREDIT: 'ticket', WALLET: 'wallet', MEMBER: 'user', SUBSCRIPTION: 'bolt',
};
/** Moyens qui ne sont PAS de l'argent reçu mais une couverture — leur ligne ne s'écrit pas
 *  comme un encaissement. Le carnet et le porte-monnaie, eux, consomment un prépayé déjà payé. */
const COVERAGE_LABEL: Partial<Record<PaymentMethod, string>> = {
  SUBSCRIPTION: "Couvert par l'abonnement",
  MEMBER: 'Couvert (membre)',
};

const FILTERS: { value: JournalFilter; label: string }[] = [
  { value: 'all', label: 'Tout' }, { value: 'sales', label: 'Ventes' }, { value: 'resa', label: 'Résas' },
];

function label(p: CaissePayment, tz: string): string {
  if (p.memberPackage) return `${p.memberPackage.user.firstName} ${p.memberPackage.user.lastName} · ${p.memberPackage.template.name}`;
  if (p.subscriptionSale) return `${p.subscriptionSale.user.firstName} ${p.subscriptionSale.user.lastName} · ${p.subscriptionSale.plan.name}`;
  if (p.reservation) {
    // Le payeur réel : un participant qui a réglé SA part (rejoint une partie ouverte) n'est
    // PAS l'organisateur — reservation.user resterait celui qui a réservé le terrain, pas lui.
    // `participant` disparaît si le joueur a depuis quitté la partie (lien coupé en base) : on
    // retombe alors sur `payerName`, l'instantané pris au moment du paiement.
    const nomParticipant = p.participant?.user ? `${p.participant.user.firstName} ${p.participant.user.lastName}` : null;
    const who = nomParticipant ?? p.payerName ?? (p.reservation.user ? `${p.reservation.user.firstName} ${p.reservation.user.lastName}` : 'Réservation');
    const slot = `${hhmm(p.reservation.startTime, tz)}–${hhmm(p.reservation.endTime, tz)}`;
    return `${who} · ${p.reservation.resource.name} · ${slot}`;
  }
  if (p.tournamentRegistration) return `${p.tournamentRegistration.captain.firstName} ${p.tournamentRegistration.captain.lastName} · ${p.tournamentRegistration.tournament.name}`;
  if (p.eventRegistration) return `${p.eventRegistration.user.firstName} ${p.eventRegistration.user.lastName} · ${p.eventRegistration.event.name}`;
  return p.payerName ?? 'Encaissement';
}

/** Journal horodaté du jour (filtrable) + carte « Compter la caisse ». */
export function DayJournal({ payments, tz, totalsByMethod, filter, onFilter, onReceipt, onRefund, busy, enhanced = false, refunds = [], salesOnly = false }: {
  salesOnly?: boolean;
  enhanced?: boolean;
  refunds?: Refund[];
  payments: CaissePayment[];
  tz: string;
  totalsByMethod: Partial<Record<PaymentMethod, string>>;
  filter: JournalFilter;
  onFilter: (f: JournalFilter) => void;
  onReceipt: (p: CaissePayment) => void;
  onRefund: (p: CaissePayment) => void;
  busy: boolean;
}) {
  const { th } = useTheme();
  const card = { background: th.surface, borderRadius: 16, padding: 18, boxShadow: th.shadow } as const;
  const shown = payments.filter((p) => (salesOnly || filter === 'sales' ? isSalePayment(p) : filter === 'all' || !isSalePayment(p)));

  // Teinte de la tuile-icône : CB = accent du club, espèces = emerald, tickets/chèques = apricot,
  // virement = cyan ; prépayé et le reste = tuile neutre (pas d'argent qui rentre / cas divers).
  const tintOf = (m: PaymentMethod): string | null =>
    m === 'CARD' || m === 'ONLINE' ? th.accent
    : m === 'CASH' ? ACCENTS.emerald
    : m === 'VOUCHER' || m === 'CHEQUE' ? ACCENTS.apricot
    : m === 'TRANSFER' ? ACCENTS.cyan
    : null;

  const methodTile = (m: PaymentMethod) => {
    const c = tintOf(m);
    return (
      <span aria-hidden="true" style={{
        width: 34, height: 34, borderRadius: 11, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: c ? (th.mode === 'floodlit' ? `${c}24` : `${c}40`) : th.surface2,
      }}>
        <Icon name={METHOD_ICON[m]} size={16} color={c ? (th.mode === 'floodlit' ? c : th.ink) : th.textMute} />
      </span>
    );
  };

  const ghostBtn = {
    border: `1px solid ${th.line}`, background: 'transparent', borderRadius: 9, padding: '4px 10px',
    fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' as const,
  };

  const totalChips = (methods: PaymentMethod[]) =>
    methods
      .map((m) => ({ m, v: totalsByMethod[m] }))
      .filter((x): x is { m: PaymentMethod; v: string } => x.v != null && toCents(x.v) !== 0);

  const moneyChips = totalChips(MONEY_METHODS);
  const prepaidChips = totalChips(PREPAID_METHODS);

  return (
    <div className={enhanced ? 'cash-day-journal' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {enhanced && <style>{`.cash-day-journal button { min-height: 44px; }`}</style>}
      <div style={card}>
        <SectionTitle icon="clock" accent={th.accent} right={!salesOnly &&
          <div style={{ display: 'flex', gap: 4, background: th.surface2, borderRadius: 10, padding: 3 }}>
            {FILTERS.map((f) => (
              <button key={f.value} type="button" onClick={() => onFilter(f.value)}
                style={{ border: 'none', cursor: 'pointer', borderRadius: 8, padding: '5px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                  background: filter === f.value ? th.surface : 'transparent', color: filter === f.value ? th.text : th.textMute, boxShadow: filter === f.value ? th.shadow : 'none' }}>
                {f.label}
              </button>
            ))}
          </div>
        }>{salesOnly ? 'Ventes du jour' : 'Journal du jour'}</SectionTitle>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {shown.map((p) => {
            const refunded = toCents(p.refundedAmount ?? '0');
            const isFullyRefunded = p.status === 'REFUNDED';
            // Une COUVERTURE (abonnement, membre) n'est pas un encaissement : aucun argent n'a
            // changé de main, elle ne compte pas dans la caisse (hors `MONEY_METHODS`). Montant en
            // gras + « Rembourser » + « Reçu » la faisaient passer pour de l'argent reçu. Son seul
            // geste est de l'annuler — le même chemin que le remboursement, qui la marque
            // renoncée (`coverageWaived`) pour que le balayage ne la repose pas.
            const coverageLabel = COVERAGE_LABEL[p.method];
            return (
              // ⚠️ `flexWrap` obligatoire : la rangée porte six enfants, dont quatre en
              // `whiteSpace: nowrap`. Sans elle, sous ~600 px la colonne du milieu est écrasée
              // à zéro et les libellés se SUPERPOSENT — le journal devenait illisible sur
              // téléphone (constaté au balayage du 2026-08-10). Le groupe d'actions ci-dessous
              // descend alors d'un bloc au lieu de se chevaucher.
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '10px 0', borderTop: `1px solid ${th.line}`, opacity: isFullyRefunded ? 0.6 : 1 }}>
                {methodTile(p.method)}
                <div style={{ flex: '1 1 150px', minWidth: 0 }}>
                  <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 650, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label(p, tz)}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 1, fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
                    <span style={{ fontFamily: th.fontMono, fontSize: 11 }}>{hhmm(p.createdAt, tz)}</span>
                    {/* Ligne d'UN encaissement → le nom du moyen nommé par le club (OTHER + note).
                        Les totaux par moyen plus bas restent, eux, agrégés par moyen d'enum. */}
                    <span>· {paymentMethodLabel(p.method, p.note)}{p.voucherRef ? ` · ${p.voucherRef}` : ''}</span>
                  </div>
                </div>
                {/* Montant et actions restent SOLIDAIRES : ils descendent ensemble, jamais
                    un montant seul sur une ligne et son bouton sur la suivante. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginLeft: 'auto' }}>
                  {refunded > 0 && (
                    <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: ACCENTS.coral, background: `${ACCENTS.coral}22`, borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' }}>
                      remboursé {fmtEuros(refunded)}
                    </span>
                  )}
                  {coverageLabel ? (
                    <>
                      <span style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.textMute, background: th.surface2, borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{coverageLabel}</span>
                      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                        textDecoration: isFullyRefunded ? 'line-through' : 'none' }}>{eurosFromString(p.amount)}</span>
                      {!isFullyRefunded && (
                        <button type="button" onClick={() => onRefund(p)} disabled={busy}
                          style={{ ...ghostBtn, color: th.text, cursor: busy ? 'default' : 'pointer' }}>
                          Annuler la couverture
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <b style={{ fontFamily: th.fontDisplay, fontSize: 14.5, fontWeight: 700, letterSpacing: -0.2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                        color: isFullyRefunded ? th.textMute : th.text, textDecoration: isFullyRefunded ? 'line-through' : 'none' }}>{eurosFromString(p.amount)}</b>
                      {!isFullyRefunded && (
                        <button type="button" onClick={() => onRefund(p)} disabled={busy}
                          style={{ ...ghostBtn, color: th.text, cursor: busy ? 'default' : 'pointer' }}>
                          Rembourser
                        </button>
                      )}
                      <button type="button" onClick={() => onReceipt(p)} style={{ ...ghostBtn, color: th.textMute, cursor: 'pointer' }}>
                        Reçu
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {shown.length === 0 && <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, paddingTop: 6 }}>Aucun encaissement.</div>}
        </div>
      </div>

      {!salesOnly && <div style={card}>
        <SectionTitle icon="wallet" accent={enhanced ? th.accent : ACCENTS.apricot}>{enhanced ? 'Répartition des règlements' : 'Compter la caisse'}</SectionTitle>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {moneyChips.map(({ m, v }) => (
            <span key={m} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: '6px 13px', background: th.surface2, color: th.text }}>
              <Icon name={METHOD_ICON[m]} size={14} color={th.textMute} />
              {METHOD_LABEL[m]} {eurosFromString(v)}
            </span>
          ))}
          {moneyChips.length === 0 && <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>Aucune entrée d&apos;argent.</span>}
        </div>
        {prepaidChips.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: `1px solid ${th.line}` }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, alignSelf: 'center' }}>Consommations prépayées (pas d&apos;argent) :</span>
            {prepaidChips.map(({ m, v }) => (
              <span key={m} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, borderRadius: 999, padding: '4px 11px', background: 'transparent', color: th.textMute, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
                <Icon name={METHOD_ICON[m]} size={13} color={th.textFaint} />
                {METHOD_LABEL[m]} {eurosFromString(v)}
              </span>
            ))}
          </div>
        )}
      </div>}
      {enhanced && !salesOnly && refunds.length > 0 && <section aria-label="Remboursements du jour" style={card}>
        <SectionTitle icon="repeat" accent={th.accent}>Remboursements du jour</SectionTitle>
        {refunds.map(r => <div key={r.id} style={{ padding: '10px 0', borderTop: `1px solid ${th.line}`, display: 'flex', flexWrap: 'wrap', gap: 12, color: th.text, fontFamily: th.fontUI }}>
          <span>{hhmm(r.createdAt, tz)} · {paymentMethodLabel(r.method)} · {r.reason ?? 'Remboursement'}</span>
          <strong style={{ marginLeft: 'auto' }}>−{fmtEuros(toCents(r.amount))}</strong>
        </div>)}
      </section>}
    </div>
  );
}
