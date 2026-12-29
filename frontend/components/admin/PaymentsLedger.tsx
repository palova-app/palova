'use client';
import { useState } from 'react';
import { Payment, PaymentMethod, ParticipantBill } from '@/lib/api';
import { toCents, fmtEuros } from '@/lib/caisse/caisse';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { kicker, moneyStyle } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';

/**
 * La liste « Encaissements » d'une réservation — rendu UNIQUE, partagé par la page Caisse
 * (`/admin/encaissement`) et la modale du Planning.
 *
 * ⚠️ Les deux surfaces en portaient chacune une copie, et elles avaient DÉJÀ divergé : le
 * correctif du 2026-08-31 (total NET des remboursements, ligne remboursée barrée) n'avait été
 * posé que sur la page Caisse — la modale du planning additionnait toujours les montants BRUTS,
 * donc annoncait « Total 285 € » sur une réservation à 38 €. Même famille que les « DEUX grilles
 * jumelles » : ne pas refabriquer une seconde liste.
 */

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Espèces', CARD: 'Carte', TRANSFER: 'Virement', ONLINE: 'En ligne', OTHER: 'Autre',
  VOUCHER: 'Ticket CE', CHEQUE: 'Chèque', CLUB: 'Au club', PACK_CREDIT: 'Carnet',
  WALLET: 'Porte-monnaie', MEMBER: 'Abo / Membre', SUBSCRIPTION: 'Abonnement',
};
const METHOD_ICON: Record<PaymentMethod, IconName> = {
  CASH: 'euro', CARD: 'card', TRANSFER: 'arrowR', ONLINE: 'card', OTHER: 'euro',
  VOUCHER: 'ticket', CHEQUE: 'ticket', CLUB: 'home', PACK_CREDIT: 'ticket',
  WALLET: 'euro', MEMBER: 'user', SUBSCRIPTION: 'user',
};

/**
 * Combien de lignes restent dépliées. 4 = la taille d'un roster de padel : le cas ordinaire —
 * une ligne par joueur — n'est donc JAMAIS replié, et seul l'empilement (remboursements,
 * couvertures d'abonnement reposées, règlements corrigés) l'est.
 */
export const LEDGER_VISIBLE = 4;

const netCents = (p: Payment) => toCents(p.amount) - toCents(p.refundedAmount ?? '0');

function fmtHM(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
}

interface Props {
  payments: Payment[];
  /** Pour nommer le joueur d'une ligne attribuée ; une ligne sans `participantId` dit « Réservation ». */
  participants: ParticipantBill[];
  tz: string;
  onReceipt: (p: Payment) => void;
  /** Planning seulement : « annuler » (rembourser) une ligne. Absent ⇒ pas de bouton. */
  onCancel?: (p: Payment) => void;
  busy?: boolean;
}

export function PaymentsLedger({ payments, participants, tz, onReceipt, onCancel, busy }: Props) {
  const { th } = useTheme();
  const [expanded, setExpanded] = useState(false);

  if (payments.length === 0) return null;

  // ⚠️ Total NET des remboursements, sur TOUTES les lignes — jamais sur les seules visibles :
  // ce qui est encaissé, c'est ce qui reste après remboursement, et replier n'efface pas de l'argent.
  const totalC = payments.reduce((s, p) => s + netCents(p), 0);

  const hiddenCount = expanded ? 0 : Math.max(0, payments.length - LEDGER_VISIBLE);
  const hidden = payments.slice(0, hiddenCount);
  const shown  = payments.slice(hiddenCount);
  const hiddenC = hidden.reduce((s, p) => s + netCents(p), 0);

  return (
    <div style={{ marginTop: 22 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <span style={kicker(th)}>Encaissements</span>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
          Total <b style={{ ...moneyStyle(th, 'inline'), fontWeight: 700 }}>{fmtEuros(totalC)}</b>
        </span>
      </div>
      <div>
        {/* Le repli porte SON sous-total : lignes visibles + repliées = le total ci-dessus. */}
        {hiddenCount > 0 && (
          <button type="button" onClick={() => setExpanded(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '9px 2px',
              border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left',
            }}>
            <span style={{ width: 30, height: 30, borderRadius: 9, flexShrink: 0, background: th.surface2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="chevR" size={16} color={th.textMute} style={{ transform: 'rotate(90deg)' }} />
            </span>
            <span style={{ ...moneyStyle(th, 'md', 'mute'), minWidth: 62 }}>{fmtEuros(hiddenC)}</span>
            <span style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>
              Voir {hiddenCount === 1 ? "l'encaissement précédent" : `les ${hiddenCount} encaissements précédents`}
            </span>
          </button>
        )}
        {shown.map((p, i) => {
          const payer = p.participantId ? participants.find((b) => b.id === p.participantId) : null;
          // Un joueur inscrit, sinon le nom de la place payée (« Joueur 3 », cf. `placeTag`).
          // Seuls les paiements faits avant ce nom de place restent sur « Réservation ».
          const who = payer ? `${payer.firstName} ${payer.lastName}` : (p.payerName || null);
          const grossC    = toCents(p.amount);
          const refundedC = toCents(p.refundedAmount ?? '0');
          return (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 2px', borderTop: i === 0 && hiddenCount === 0 ? 'none' : `1px solid ${th.line}` }}>
              <span style={{ width: 30, height: 30, borderRadius: 9, flexShrink: 0, background: th.surface2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={METHOD_ICON[p.method]} size={16} color={th.textMute} />
              </span>
              {/* ⚠️ Une ligne remboursée se lisait EXACTEMENT comme une ligne encaissée :
                  rien ne la distinguait, et le club croyait avoir reçu cet argent. */}
              <span style={{ ...moneyStyle(th, 'md'), minWidth: 62, ...(refundedC >= grossC ? { color: th.textFaint, textDecoration: 'line-through' } : {}) }}>{fmtEuros(grossC)}</span>
              <span style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 14, color: th.textMute, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {who
                  ? <><span style={{ color: th.text, fontWeight: 600 }}>{who}</span> · {p.note || METHOD_LABEL[p.method]}</>
                  : <><span style={{ color: th.textFaint }}>Réservation</span> · {p.note || METHOD_LABEL[p.method]}</>}
                {refundedC > 0 && (
                  <span style={{ color: th.due, fontWeight: 600 }}>
                    {' · '}{refundedC >= grossC ? 'remboursé' : `remboursé ${fmtEuros(refundedC)}`}
                  </span>
                )}
              </span>
              <span style={{ fontFamily: th.fontMono, fontSize: 11, color: th.textFaint }}>{fmtHM(p.createdAt, tz)}</span>
              {onCancel && netCents(p) > 0 && (
                <button type="button" disabled={busy} onClick={() => onCancel(p)}
                  style={{ border: 'none', background: 'transparent', cursor: busy ? 'default' : 'pointer', color: th.textFaint, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, textDecoration: 'underline', padding: '0 4px' }}>annuler</button>
              )}
              <button type="button" onClick={() => onReceipt(p)}
                style={{ border: 'none', boxShadow: `inset 0 0 0 1px ${th.line}`, background: 'transparent', color: th.textMute, borderRadius: 9, padding: '6px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>Reçu</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
