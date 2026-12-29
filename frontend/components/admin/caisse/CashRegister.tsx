'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, CSSProperties } from 'react';
import { api, ClubReservation, Member, CreateMemberBody, PaymentMethod, AddPaymentBody, Payment, MemberPackage } from '@/lib/api';
import { toCents, fmtEuros, isOptimisticId, PaymentIntent, counterMethods, paymentMethodLabel, CounterMethod } from '@/lib/caisse/caisse';
import { slotStatuses, nextSelectable, selectionTotal, SlotStatus, placeTag } from '@/lib/caisse/caisseRegister';
import { pickPackageFor, packageLabel } from '@/lib/caisse/packages';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn, gaugeTrack, SETTLED_TINT, moneyStyle } from '@/lib/theme/theme';
import { colorForSeed } from '@/lib/theme/playerColors';
import { Icon, IconName } from '@/components/ui/Icon';
import { AssociateMemberPicker } from '@/components/admin/caisse/AssociateMemberPicker';
import { isMoneyMethod } from '@/lib/caisse/paymentMethods';
import { humanError } from '@/lib/errors';

const TOAST_MS = 6000;
/** Durée de l'accusé de réception sur le bouton tapé. Assez long pour être vu au vol,
 *  assez court pour ne pas mentir sur l'état d'un bouton redevenu cliquable. */
const FLASH_MS = 1200;
const METHOD_ICON: Record<string, IconName> = { CASH: 'euro', CARD: 'card', VOUCHER: 'ticket', CHEQUE: 'ticket', CLUB: 'home', TRANSFER: 'arrowR', MEMBER: 'user', PACK_CREDIT: 'ticket', WALLET: 'euro', ONLINE: 'card', OTHER: 'euro', SUBSCRIPTION: 'user' };
/** Icône d'un bouton de moyen : les moyens nommés par le club n'en ont pas d'attitrée → pièce générique. */
const counterIcon = (m: CounterMethod): IconName => (m.kind === 'custom' ? 'euro' : METHOD_ICON[m.method] ?? 'euro');

function fmtTime(iso: string): string { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); }
function fmtDay(iso: string): string { return new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }); }
/** « 12 », « 12,5 », « 12.50 € » → centimes ; `null` si illisible. */
function parseEuroCents(text: string): number | null {
  const clean = text.replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

function mapPayError(e: unknown, perPlayer: boolean): string {
  const m = (e as Error).message;
  if (m === 'PAYMENT_EXCEEDS_DUE') return perPlayer ? 'Le montant dépasse la part du joueur.' : 'Le montant dépasse le reste dû.';
  // ⚠️ Le terrain est soldé alors que la part du joueur reste positive (l'organisateur a payé
  // pour tout le monde) : dire « votre montant dépasse sa part » serait faux, et le caissier
  // baisserait le montant en boucle sans jamais y arriver — il n'y a rien à encaisser.
  if (m === 'PAYMENT_EXCEEDS_RESERVATION_DUE') return 'Cette réservation est déjà réglée — ce joueur ne doit rien.';
  return m;
}
function mapAssocError(e: unknown): string {
  const m = (e as Error).message;
  return ({
    TOO_MANY_PLAYERS: 'Complet : plus de place sur cette réservation.',
    RESERVATION_HAS_NO_MEMBER: "Associez d'abord un joueur à la réservation.",
    PARTNER_DUPLICATE: 'Ce joueur est déjà ajouté.',
    MEMBER_NOT_FOUND: "Ce joueur n'est pas membre actif du club.",
  } as Record<string, string>)[m] ?? m;
}

/** Un lot d'encaissements annulable via le toast (les ids réels arrivent au fil de la file). */
interface UndoBatch {
  label: string;
  items: { amountCents: number; syntheticId: string; realId: string | null }[];
  /** ce lot a soldé la résa → à l'expiration du toast, la page passe à la suivante (desktop). */
  settledAll: boolean;
}

export interface CashRegisterProps {
  enhanced?: boolean;
  timezone?: string;
  reservation: ClubReservation;
  players: number;          // capacité du terrain (2 single / 4 double), 0 hors COURT
  due: number;              // centimes — calculé par le parent (dueCents)
  members: Member[];
  quickMethods: PaymentMethod[];
  /** moyens NOMMÉS par le club, encaissés en OTHER + note (« Chèque vacances », « Carte cadeau »…). */
  customMethods?: string[];
  packagesByUser?: Record<string, MemberPackage[]>;
  clubId: string;
  slug: string;
  token: string;
  isDesktop: boolean;
  /** option club « paiement au club » : un seul bouton « Encaissé » (moyen neutre CLUB), pas de choix de moyen. */
  payAtClubOnly?: boolean;
  onChanged: (updated?: ClubReservation) => void | Promise<void>;
  /** patch local immédiat d'un encaissement ; renvoie l'id synthétique (`opt:N`) créé. */
  onOptimisticPay: (intent: PaymentIntent) => string;
  onOptimisticRefund: (paymentIds: string[]) => void;
  onOpenDetails: () => void;
  onCancel: () => void;
  onError: (msg: string) => void;
  /** la résa vient d'être soldée ET le toast a expiré → passer à la suivante. */
  onSettled?: () => void;
}

/**
 * Zone « caisse » de la page Caisse express : on sélectionne QUI paie (tuiles),
 * le montant à annoncer s'affiche en grand, puis un tap sur le MOYEN encaisse
 * (optimiste, un appel par place). Toast « Annuler » ~6 s après chaque lot.
 */
export function CashRegister({ reservation, players, due, members, quickMethods, customMethods, packagesByUser, clubId, slug, token, isDesktop, payAtClubOnly = false, onChanged, onOptimisticPay, onOptimisticRefund, onOpenDetails, onCancel, onError, onSettled, enhanced = false, timezone }: CashRegisterProps) {
  const { th } = useTheme();
  const isCourt = reservation.type === 'COURT';
  const paid = toCents(reservation.paidAmount);
  const remaining = Math.max(0, due - paid);
  const settled = due > 0 && remaining <= 0;
  const received = (reservation.payments ?? []).reduce((sum, p) => sum + (isMoneyMethod(p.method) ? Math.max(0, toCents(p.amount) - toCents(p.refundedAmount ?? '0')) : 0), 0);
  const covered = Math.max(0, paid - received);
  const statuses: SlotStatus[] = isCourt && players > 0 ? slotStatuses(reservation, players, due) : [];

  // Sélection semée SYNCHRONEMENT dès le 1er rendu (pas via effet) : la caisse peut
  // être montée à la volée par la page (auto-sélection), et un clic sur un moyen doit
  // trouver une place déjà cochée. L'effet [rvId] plus bas re-sème au changement de résa.
  const [selected, setSelected] = useState<Set<number>>(() => {
    const first = nextSelectable(statuses);
    return first === null ? new Set() : new Set([first]);
  });
  const [associatingIndex, setAssociatingIndex] = useState<number | null>(null);
  // Montant TAPÉ par le caissier pour la place sélectionnée (« je paie 12 au lieu de 10 ») ;
  // `null` = la part proposée. Remis à zéro dès que la sélection change.
  const selectionKey = `${reservation.id}:${[...selected].sort((a, b) => a - b).join(',')}`;
  const [customDraft, setCustomDraft] = useState<{ key: string; value: string | null }>({ key: selectionKey, value: null });
  if (customDraft.key !== selectionKey) setCustomDraft({ key: selectionKey, value: null });
  const customText = customDraft.key === selectionKey ? customDraft.value : null;
  const setCustomText = (value: string | null) => setCustomDraft({ key: selectionKey, value });
  const [assocBusy, setAssocBusy] = useState(false);
  const [toast, setToast] = useState<UndoBatch | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Accusé de réception du moyen tapé : le bouton se remplit et coche pendant FLASH_MS.
  // Le toast du bas de fenêtre dit CE qui a été encaissé, il ne dit pas SUR QUOI on a
  // appuyé — et sur un écran de comptoir il est souvent loin des yeux du caissier.
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // File sérialisée des appels réseau (pattern ReservationCollect) : l'UI réagit au
  // clic, les appels s'enchaînent, réconciliation UNE fois la file vide.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const [saving, setSaving] = useState(false);
  const writeLock = useRef(false);
  const activeId = useRef(reservation.id);
  useEffect(() => { activeId.current = reservation.id; return () => { activeId.current = ''; }; }, [reservation.id]);
  const undone = useRef(new WeakSet<UndoBatch>());
  const [actionError, setActionError] = useState<string | null>(null);
  const reportError = (error: unknown) => { const message = humanError(error); setActionError(message); onError(message); };
  useEffect(() => {
    if (!saving) return;
    const protectReload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', protectReload);
    return () => window.removeEventListener('beforeunload', protectReload);
  }, [saving]);
  const enqueue = (task: () => Promise<void>) => {
    pending.current += 1;
    setSaving(true);
    const run = async () => {
      try {
        await task();
      } finally {
        pending.current -= 1;
        if (pending.current === 0) {
          try {
            await onChanged();
          } catch (e) {
            reportError(e);
          } finally {
            // Une nouvelle écriture peut être arrivée pendant la relecture.
            if (pending.current === 0) { setSaving(false); writeLock.current = false; }
          }
        }
      }
    };
    chain.current = chain.current.then(run, run);
  };

  // Changement de réservation → sélection re-semée sur la 1re place non réglée,
  // picker fermé, toast conservé (il annule des paiements déjà identifiés par id).
  const rvId = reservation.id;
  // Une place réglée sort de la sélection. Si un remboursement rouvre une part
  // alors qu'aucune place n'est sélectionnée, la caisse reprend sur ce joueur.
  // Une simple relecture ne doit pas défaire une désélection volontaire.
  const [previousSlots, setPreviousSlots] = useState({ reservation, players, due, statuses });
  if (previousSlots.reservation !== reservation || previousSlots.players !== players || previousSlots.due !== due) {
    const previous = previousSlots;
    const reopened = previous.reservation.id === rvId ? statuses.find((s) => {
      const before = previous.statuses[s.index];
      return before?.paid && !s.paid && s.amountCents > 0
        && before.participantId === s.participantId && before.userId === s.userId;
    }) : undefined;
    setPreviousSlots({ reservation, players, due, statuses });
    if (previous.reservation.id !== rvId) setAssociatingIndex(null);
    setSelected((cur) => {
      if (previous.reservation.id !== rvId) {
        const first = nextSelectable(statuses);
        return first === null ? new Set() : new Set([first]);
      }
      const kept = [...cur].filter((i) => statuses[i] && !statuses[i].paid);
      if (kept.length === 0 && reopened) return new Set([reopened.index]);
      return kept.length === cur.size ? cur : new Set(kept);
    });
  }

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const armFlash = (key: string) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlash(key);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  const armToast = (batch: UndoBatch) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(batch);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      if (batch.settledAll && (isDesktop || enhanced) && activeId.current === reservation.id) {
        void chain.current.then(() => { if (activeId.current === reservation.id && !undone.current.has(batch)) onSettled?.(); });
      }
    }, TOAST_MS);
  };

  const undoToast = (batch: UndoBatch) => {
    if (undone.current.has(batch) || assocBusy) return;
    writeLock.current = true;
    undone.current.add(batch);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
    // Visuel immédiat : ids synthétiques (avant réconciliation) ET réels (après) —
    // applyOptimisticRefund ignore les ids absents.
    onOptimisticRefund([...batch.items.map((i) => i.syntheticId), ...batch.items.flatMap((i) => (i.realId ? [i.realId] : []))]);
    // Réseau : la tâche s'exécute APRÈS les encaissements du lot (file FIFO) → realId posés.
    enqueue(async () => {
      try {
        for (const it of batch.items) {
          if (it.realId) await api.refundPayment(clubId, it.realId, { amount: it.amountCents / 100, reason: 'Annulation au comptoir' }, token);
        }
      } catch (e) { reportError(e); }
    });
  };

  // Encaisse un lot de places (ou le reste entier hors COURT) avec un moyen.
  // `flashKey` identifie le BOUTON tapé (deux moyens nommés peuvent partager `method`).
  const paySelection = (flashKey: string, method: PaymentMethod, sourcePackageId?: string, note?: string) => {
    if (writeLock.current || pending.current > 0 || assocBusy || cannotPay) return;
    // `payerName` = la place payée quand elle n'a pas de joueur : sans lui, la liste des
    // encaissements ne sait pas dire qui a payé (cf. `placeTag`).
    const targets: { amountCents: number; participantId?: string; payerName?: string; overShare?: boolean }[] = editable && single && customCents != null && !customInvalid
      ? [{ amountCents: customCents, participantId: single.participantId ?? undefined, payerName: placeTag(single.slot, single.index) ?? undefined, overShare: customCents > single.amountCents }]
      : isCourt && players > 0
      ? [...selected].sort((a, b) => a - b).flatMap((i) => {
          const s = statuses[i];
          return s && !s.paid && s.amountCents > 0 ? [{ amountCents: s.amountCents, participantId: s.participantId ?? undefined, payerName: placeTag(s.slot, s.index) ?? undefined }] : [];
        })
      : remaining > 0 ? [{ amountCents: remaining }] : [];
    if (targets.length === 0) return;
    writeLock.current = true;
    setActionError(null);
    const totalCents = targets.reduce((s, t) => s + t.amountCents, 0);
    const batch: UndoBatch = {
      label: `${fmtEuros(totalCents)} ${paymentMethodLabel(method, note)}`,
      items: [], settledAll: totalCents >= remaining,
    };
    let failed = false;
    let completed = 0;
    for (const t of targets) {
      const syntheticId = onOptimisticPay({ amountCents: t.amountCents, method, participantId: t.participantId ?? null, note: note ?? null, payerName: t.payerName ?? null });
      const item: UndoBatch['items'][number] = { amountCents: t.amountCents, syntheticId, realId: null };
      batch.items.push(item);
      enqueue(async () => {
        try {
          const body: AddPaymentBody = { amount: t.amountCents / 100, method };
          if (t.participantId) body.participantId = t.participantId;
          else if (t.payerName) body.payerName = t.payerName;
          if (t.overShare) body.overShare = true;   // montant tapé au-delà de la part (le serveur plafonne au terrain)
          if (sourcePackageId) body.sourcePackageId = sourcePackageId;
          if (note) body.note = note;   // nom du moyen nommé par le club (moyen OTHER)
          const created = await api.adminAddPayment(clubId, reservation.id, body, token);
          item.realId = (created as Payment | undefined)?.id ?? null;
        } catch (e) {
          failed = true;
          onOptimisticRefund([syntheticId]);
          reportError(mapPayError(e, !!t.participantId));
        } finally {
          completed++;
          if (completed === targets.length) {
            if (!failed && !undone.current.has(batch)) { armFlash(flashKey); armToast(batch); }
            else setToast(null);
          }
        }
      });
    }
    // Auto-avance : la place non réglée suivante (déterministe, sans attendre le state).
    if (isCourt && players > 0) {
      const next = nextSelectable(statuses, new Set(selected));
      setSelected(next === null ? new Set() : new Set([next]));
    }
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(batch);
  };

  // Annule (rembourse) le règlement d'une place déjà réglée.
  const refundSlot = (pays: Payment[]) => {
    if (writeLock.current || pending.current > 0) return;
    const targets = pays.filter((p) => toCents(p.amount) - toCents(p.refundedAmount ?? '0') > 0 && !isOptimisticId(p.id));
    if (targets.length === 0) return;
    writeLock.current = true;
    setActionError(null);
    onOptimisticRefund(targets.map((p) => p.id));
    enqueue(async () => {
      try {
        for (const p of targets) {
          const rem = toCents(p.amount) - toCents(p.refundedAmount ?? '0');
          await api.refundPayment(clubId, p.id, { amount: rem / 100, reason: 'Annulation au comptoir' }, token);
        }
      } catch (e) { reportError(e); }
    });
  };

  // Association d'un membre à une place générique (mêmes appels que ReservationCollect).
  // La place associée reste sélectionnée ensuite (focus) : `idx` est capturé avant la remise
  // à zéro de `associatingIndex`, `statuses[idx]` retombe forcément non payé.
  const needsHolder = !reservation.user && (reservation.participants ?? []).length === 0;
  const finishAssociation = async (idx: number | null) => {
    setAssociatingIndex(null);
    if (idx !== null) setSelected(new Set([idx]));
    // Composition modifiée (ajout/remplacement de joueur) : reload COMPLET — qui rappelle la
    // couverture auto par abonnement côté page (reloadReservations → autoApplySubscriptions) —
    // plutôt qu'un patch local. Sinon la place d'un joueur abonné tout juste associé resterait
    // affichée « à encaisser » jusqu'au prochain chargement (la résa renvoyée par la mutation
    // n'a pas encore le paiement d'abonnement, posé par le balayage).
    await onChanged();
  };
  const associate = async (userId: string) => {
    if (writeLock.current || assocBusy) return;
    writeLock.current = true;
    setAssocBusy(true);
    const idx = associatingIndex;
    try {
      if (needsHolder) await api.adminAssignReservationMember(clubId, reservation.id, userId, token);
      else await api.adminAddReservationParticipant(clubId, reservation.id, userId, token);
      await finishAssociation(idx);
    } catch (e) { onError(mapAssocError(e)); }
    finally { setAssocBusy(false); writeLock.current = false; }
  };
  // Remplacer le joueur d'une place déjà associée (recalcule les parts côté serveur).
  const changeParticipant = async (participantId: string, userId: string) => {
    if (writeLock.current || assocBusy) return;
    writeLock.current = true;
    setAssocBusy(true);
    const idx = associatingIndex;
    try {
      await api.adminChangeReservationParticipant(clubId, reservation.id, participantId, userId, token);
      await finishAssociation(idx);
    } catch (e) { onError(mapAssocError(e)); }
    finally { setAssocBusy(false); writeLock.current = false; }
  };
  // Création + association en UN SEUL aller-retour réseau : le serveur crée le membre PUIS
  // l'associe dans la même requête (avant : 2 appels séquentiels — créer, puis associer).
  const createAndAssociate = async (body: CreateMemberBody, replaceParticipantId?: string) => {
    if (writeLock.current || assocBusy) return { tempPassword: null, existed: false, userId: '' };
    writeLock.current = true;
    setAssocBusy(true);
    const idx = associatingIndex;
    try {
      const updated = replaceParticipantId
        ? await api.adminChangeReservationParticipantNew(clubId, reservation.id, replaceParticipantId, body, token)
        : needsHolder
          ? await api.adminAssignReservationMemberNew(clubId, reservation.id, body, token)
          : await api.adminAddReservationParticipantNew(clubId, reservation.id, body, token);
      await finishAssociation(idx);
      return updated.createdMember ?? { tempPassword: null, existed: false, userId: '' };
    } catch (e) {
      onError(mapAssocError(e));
      return { tempPassword: null, existed: false, userId: '' };
    } finally { setAssocBusy(false); writeLock.current = false; }
  };

  // ── dérivés d'affichage ──────────────────────────────────────────────────
  const baseTotal = isCourt && players > 0 ? selectionTotal(statuses, selected) : remaining;
  const unpaid = statuses.filter((s) => !s.paid && s.amountCents > 0);
  // Boutons du comptoir : moyens standards cochés + moyens nommés par le club. Liste COMPLÈTE,
  // il n'y a rien à aller chercher ailleurs (le lien « Autres moyens… » a été retiré le 2026-08-04).
  const methods = counterMethods(quickMethods, customMethods);
  // Carnet/porte-monnaie : mono-sélection d'une place à joueur identifié seulement.
  const single = selected.size === 1 ? statuses[[...selected][0]] : null;
  // ⚠️ Montant modifiable sur UNE place à la fois : les autres cases se partagent ensuite ce qui
  // reste (cf. `slotStatuses`, deux passes). Jamais au-delà du reste dû du TERRAIN.
  const editable = !payAtClubOnly && isCourt && players > 0 && single != null && !single.paid;
  const customCents = editable && customText != null ? parseEuroCents(customText) : null;
  const customInvalid = editable && customText != null && (customCents == null || customCents <= 0 || customCents > remaining);
  const selTotal = editable && customText != null && customCents != null ? customCents : baseTotal;
  const cannotPay = saving || assocBusy || selTotal <= 0 || customInvalid;
  const singlePkgs = single?.userId ? (packagesByUser?.[single.userId] ?? []) : [];
  const pk = single ? (pickPackageFor(singlePkgs, single.amountCents, 'WALLET') ?? pickPackageFor(singlePkgs, single.amountCents, 'ENTRIES')) : null;
  const who = reservation.title?.trim() ? reservation.title : reservation.user ? `${reservation.user.firstName} ${reservation.user.lastName}` : 'Événement';
  const pct = due > 0 ? Math.max(0, Math.min(100, Math.round((paid / due) * 100))) : 0;

  const toggle = (i: number) => {
    const s = statuses[i];
    if (!s || s.paid) return;
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  };

  // ── styles ───────────────────────────────────────────────────────────────
  const card: CSSProperties = { background: th.surface, borderRadius: 16, boxShadow: th.shadow, overflow: 'hidden', fontFamily: th.fontUI, position: 'relative' };
  // ⚠️ `flex-start`, jamais `center` : les tuiles d'une même rangée n'ont pas le même nombre
  // de lignes (nom sur 1 ou 2 lignes, méta « ✓ réglé · Abonnement » qui se replie…). Centrées,
  // elles plaçaient chaque nom et chaque montant à une hauteur différente — la rangée entière
  // paraissait de travers. Ancrées en haut, avatars, noms et montants sont sur trois lignes
  // communes, quel que soit le contenu de chaque tuile.
  const tileBase = (sel: boolean, isPaid: boolean): CSSProperties => ({
    borderRadius: 13, padding: 12, display: 'flex', alignItems: 'flex-start', gap: 10, minHeight: 58,
    background: isPaid ? `${SETTLED_TINT}14` : sel ? `${th.accent}1a` : th.surface2,
    boxShadow: sel ? `0 0 0 2px ${th.accent}` : `inset 0 0 0 1px ${isPaid ? `${SETTLED_TINT}44` : th.line}`,
    cursor: isPaid ? 'default' : 'pointer', opacity: isPaid ? 0.8 : 1, position: 'relative',
  });
  // `done` = le bouton qu'on vient de taper : il porte le même plein que le bouton primaire
  // (accent + encre `onAccent`), donc l'accusé de réception ne dépend d'aucune couleur neuve.
  const payBtn = (primary: boolean, done = false): CSSProperties => {
    const filled = primary || done;
    return {
      width: '100%', boxSizing: 'border-box', height: 46, border: 'none', borderRadius: 13, cursor: 'pointer',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      fontFamily: th.fontUI, fontSize: 14, fontWeight: 700,
      background: filled ? th.accent : `${th.accent}16`, color: filled ? th.onAccent : th.text,
      boxShadow: filled ? `0 3px 10px ${th.accent}4d` : `inset 0 0 0 1px ${th.accent}40`,
      transition: 'background .12s ease, color .12s ease, box-shadow .12s ease',
    };
  };
  const avatar = (seed: string, first: string, last: string) => {
    const c = colorForSeed(seed);
    return (
      <span style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: c, color: inkOn(c), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>
        {(first[0] ?? '').toUpperCase()}{(last[0] ?? '').toUpperCase()}
      </span>
    );
  };

  // Feuille « associer un membre » : en CALQUE (`SheetShell`), comme le site joueur — elle ne
  // remplace plus la tuile dans la grille. ⚠️ Les tuiles restent donc montées pendant le choix :
  // le comptoir garde sous les yeux qui est déjà sur le terrain et ce que chacun doit.
  const associating = associatingIndex != null ? statuses.find((s) => s.index === associatingIndex) ?? null : null;
  const renderPicker = () => {
    if (!associating) return null;
    const excludeIds = [reservation.user?.id, ...(reservation.participants ?? []).map((p) => p.userId)].filter(Boolean) as string[];
    const replaced = associating.slot.kind === 'participant'
      ? `${(associating.slot as { firstName: string }).firstName} ${(associating.slot as { lastName: string }).lastName}`
      : null;
    return (
      <AssociateMemberPicker slug={slug} token={token} excludeIds={excludeIds} members={members} busy={assocBusy || saving}
        title={replaced ? `Remplacer ${replaced}` : 'Associer un membre'}
        onSelect={associating.participantId ? (uid) => changeParticipant(associating.participantId!, uid) : associate}
        onCancel={() => setAssociatingIndex(null)}
        onCreate={(body) => createAndAssociate(body, associating.participantId ?? undefined)} />
    );
  };

  const renderTile = (s: SlotStatus) => {
    const isSel = selected.has(s.index);
    const name = s.slot.kind === 'empty' ? `Joueur ${s.index + 1}` : `${(s.slot as { firstName: string }).firstName} ${(s.slot as { lastName: string }).lastName}`;
    const generic = s.slot.kind === 'empty';
    return (
      <div key={`t${s.index}`} role="checkbox" aria-checked={isSel} aria-readonly={s.paid} aria-label={name}
        tabIndex={s.paid ? -1 : 0} onClick={() => toggle(s.index)}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(s.index); } }}
        style={tileBase(isSel, s.paid)}>
        {generic
          ? <span style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: th.surfaceHi, color: th.textMute, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>{s.index + 1}</span>
          : avatar((s.slot as { seed: string }).seed, (s.slot as { firstName: string }).firstName, (s.slot as { lastName: string }).lastName)}
        {/* Le nom occupe TOUTE la largeur restante (le montant est descendu sur la ligne du
            dessous) : dans une tuile de ~200px, le laisser partager sa ligne avec le montant
            ne laissait qu'une soixantaine de pixels, et « Adrien Abonne » se coupait en deux. */}
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: generic ? th.textFaint : th.text, lineHeight: 1.2, overflowWrap: 'break-word' }}>
            {/* Le NOM d'un membre ouvre sa fiche ; le reste de la case sélectionne la place.
                `stopPropagation` : sans lui, le clic cocherait aussi la case en partant. */}
            {s.userId ? (
              <Link href={`/admin/members/${s.userId}`} onClick={(e) => e.stopPropagation()}
                style={{ color: 'inherit', textDecoration: 'none', borderBottom: `1px dotted ${th.textFaint}` }}>{name}</Link>
            ) : name}
            {/* insécable : `orga` se coupait en « or / ga » quand le nom remplissait la ligne */}
            {s.slot.kind === 'participant' && (s.slot as { isOrganizer: boolean }).isOrganizer && <span style={{ display: 'inline-block', whiteSpace: 'nowrap', marginLeft: 6, fontSize: 11, fontWeight: 600, color: th.textFaint, background: th.surfaceHi, borderRadius: 5, padding: '1px 5px' }}>orga</span>}
          </span>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
            {s.paid ? (
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, rowGap: 2, fontSize: 11, color: th.settled, fontWeight: 700 }}>
                <span style={{ whiteSpace: 'nowrap' }}>✓ réglé</span>{s.method && <span style={{ color: th.textMute, fontWeight: 500, whiteSpace: 'nowrap' }}>· {paymentMethodLabel(s.method, s.methodNote)}</span>}
                {s.payments.some((p) => toCents(p.amount) - toCents(p.refundedAmount ?? '0') > 0 && !isOptimisticId(p.id)) && (
                  <button type="button" disabled={saving} onClick={(e) => { e.stopPropagation(); refundSlot(s.payments); }}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 11, fontWeight: 600, textDecoration: 'underline', padding: 0 }}>annuler</button>
                )}
                {/* ⚠️ « changer » vit AUSSI sur une place réglée. Sans lui, se tromper de joueur
                    après l'avoir encaissé n'avait aucune sortie : la branche « payée » n'offrait
                    que « annuler », et le comptoir restait devant un mauvais nom. Le serveur
                    transfère l'argent à la nouvelle place et rend les avantages à l'ancien
                    joueur (`paymentOwnership.ts`). */}
                {s.slot.kind === 'participant' && !(s.slot as { isOrganizer: boolean }).isOrganizer && (
                  <button type="button" onClick={(e) => { e.stopPropagation(); setAssociatingIndex(s.index); }}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontSize: 11, fontWeight: 600, textDecoration: 'underline', padding: 0 }}>changer</button>
                )}
              </span>
            ) : generic ? (
              <button type="button" onClick={(e) => { e.stopPropagation(); setAssociatingIndex(s.index); }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontSize: 11, fontWeight: 600, padding: 0, textAlign: 'left', textDecoration: 'underline' }}>associer un membre</button>
            ) : s.slot.kind === 'participant' && !(s.slot as { isOrganizer: boolean }).isOrganizer ? (
              <button type="button" onClick={(e) => { e.stopPropagation(); setAssociatingIndex(s.index); }}
                // Même geste que « associer un membre » juste au-dessus (les deux ouvrent le
                // même sélecteur) : les deux s'écrivent donc pareil. `textFaint` les faisait
                // passer pour deux choses différentes, et « changer » pour du texte mort.
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontSize: 11, fontWeight: 600, padding: 0, textDecoration: 'underline' }}>changer</button>
            ) : null}
            {/* `margin-left: auto` (pas `space-between`) : la tuile d'un organisateur n'a pas de
                méta, et le montant doit rester calé à droite malgré tout. */}
            {!s.paid && <span style={{ ...moneyStyle(th, 'md'), marginLeft: 'auto', whiteSpace: 'nowrap' }}>{fmtEuros(s.amountCents)}</span>}
          </span>
        </span>
        {s.paid && (
          // ⚠️ L'ENCRE en fond, pas la teinte vive : cette pastille PORTE un ✓ blanc. Sur le
          // vert vif il faisait 2,69:1 ; sur l'encre, 5,32:1.
          <span aria-hidden style={{ position: 'absolute', top: -7, right: -6, width: 20, height: 20, borderRadius: '50%', background: th.settled, color: inkOn(th.settled), fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: th.shadow }}>✓</span>
        )}
      </div>
    );
  };

  return (
    <div style={card} data-cash-ui={enhanced ? 'common' : 'legacy'} className={enhanced ? 'cash-register-v2' : undefined}>
      {enhanced && <style>{`.cash-register-v2 button, .cash-register-v2 a { min-height: 44px; } .cash-register-v2 button:focus-visible, .cash-register-v2 [role=checkbox]:focus-visible { outline: 3px solid ${th.accent}; outline-offset: 3px; }`}</style>}
      {actionError && <div role="alert" style={{ padding: 16, color: th.danger }}>{actionError} <button type="button" disabled={saving} onClick={() => { setActionError(null); Promise.resolve(onChanged()).catch(reportError); }}>Actualiser les règlements</button></div>}
      {saving && <div role="status" style={{ padding: '12px 18px', color: th.textMute }}>Enregistrement en cours…</div>}
      {/* ── en-tête ──────────────────────────────────────────────────────────
          ⚠️ `flex-wrap` + une base de 200px sur le titre. Le bloc « encaissé / reste » est
          en `nowrap` et ne se comprime donc jamais : sur une seule ligne, il ne restait
          qu'une soixantaine de pixels au titre, qui tombait en escalier (« mar. / 4 /
          août · / 18h00 / — / Terrain / 1 »). La jauge et les montants forment un groupe
          qui passe ENSEMBLE sous le titre quand la carte est étroite. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '14px 18px 12px', borderBottom: `1px solid ${th.line}` }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: th.text }}><span style={{ color: th.accentInk }}>{timezone ? new Date(reservation.startTime).toLocaleString('fr-FR', { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : `${fmtDay(reservation.startTime)} · ${fmtTime(reservation.startTime)}`}</span> — {reservation.resource.name}</div>
          <div style={{ fontSize: 12.5, color: th.textMute, marginTop: 2 }}>
            {who}{isCourt && players > 0 ? ` · ${players} joueurs` : ''}{due > 0 ? ` · ${fmtEuros(due)}` : ''}
          </div>
        </div>
        {due > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '0 1 auto', marginLeft: 'auto' }}>
            {/* ⚠️ `width` explicite, pas seulement une `flex-basis` : la max-content d'un
                span vide vaut 0, donc le groupe se dimensionnait comme si la jauge n'existait
                pas et elle était écrasée à néant dès qu'il passait à la ligne. */}
            <span style={{ width: 130, flexShrink: 1, minWidth: 40, ...gaugeTrack(th, 6, 3, th.surfaceHi) }}>
              <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: SETTLED_TINT, transition: 'width .3s ease' }} />
            </span>
            {/* ⚠️ GRILLE 2 colonnes, pas un `<br/>` en `text-align: right` : « encaissé » et
                « reste » n'ont pas la même largeur, donc les deux montants ne tombaient jamais
                l'un sous l'autre — même en tabulaire. C'est la seule paire de chiffres de la
                page qu'on lit VERTICALEMENT, en soustraction. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 6, rowGap: 1, alignItems: 'baseline', whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: 11, color: th.textMute }}>{enhanced ? 'Reçu' : 'réglé'}</span>
              <span style={{ ...moneyStyle(th, 'inline', 'mute'), fontSize: 11, textAlign: 'right' }}>{fmtEuros(enhanced ? received : paid)}</span>
              {enhanced && <><span style={{ fontSize: 11, color: th.textMute }}>Couvert</span><span style={{ ...moneyStyle(th, 'inline', 'mute'), fontSize: 11, textAlign: 'right' }}>{fmtEuros(covered)}</span></>}
              <span style={{ fontSize: 11, color: th.textMute }}>reste</span>
              <span style={{ ...moneyStyle(th, 'inline', settled ? 'settled' : 'due'), fontSize: 12.5, fontWeight: 700, textAlign: 'right' }}>{fmtEuros(remaining)}</span>
            </div>
          </div>
        )}
      </div>

      {renderPicker()}

      {/* ── tuiles joueurs (COURT à parts) ── */}
      {isCourt && players > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: enhanced ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(184px, 1fr))', gap: 10, padding: '16px 18px 4px' }}>
          {statuses.map(renderTile)}
          {unpaid.length > 1 && !settled && (
            <button type="button" onClick={() => setSelected(new Set(unpaid.map((s) => s.index)))}
              style={{ gridColumn: '1 / -1', padding: '10px 0', borderRadius: 12, border: 'none', background: th.surface2, boxShadow: 'none', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
              Tout le reste — {unpaid.length} parts · {fmtEuros(unpaid.reduce((s, x) => s + x.amountCents, 0))}
            </button>
          )}
        </div>
      )}

      {/* ── zone d'action ── */}
      {settled ? (
        <div style={{ margin: '14px 18px', borderRadius: 14, padding: '18px 16px', background: `${SETTLED_TINT}14`, boxShadow: `inset 0 0 0 1px ${SETTLED_TINT}44`, display: 'flex', alignItems: 'center', gap: 10, fontSize: 17, fontWeight: 700, color: th.settled }}>
          {saving
            ? <span role="status">Enregistrement des règlements…</span>
            : <><Icon name="check" size={20} color={th.settled} />Soldé · {fmtEuros(paid)} réglés</>}
        </div>
      ) : due <= 0 ? (
        <div style={{ margin: '14px 18px' }}>
          <button type="button" onClick={onOpenDetails} style={{ width: '100%', height: 44, border: 'none', borderRadius: 12, background: th.accent, color: th.onAccent, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>Encaisser un montant…</button>
        </div>
      ) : (
        <div style={{ margin: '12px 18px 16px', borderRadius: 14, background: th.bgElev, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: '14px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
              {isCourt && players > 0
                ? `${selected.size} joueur${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''}`
                : 'Reste à encaisser'}
            </span>
            {editable && customText != null ? (
              <input aria-label="Montant à encaisser" inputMode="decimal" autoFocus value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                style={{ ...moneyStyle(th, 'display'), marginLeft: 'auto', width: 130, textAlign: 'right', border: 'none', borderBottom: `2px solid ${customInvalid ? th.danger : th.accent}`, background: 'transparent', color: th.text, outline: 'none' }} />
            ) : (
              <span data-testid="cx-total" style={{ ...moneyStyle(th, 'display'), marginLeft: 'auto' }}>{fmtEuros(selTotal)}</span>
            )}
          </div>
          {editable && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -6, marginBottom: 10, fontSize: 12.5 }}>
              {customText == null ? (
                <button type="button" onClick={() => setCustomText(String(selTotal / 100).replace('.', ','))}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 12.5, fontWeight: 600, textDecoration: 'underline', padding: 0 }}>Modifier le montant</button>
              ) : customInvalid ? (
                <span style={{ color: th.danger, fontWeight: 600 }}>Entre 0,01 € et {fmtEuros(remaining)} (reste dû du terrain)</span>
              ) : (
                <button type="button" onClick={() => setCustomText(null)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 12.5, fontWeight: 600, textDecoration: 'underline', padding: 0 }}>Revenir à la part ({fmtEuros(baseTotal)})</button>
              )}
            </div>
          )}
          {payAtClubOnly ? (
            /* Option club « paiement au club » : un seul bouton, pas de choix de moyen. */
            <button type="button" disabled={cannotPay} onClick={() => paySelection('CLUB', 'CLUB')}
              style={{ ...payBtn(true), opacity: cannotPay ? 0.45 : 1 }}>
              <Icon name="check" size={16} color={th.onAccent} />Encaissé · {fmtEuros(selTotal)}
            </button>
          ) : (
            <>
              {/* Largeur bornée : la rangée de moyens tombe de la MÊME façon (≈ 4/rangée)
                  quel que soit le conteneur — colonne « Caisse » étroite OU modale Planning
                  large OU grand écran (le register a maxWidth 900). Avec flex-basis 130 + gap 10,
                  660 fait tenir 4 boutons (550) et pas 5 (690) → disposition identique partout. */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, maxWidth: 660 }}>
                {methods.map((m) => {
                  const key = `${m.method}:${m.label}`;
                  const done = flash === key;
                  return (
                    <button key={key} type="button" disabled={cannotPay}
                      onClick={() => paySelection(key, m.method, undefined, m.note)}
                      style={{ ...payBtn(false, done), flex: '1 1 130px', width: 'auto', opacity: cannotPay && !done ? 0.45 : 1 }}>
                      <Icon name={done ? 'check' : counterIcon(m)} size={15} color={done ? th.onAccent : th.accentInk} />{m.label}
                    </button>
                  );
                })}
              </div>
              {/* Carnet / porte-monnaie : bouton secondaire, largeur au contenu (label déjà complet via packageLabel). */}
              {pk && single && (
                <div style={{ marginTop: 10 }}>
                  <button type="button" disabled={cannotPay} onClick={() => paySelection(`pack:${pk.id}`, pk.kind === 'ENTRIES' ? 'PACK_CREDIT' : 'WALLET', pk.id)}
                    title={`Régler avec ${packageLabel(pk)}`}
                    style={{ ...payBtn(false, flash === `pack:${pk.id}`), width: 'auto', height: 46, padding: '0 18px', color: flash === `pack:${pk.id}` ? th.onAccent : th.accent, fontSize: 14 }}>
                    <Icon name={flash === `pack:${pk.id}` ? 'check' : pk.kind === 'ENTRIES' ? 'ticket' : 'wallet'} size={15} color={flash === `pack:${pk.id}` ? th.onAccent : th.accent} />{packageLabel(pk)}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── pied ── */}
      <div style={{ display: 'flex', alignItems: 'center', padding: '0 18px 14px', fontSize: 12.5 }}>
        <button type="button" disabled={saving} onClick={onCancel} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>Annuler la réservation</button>
        {enhanced && <button type="button" disabled={saving} onClick={onOpenDetails} style={{ marginLeft: 'auto', color: th.accentInk, background: 'transparent', border: 'none', cursor: 'pointer' }}>Historique, reçus et options</button>}
      </div>

      {/* ── toast Annuler (snackbar fixe en bas — ne recouvre jamais les moyens de paiement) ── */}
      {toast && (
        <div role="status" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 55, width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 12, background: th.text, color: th.bg, borderRadius: 12, padding: '11px 16px', fontSize: 12.5, fontWeight: 600, boxShadow: th.shadow }}>
          <span style={{ flex: 1 }}>{saving ? toast.label + ' · enregistrement en cours…' : '✓ ' + toast.label + ' encaissé'}</span>
          <button type="button" onClick={() => undoToast(toast)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.accentInk, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, padding: 0 }}>Annuler</button>
        </div>
      )}
    </div>
  );
}
