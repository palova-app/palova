'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import Link from 'next/link';
import { CashNavigation } from '@/components/admin/caisse/CashNavigation';
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { api, CaissePayment, CaisseSummary, Member, MemberPackage, PackageTemplate, CreateMemberBody, ClubAdminDetail, SubscriptionPlan } from '@/lib/api';
import { toCents, fmtEuros, validatePaymentAmount, trendSeries, TrendModel } from '@/lib/caisse/caisse';
// ⚠️ Jamais `(e as Error).message` en direct dans un bandeau : c'est ce qui affichait
// « Failed to fetch » au gérant quand le réseau toussait (cf. `lib/errors`).
import { humanError } from '@/lib/errors';
import { addDaysKey, frLongLabel, frWeekday } from '@/lib/agenda/calendar';
import { useClubDay } from '@/lib/useClubDay';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import { DateField } from '@/components/ui/DateField';
import { Receipt } from '@/components/admin/Receipt';
import { TrendKpis } from '@/components/admin/ventes/TrendKpis';
import { DayJournal, JournalFilter } from '@/components/admin/ventes/DayJournal';
import { SellPanel, SellSelection } from '@/components/admin/ventes/SellPanel';
import { DayClosePanel } from '@/components/admin/ventes/DayClosePanel';
import { SectionTitle } from '@/components/admin/ventes/SectionTitle';

const euro = (s: string | number) => `${Number(s).toFixed(2).replace('.', ',')} €`;

function paymentLabel(p: CaissePayment): string {
  if (p.memberPackage) return `${p.memberPackage.user.firstName} ${p.memberPackage.user.lastName} · ${p.memberPackage.template.name}`;
  if (p.subscriptionSale) return `${p.subscriptionSale.user.firstName} ${p.subscriptionSale.user.lastName} · ${p.subscriptionSale.plan.name}`;
  if (p.reservation) {
    // Le payeur réel : un participant qui a réglé SA part (rejoint une partie ouverte) n'est
    // PAS l'organisateur — reservation.user resterait celui qui a réservé le terrain, pas lui.
    // `participant` disparaît si le joueur a depuis quitté la partie (lien coupé en base) : on
    // retombe alors sur `payerName`, l'instantané pris au moment du paiement.
    const nomParticipant = p.participant?.user ? `${p.participant.user.firstName} ${p.participant.user.lastName}` : null;
    const who = nomParticipant ?? p.payerName ?? (p.reservation.user ? `${p.reservation.user.firstName} ${p.reservation.user.lastName}` : 'Réservation');
    return `${who} · ${p.reservation.resource.name}`;
  }
  return p.payerName ?? 'Encaissement';
}

export function CaisseWorkspace({ requestedView }: { requestedView: 'day' | 'sales' }) {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const tz = club?.timezone ?? 'Europe/Paris';
  const view = requestedView === 'sales' && club?.cashUi?.sales ? 'sales' : requestedView === 'day' && club?.cashUi?.day ? 'day' : 'legacy';

  const today = useClubDay(tz);
  const [date, setDate]       = useState(today);
  const scope = `${clubId}:${date}:${view}:${token}`;
  const currentScope = useRef(scope);
  useLayoutEffect(() => { currentScope.current = scope; }, [scope]);
  const [caisseData, setCaisse]   = useState<CaisseSummary | null>(null);
  const [outstanding, setOut] = useState('0.00');
  const [vouchers, setVouchers] = useState<CaissePayment[]>([]);
  const [trend, setTrend]     = useState<TrendModel | null>(null);
  const [filter, setFilter]   = useState<JournalFilter>('all');
  const [error, setError]     = useState<string | null>(null);
  const [busy, setBusy]       = useState(false);
  const writing = useRef(false);
  const loadSeq = useRef(0);
  const buyerSeq = useRef(0);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const loading = loadedScope !== scope;
  const caisse = !loading && dataScope === scope ? caisseData : null;
  const [clubDetail, setClubDetail] = useState<ClubAdminDetail | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<CaissePayment | null>(null);
  const [members, setMembers]     = useState<Member[]>([]);
  const [templates, setTemplates] = useState<PackageTemplate[]>([]);
  const [plans, setPlans]         = useState<SubscriptionPlan[]>([]);
  const [buyer, setBuyer]         = useState<Member | null>(null);
  const [buyerPackages, setBuyerPackages] = useState<MemberPackage[]>([]);
  // Arrivée depuis une pré-inscription acceptée (`?buyer=<userId>&offer=<clé>`) : acheteur et offre
  // déjà choisis. Lu UNE fois ; l'acheteur n'est posé qu'une fois les membres chargés.
  const [prefill] = useState(() => {
    if (typeof window === 'undefined') return { buyer: null as string | null, offer: null as string | null };
    const q = new URLSearchParams(window.location.search);
    return { buyer: q.get('buyer'), offer: q.get('offer') };
  });
  const prefillDone = useRef(false);
  useEffect(() => {
    if (requestedView === 'day' && club?.cashUi?.day && (prefill.buyer || prefill.offer)) {
      window.location.replace(`/admin/ventes${window.location.search}`);
    }
  }, [requestedView, club?.cashUi?.day, prefill.buyer, prefill.offer]);
  const [refundTarget, setRefundTarget] = useState<CaissePayment | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  // Busy dédié au picker acheteur (distinct de `busy` = encaissement de la vente) : feedback
  // immédiat pendant l'aller-retour réseau de la sélection/création d'un acheteur.
  const [pickingBuyer, setPickingBuyer] = useState(false);
  // Le voile de « Rembourser / corriger » ne ferme que si le geste a COMMENCÉ sur lui : la
  // modale porte deux champs (montant, motif), et glisser sur le montant pour le remplacer
  // refermait tout (cf. `lib/useOverlayClose.ts`).
  const refundVeil = useOverlayClose(() => { setRefundTarget(null); setError(null); });

  const load = useCallback(async () => {
    if (!token || !clubId || currentScope.current !== scope) return;
    const seq = ++loadSeq.current;
    try {
      const startKey = addDaysKey(date, -7);
      const mEnd = { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) };
      const mStart = { y: Number(startKey.slice(0, 4)), m: Number(startKey.slice(5, 7)) };
      const sameMonth = mEnd.y === mStart.y && mEnd.m === mStart.m;
      const [c, resv, v, mem, tpl, detail, pls, ...sums] = await Promise.all([
        api.adminGetCaisse(clubId, date, token),
        api.adminGetReservations(clubId, { date }, token),
        view === 'legacy' ? api.adminGetVouchers(clubId, 'PENDING_REIMBURSEMENT', token) : Promise.resolve([]),
        api.adminGetMembers(clubId, token),
        api.adminGetPackageTemplates(clubId, token),
        api.adminGetClub(clubId, token),
        api.adminGetSubscriptionPlans(clubId, token),
        api.adminAccountingSummary(clubId, mEnd.y, mEnd.m, token),
        ...(sameMonth ? [] : [api.adminAccountingSummary(clubId, mStart.y, mStart.m, token)]),
      ]);
      if (seq !== loadSeq.current || currentScope.current !== scope) return;
      setError(null);
      setCaisse(c);
      setDataScope(scope);
      setOut(resv.summary.outstanding);
      setVouchers(v);
      setMembers(mem);
      setTemplates(tpl.filter((t) => t.isActive));
      setClubDetail(detail);
      setPlans(pls.filter((p) => p.isActive));
      setTrend(trendSeries(sums.flatMap((s) => s.byDay), date));
    } catch (e) { if (seq === loadSeq.current && currentScope.current === scope) setError(humanError(e)); }
    finally { if (seq === loadSeq.current && currentScope.current === scope) setLoadedScope(scope); }
  }, [token, clubId, date, view, scope]);

  useEffect(() => {
    const requestSequence = loadSeq;
    // Lecture réseau : les états sont posés après la réponse ou son erreur.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ready && token && clubId) void load();
    return () => { requestSequence.current++; };
  }, [ready, token, clubId, load]);

  const pickBuyer = async (m: Member) => {
    if (!token || !clubId) return;
    const seq = ++buyerSeq.current;
    setPickingBuyer(true);
    setBuyer(m);
    setBuyerPackages([]);
    try { const p = await api.adminGetMemberPackages(clubId, m.userId, token); if (seq === buyerSeq.current) setBuyerPackages(p); }
    catch (e) { if (seq === buyerSeq.current) setError(humanError(e)); }
    finally { if (seq === buyerSeq.current) setPickingBuyer(false); }
  };

  useEffect(() => {
    if (prefillDone.current || !prefill.buyer || members.length === 0) return;
    const m = members.find((x) => x.userId === prefill.buyer);
    if (!m) return;
    prefillDone.current = true;
    // Applique une seule fois le lien d'arrivée, puis charge les carnets du membre.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void pickBuyer(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, prefill.buyer]);

  // Création d'un joueur à la volée : crée le compte+adhésion (le back renvoie directement
  // la ligne membre — pas de `adminGetMembers` complet pour la retrouver), l'ajoute au
  // fichier-membres local, puis sélectionne le nouvel acheteur.
  const createBuyer = async (body: CreateMemberBody) => {
    if (!token || !clubId) return { tempPassword: null, existed: false };
    const r = await api.adminCreateMember(clubId, body, token);
    setMembers((cur) => [...cur, r.member]);
    await pickBuyer(r.member);
    return r;
  };

  const onSell = async (sel: SellSelection): Promise<boolean> => {
    if (!token || !clubId || !buyer || writing.current) return false;
    writing.current = true;
    setBusy(true);
    try {
      setError(null);
      const common = {
        method: sel.method, note: sel.note, payerName: `${buyer.firstName} ${buyer.lastName}`,
        voucherRef: sel.voucherRef, voucherIssuer: sel.voucherIssuer,
      };
      if (sel.kind === 'package') await api.adminSellPackage(clubId, buyer.userId, { templateId: sel.id, ...common }, token);
      else await api.adminSellSubscription(clubId, buyer.userId, { planId: sel.id, ...common }, token);
      await load(); // le panneau réinitialise l'acheteur lui-même (onClear) après une vente réussie
      return true;
    } catch (e) { setError(humanError(e)); return false; }
    finally { setBusy(false); writing.current = false; }
  };

  const reimburse = async (p: CaissePayment) => {
    if (!token || !clubId || writing.current) return;
    writing.current = true;
    setBusy(true);
    try { setError(null); await api.adminSetVoucherStatus(clubId, p.id, 'REIMBURSED', token); await load(); }
    catch (e) { setError(humanError(e)); }
    finally { setBusy(false); writing.current = false; }
  };

  const openRefund = (p: CaissePayment) => {
    const remainingCents = Math.max(0, toCents(p.amount) - toCents(p.refundedAmount ?? '0'));
    setRefundTarget(p);
    setRefundAmount(remainingCents > 0 ? String(remainingCents / 100) : '');
    setRefundReason('');
    setError(null);
  };

  const doRefund = async () => {
    if (!token || !clubId || !refundTarget || writing.current) return;
    const cents = toCents(refundAmount);
    const remainingCents = Math.max(0, toCents(refundTarget.amount) - toCents(refundTarget.refundedAmount ?? '0'));
    if (!validatePaymentAmount(cents, remainingCents)) { setError('Montant invalide ou supérieur au remboursable.'); return; }
    writing.current = true;
    setBusy(true);
    try {
      setError(null);
      await api.refundPayment(clubId, refundTarget.id, { amount: cents / 100, reason: refundReason.trim() || undefined }, token);
      setRefundTarget(null);
      await load();
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        msg === 'REFUND_EXCEEDS_PAID' ? 'Le remboursement dépasse le montant encaissé.' :
        msg === 'ALREADY_REFUNDED'    ? 'Ce paiement est déjà intégralement remboursé.' :
        msg === 'PAYMENT_NOT_FOUND'   ? 'Paiement introuvable.' :
        humanError(e)
      );
    }
    finally { setBusy(false); writing.current = false; }
  };

  const input = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 } as const;

  const collectedCents = caisse ? toCents(caisse.collected) : 0;

  return (
    <div data-cash-workspace={view} style={view === 'sales' ? { width: '100%', maxWidth: 1040, marginInline: 'auto' } : undefined}>
      <CashNavigation active={view === 'sales' ? 'sales' : 'day'} />
      <AdminPageHeader style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: 0, color: th.text }}>{view === 'sales' ? 'Vendre' : view === 'day' ? 'Journée' : 'Ventes & journée'}</h1>
          {/* ⚠️ Pas de `textTransform: 'capitalize'` : il capitalise CHAQUE mot et écrivait
              « Dimanche 13 Septembre ». La capitale est posée sur la première lettre seulement
              — même piège que le « Mercredi 16 Septembre » du panneau d'ouverture. */}
          <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, marginTop: 2 }}>
            {frLongLabel(date).replace(/^./, (c) => c.toUpperCase())}
          </div>
        </div>
        {view !== 'sales' && <div className={view === 'day' ? 'cash-date-navigation' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" aria-label="Jour précédent" onClick={() => setDate(addDaysKey(date, -1))}
            style={{ border: `1px solid ${th.line}`, background: th.surface, color: th.text, borderRadius: 9, width: 34, height: 34, cursor: 'pointer', fontSize: 16 }}>‹</button>
          <DateField value={date} onChange={setDate} size="sm" />
          <button type="button" aria-label="Jour suivant" onClick={() => setDate(addDaysKey(date, 1))}
            style={{ border: `1px solid ${th.line}`, background: th.surface, color: th.text, borderRadius: 9, width: 34, height: 34, cursor: 'pointer', fontSize: 16 }}>›</button>
        </div>}
      </AdminPageHeader>

      {error && <div role="alert" style={{ ...dangerBanner(th), marginBottom: 16 }}>{error} <button type="button" disabled={loading || busy} onClick={() => { setLoadedScope(null); void load(); }} style={{ minHeight: 44 }}>Réessayer</button></div>}
      {loading && <p role="status" style={{ color: th.textMute }}>Chargement…</p>}

      {view !== 'sales' && caisse && trend && <TrendKpis collectedCents={collectedCents} outstanding={outstanding} count={caisse.payments.length} trend={trend} weekday={frWeekday(date)} />}

      <div className={view === 'legacy' ? 'ventes-grid' : 'cash-workspace-grid'} style={{ display: 'grid', gridTemplateColumns: view === 'sales' ? 'minmax(0, 1fr)' : 'minmax(0, 1.7fr) minmax(300px, 1fr)', gap: 18, alignItems: 'start' }}>
        <div style={{ order: view === 'sales' ? 2 : 0, minWidth: 0 }}>
        <DayJournal
          enhanced={view !== 'legacy'} salesOnly={view === 'sales'} refunds={caisse?.refunds}
          payments={caisse?.payments ?? []}
          tz={tz}
          totalsByMethod={caisse?.totalsByMethod ?? {}}
          filter={filter}
          onFilter={setFilter}
          onReceipt={setReceiptTarget}
          onRefund={openRefund}
          busy={busy || loading}
        />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* La journée de caisse vit ICI, pas dans une page de plus : c'est là que vit déjà le
              total du jour, et c'est la surface ouverte à tout le comptoir. Elle passe en tête
              de colonne parce que le geste du soir est la dernière chose qu'on fait. */}
          {view !== 'sales' && <DayClosePanel date={date} onChanged={load} />}
          {view !== 'day' && <>
          <SellPanel
            members={members} templates={templates} plans={plans}
            buyer={buyer} buyerPackages={buyerPackages} busy={busy || !caisse} pickerBusy={pickingBuyer}
            enhanced={view === 'sales'} quickMethods={clubDetail?.quickPaymentMethods} customMethods={clubDetail?.customPaymentMethods} payAtClubOnly={clubDetail?.payAtClubOnly} timezone={tz}
            onPickBuyer={pickBuyer} onClear={() => { buyerSeq.current++; setPickingBuyer(false); setBuyer(null); setBuyerPackages([]); }}
            onCreate={createBuyer} onSell={onSell} initialKey={prefill.offer ?? undefined}
          />
          </>}
          {view !== 'legacy' && <Link href="/admin/caisse/tickets" style={{ color: th.accentInk, padding: 14, minHeight: 44 }}>Suivre les tickets CE →</Link>}
          {view === 'legacy' && <>
          <div style={{ background: th.surface, borderRadius: 16, padding: 18, boxShadow: th.shadow }}>
            <SectionTitle icon="ticket" accent={ACCENTS.apricot} right={
              <span style={{
                fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, borderRadius: 999, padding: '3px 10px',
                background: vouchers.length > 0 ? (th.mode === 'floodlit' ? `${ACCENTS.coral}26` : `${ACCENTS.coral}33`) : th.surface2,
                color: vouchers.length > 0 ? th.danger : th.textMute,
              }}>{vouchers.length}</span>
            }>Tickets CE à rembourser</SectionTitle>
            <div style={{ display: 'flex', flexDirection: 'column', maxHeight: 340, overflowY: 'auto' }}>
              {vouchers.map((p) => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: th.fontUI, padding: '9px 0', borderTop: `1px solid ${th.line}` }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{paymentLabel(p)}</div>
                    {p.voucherRef && (
                      <div style={{ fontFamily: th.fontMono, fontSize: 11, color: th.textFaint, marginTop: 1 }}>{p.voucherRef}{p.voucherIssuer ? ` · ${p.voucherIssuer}` : ''}</div>
                    )}
                  </div>
                  <b style={{ fontFamily: th.fontDisplay, fontSize: 13.5, fontWeight: 700, color: th.text, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{euro(p.amount)}</b>
                  <button type="button" onClick={() => reimburse(p)} disabled={busy}
                    style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.text, borderRadius: 9, padding: '5px 10px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                    Remboursé
                  </button>
                </div>
              ))}
              {vouchers.length === 0 && <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>Aucun ticket en attente.</div>}
            </div>
          </div>
          </>}
        </div>
      </div>

      {/* minmax(0,1fr), pas 1fr : `1fr` = minmax(auto,1fr), et le min-content d'un enfant
          (l'input de vente) élargit alors la colonne au-delà du viewport en 390px —
          les boutons « Remboursé » sortaient de l'écran. */}
      <style>{`.cash-date-navigation button { min-height: 44px; min-width: 44px; } @media (max-width: 1100px) { .cash-workspace-grid { grid-template-columns: minmax(0, 1fr) !important; } } @media (max-width: 860px) { .ventes-grid { grid-template-columns: minmax(0, 1fr) !important; } .ventes-grid > div:last-child { order: -1; } }`}</style>

      {/* modale reçu imprimable */}
      {receiptTarget && clubDetail && (
        <>
          {/* Style print : masque tout sauf la modale reçu (pattern visibility) */}
          <style>{`@media print { body * { visibility: hidden !important; } .receipt-print-overlay, .receipt-print-overlay * { visibility: visible !important; } .receipt-print-overlay { position: absolute; inset: 0; background: #fff !important; } .receipt-print-overlay .no-print { display: none !important; } }`}</style>
          <div
            className="receipt-print-overlay"
            onClick={() => setReceiptTarget(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          >
            <div onClick={(e) => e.stopPropagation()}
              style={{ width: '100%', maxWidth: 520, background: '#fff', borderRadius: 18, boxShadow: '0 8px 40px rgba(0,0,0,0.25)', overflow: 'hidden' }}>
              <Receipt payment={receiptTarget} clubName={clubDetail.name} clubAddress={clubDetail.address} />
              <div className="no-print" style={{ display: 'flex', gap: 10, padding: '12px 24px 20px', background: '#fff' }}>
                <button type="button" onClick={() => window.print()}
                  style={{ flex: 1, border: 'none', background: '#111', color: '#fff', borderRadius: 10, padding: '10px 0', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700 }}>
                  Imprimer
                </button>
                <button type="button" onClick={() => setReceiptTarget(null)}
                  style={{ border: '1px solid #ccc', background: 'transparent', color: '#555', borderRadius: 10, padding: '10px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* modale remboursement */}
      {refundTarget && (
        <div {...refundVeil}
          style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 420, background: th.surface, borderRadius: 18, boxShadow: th.shadow, padding: 26, fontFamily: th.fontUI }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 22, color: th.text }}>Rembourser / corriger</div>
              <button onClick={() => { setRefundTarget(null); setError(null); }} aria-label="Fermer"
                style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 9, width: 32, height: 32, color: th.textMute, fontSize: 16 }}>✕</button>
            </div>
            <div style={{ fontSize: 13, color: th.textMute, marginBottom: 16 }}>
              {paymentLabel(refundTarget)} · <b style={{ color: th.text }}>{euro(refundTarget.amount)}</b>
              {toCents(refundTarget.refundedAmount ?? '0') > 0 && (
                <span style={{ marginLeft: 8, color: ACCENTS.coral }}>déjà remboursé {fmtEuros(toCents(refundTarget.refundedAmount ?? '0'))}</span>
              )}
            </div>
            {error && <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{error}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ fontSize: 12, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>Montant à rembourser (€)
                <input
                  type="number" min={0.01} step="0.01" value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  style={{ ...input, width: '100%', boxSizing: 'border-box',
                    border: `1px solid ${!validatePaymentAmount(toCents(refundAmount), Math.max(0, toCents(refundTarget.amount) - toCents(refundTarget.refundedAmount ?? '0'))) && refundAmount !== '' ? ACCENTS.coral : th.line}` }}
                />
              </label>
              <label style={{ fontSize: 12, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>Motif (optionnel)
                <input
                  type="text" value={refundReason} onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Annulation, erreur de montant…"
                  style={{ ...input, width: '100%', boxSizing: 'border-box' }}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              <button type="button" onClick={() => { setRefundTarget(null); setError(null); }}
                style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.textMute, borderRadius: 10, padding: '9px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 }}>
                Annuler
              </button>
              <Btn type="button" onClick={doRefund}
                disabled={busy || !validatePaymentAmount(toCents(refundAmount), Math.max(0, toCents(refundTarget.amount) - toCents(refundTarget.refundedAmount ?? '0')))}>
                {busy ? '…' : 'Confirmer le remboursement'}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
