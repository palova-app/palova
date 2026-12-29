'use client';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { counterMethods, CounterMethod } from '@/lib/caisse/caisse';
import { humanError } from '@/lib/errors';
import { isMoneyMethod } from '@/lib/caisse/paymentMethods';
import { packageLabel } from '@/lib/caisse/packages';
import { eurosFromString } from '@/lib/caisse/payments';
import { Btn } from '@/components/ui/atoms';
import { PlayerPicker } from '@/components/admin/PlayerPicker';
import { SectionTitle } from '@/components/admin/ventes/SectionTitle';
import type { Member, PackageTemplate, SubscriptionPlan, MemberPackage, PaymentMethod, CreateMemberBody } from '@/lib/api';

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Espèces', CARD: 'Carte', TRANSFER: 'Virement', VOUCHER: 'Ticket CE', OTHER: 'Autre',
};
const SALE_METHODS: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'OTHER'];

export interface SellSelection {
  kind: 'package' | 'subscription';
  id: string;
  method: PaymentMethod;
  note?: string;
  voucherRef?: string;
  voucherIssuer?: string;
}

interface Offer {
  key: string; kind: 'package' | 'subscription'; id: string; name: string; price: string; suffix?: string;
  /** Prix de catalogue, posé seulement quand on encaisse MOINS (saison entamée, au prorata). */
  fullPrice?: string;
  validity?: string;
  available?: boolean;
}

const TOAST_MS = 3500;

/** Panneau de vente unifié : un seul acheteur, carnets ET abonnements groupés. */
export function SellPanel({ members, templates, plans, buyer, buyerPackages, busy, pickerBusy, onPickBuyer, onClear, onCreate, onSell, initialKey, enhanced = false, quickMethods, customMethods, payAtClubOnly, timezone = 'Europe/Paris' }: {
  enhanced?: boolean;
  quickMethods?: PaymentMethod[];
  customMethods?: string[];
  payAtClubOnly?: boolean;
  timezone?: string;
  members: Member[];
  templates: PackageTemplate[];
  plans: SubscriptionPlan[];
  buyer: Member | null;
  buyerPackages: MemberPackage[];
  busy: boolean;
  /** sélection/création de l'acheteur en cours (distinct de `busy` = encaissement de la vente). */
  pickerBusy?: boolean;
  onPickBuyer: (m: Member) => void;
  onClear: () => void;
  onCreate: (body: CreateMemberBody) => Promise<{ tempPassword: string | null; existed: boolean }>;
  onSell: (sel: SellSelection) => void | Promise<boolean | void>;
  /** Offre présélectionnée (`subscription:<id>` / `package:<id>`) — le bouton « Encaisser »
   *  d'une pré-inscription acceptée arrive ici avec l'acheteur ET l'offre déjà choisis. */
  initialKey?: string;
}) {
  const { th } = useTheme();
  const [selKey, setSelKey] = useState(initialKey ?? '');
  const [previousInitialKey, setPreviousInitialKey] = useState(initialKey);
  if (initialKey !== previousInitialKey) {
    setPreviousInitialKey(initialKey);
    if (initialKey) setSelKey(initialKey);
  }
  const [methodKey, setMethodKey] = useState('CASH:Espèces');
  const methods: CounterMethod[] = enhanced ? (payAtClubOnly ? [{ kind: 'standard', method: 'CLUB', label: 'Au club' }] : counterMethods(quickMethods, customMethods).filter(m => isMoneyMethod(m.method))) : SALE_METHODS.map(method => ({ kind: 'standard', method, label: METHOD_LABEL[method] }));
  const chosenMethod = methods.find(m => `${m.method}:${m.label}` === methodKey) ?? methods[0];
  const method = chosenMethod?.method;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'package' | 'subscription'>('all');
  const [localError, setLocalError] = useState('');
  const selling = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [ref, setRef] = useState('');
  const [issuer, setIssuer] = useState('');
  const [refError, setRefError] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const packageOffers: Offer[] = templates.map((t) => ({ key: `package:${t.id}`, kind: 'package', id: t.id, name: t.name, price: t.price,
    validity: t.validityDays ? `Valable ${t.validityDays} jours après l’achat` : 'Sans limite de validité', available: t.isActive !== false }));
  // Les offres reconduites se souscrivent EN LIGNE uniquement : elles exigent une carte
  // enregistrée et un prélèvement Stripe, que la caisse ne peut pas mettre en place. Le
  // serveur les refuse déjà (PLAN_NOT_SELLABLE) ; on les retire d'ici pour ne pas proposer
  // un geste voué à l'échec — mais on dit combien et pourquoi, une disparition muette
  // étant indiscernable d'un bug côté club.
  // Le test porte sur RECURRING, pas sur ONE_OFF : un mode absent ou inconnu doit rester
  // VENDABLE au comptoir plutôt que de faire disparaître toute la liste. Le serveur reste
  // le juge — il refuse le reconduit quoi qu'il arrive.
  const counterPlans = plans.filter((p) => p.billingMode !== 'RECURRING');
  const hiddenRecurringCount = plans.length - counterPlans.length;
  // Le montant affiché est celui qu'encaissera le serveur AUJOURD'HUI (`priceNow`) : sur une
  // saison entamée au prorata, annoncer le prix de catalogue faisait encaisser 175,97 € sous
  // un bouton « 190 € ». Le serveur reste seul juge, ce n'est que l'affichage de son calcul.
  const planOffers: Offer[] = counterPlans.map((p) => {
    const now = p.priceNow ?? p.periodPrice;
    const prorated = Number(now) !== Number(p.periodPrice);
    return {
      key: `subscription:${p.id}`, kind: 'subscription', id: p.id, name: p.name, price: now,
      suffix: prorated ? undefined : (p.periodMonths === 1 ? '/mois' : `/${p.periodMonths} mois`),
      fullPrice: prorated ? p.periodPrice : undefined,
      validity: p.fixedEndAt ? `Valable jusqu’au ${new Date(p.fixedEndAt).toLocaleDateString('fr-FR', { timeZone: timezone })}` : `Valable ${p.periodMonths ?? 1} mois`,
      available: p.counterSellable !== false,
    };
  });
  const selected = [...packageOffers, ...planOffers].find((o) => o.key === selKey) ?? null;
  const visible = (o: Offer) => !enhanced || ((category === 'all' || o.kind === category) && o.name.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));

  const card = { background: th.surface, borderRadius: 16, padding: 18, boxShadow: th.shadow } as const;
  const groupLabel = { fontFamily: th.fontMono, fontSize: 10, fontWeight: 600 as const, letterSpacing: 0.5, textTransform: 'uppercase' as const, color: th.textFaint, margin: '10px 0 6px' };
  const input = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 } as const;

  const offerRow = (o: Offer) => {
    const active = o.key === selKey;
    return (
      <button key={o.key} type="button" aria-pressed={active} disabled={busy || submitting || (enhanced && o.available === false)} onClick={() => { setSelKey(o.key); setRefError(false); }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left',
          border: 'none', boxShadow: active ? `inset 0 0 0 1.5px ${th.accent}` : `inset 0 0 0 1px ${th.line}`,
          background: active ? `${th.accent}12` : th.bg, color: th.text,
          borderRadius: 11, padding: '10px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, marginBottom: 6 }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontWeight: 600 }}>{o.name}</span>
          {enhanced && <span style={{ fontSize: 12, color: th.textMute }}>{o.validity}{o.available === false ? ' · Indisponible à la vente aujourd’hui' : ''}</span>}
          {o.fullPrice && (
            <span style={{ fontSize: 12, color: th.textMute }}>
              Saison entamée, au prorata · au lieu de {eurosFromString(o.fullPrice)}
            </span>
          )}
        </span>
        <span style={{ fontFamily: th.fontDisplay, fontSize: 14, color: active ? th.accentInk : th.textMute, fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', letterSpacing: -0.2 }}>
          {eurosFromString(o.price)}{o.suffix ?? ''}
        </span>
      </button>
    );
  };

  const sell = async () => {
    if (!selected || !buyer || !chosenMethod || busy || selling.current || (enhanced && selected.available === false)) return;
    if (method === 'VOUCHER' && !ref.trim()) { setRefError(true); return; }
    selling.current = true; setSubmitting(true); setLocalError('');
    try {
    const soldName = selected.name;
    const soldTo = `${buyer.firstName} ${buyer.lastName}`;
    // On ne vide la sélection (offre + réf ticket) que si la vente n'a PAS échoué,
    // pour que l'utilisateur puisse réessayer sans tout ressaisir.
    const ok = await onSell({
      kind: selected.kind, id: selected.id, method: chosenMethod.method, ...(chosenMethod.note ? { note: chosenMethod.note } : {}),
      voucherRef: method === 'VOUCHER' ? ref.trim() : undefined,
      voucherIssuer: method === 'VOUCHER' ? issuer.trim() || undefined : undefined,
    });
    if (ok !== false) {
      setSelKey(''); setRef(''); setIssuer(''); setRefError(false);
      onClear(); // prêt pour le client suivant
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast(`${soldName} → ${soldTo}`);
      toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
    }
    } catch (e) { setLocalError(humanError(e)); }
    finally { selling.current = false; setSubmitting(false); }
  };

  return (
    <div style={card}>
      <SectionTitle icon="cart" accent={enhanced ? th.accent : ACCENTS.emerald}>Vendre à un membre</SectionTitle>
      {localError && <div role="alert">{localError}</div>}
      {enhanced && <div style={{ marginBottom: 18 }}>
        <label style={{ display: 'block', color: th.textMute }}>Rechercher une offre
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} style={{ ...input, width: '100%', minHeight: 44, marginTop: 6 }} />
        </label>
        <div role="group" aria-label="Type d’offre" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          {([['all', 'Toutes les offres'], ['package', 'Carnets et cartes'], ['subscription', 'Abonnements']] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={category === key} onClick={() => setCategory(key)} style={{ ...input, minHeight: 44, color: category === key ? th.onAccent : th.text, background: category === key ? th.accent : th.bg }}>{label}</button>)}
        </div>
      </div>}
      <div style={{ marginBottom: 12 }}>
        <PlayerPicker
          members={members}
          value={buyer ? { firstName: buyer.firstName, lastName: buyer.lastName } : null}
          onSelect={onPickBuyer}
          onClear={() => { onClear(); setSelKey(''); }}
          onCreate={onCreate}
          busy={pickerBusy}
          placeholder="Cliquez pour voir les membres, ou tapez un nom…"
        />
      </div>

      {(buyer || enhanced) && (
        <>
          {buyerPackages.length > 0 && (
            <div style={{ marginBottom: 10, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
              Soldes actuels : {buyerPackages.map((p) => packageLabel(p)).join(' · ')}
            </div>
          )}

          {packageOffers.length > 0 && <div style={groupLabel}>Carnets &amp; cartes</div>}
          {packageOffers.filter(visible).map(offerRow)}
          {planOffers.length > 0 && <div style={groupLabel}>Abonnements</div>}
          {planOffers.filter(visible).map(offerRow)}
          {enhanced && ![...packageOffers, ...planOffers].some(visible) && <p>Aucune offre ne correspond.</p>}
          {hiddenRecurringCount > 0 && (
            <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, padding: '6px 2px' }}>
              {hiddenRecurringCount} offre{hiddenRecurringCount > 1 ? 's' : ''} à reconduction
              automatique — souscription en ligne uniquement, par le joueur.
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '12px 0' }}>
            {methods.map((m) => (
              <button key={`${m.method}:${m.label}`} type="button" aria-pressed={chosenMethod === m} disabled={busy || submitting} onClick={() => { setMethodKey(`${m.method}:${m.label}`); setRefError(false); }}
                style={{ border: `1px solid ${chosenMethod === m ? th.accent : th.line}`, background: chosenMethod === m ? th.accent : 'transparent',
                  color: chosenMethod === m ? th.onAccent : th.text, minHeight: enhanced ? 44 : undefined, borderRadius: 999, padding: '5px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>
                {m.label}
              </button>
            ))}
          </div>

          {method === 'VOUCHER' && (
            <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <input type="text" value={ref} onChange={(e) => { setRef(e.target.value); setRefError(false); }} placeholder="N° du ticket"
                style={{ ...input, flex: 1, minWidth: 120, border: `1px solid ${refError ? ACCENTS.coral : th.line}` }} />
              <input type="text" value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="ANCV…" style={{ ...input, width: 110 }} />
            </div>
          )}

          {enhanced && selected && <p style={{ color: th.text }}>À régler aujourd’hui : <strong>{eurosFromString(selected.price)}</strong></p>}
          {enhanced && methods.length === 0 && <p role="status">Aucun moyen d’encaissement autorisé pour une vente. Vérifiez les réglages du club.</p>}
          <Btn type="button" icon="check" onClick={sell} disabled={busy || submitting || !buyer || !selected || !chosenMethod || (enhanced && selected.available === false)}>
            {busy || submitting ? 'Enregistrement…' : selected ? `Encaisser ${eurosFromString(selected.price)}${selected.suffix ?? ''}` : 'Encaisser'}
          </Btn>
        </>
      )}

      {toast && (
        <div role="status" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 55, width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 10, background: th.text, color: th.bg, borderRadius: 12, padding: '11px 16px', fontSize: 12.5, fontWeight: 600, boxShadow: th.shadow }}>
          <span aria-hidden="true">✓</span>
          <span style={{ flex: 1 }}>Vendu · {toast}</span>
        </div>
      )}
    </div>
  );
}
