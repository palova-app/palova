'use client';
import { useState, useEffect, useRef, ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { api, TimeSlot, Reservation, MemberPackage, MyQuotaStatus, PlayingSide, Subscription } from '@/lib/api';
import { packageLabel, canCover, remainingAfterLabel, paidWithLabel, pickPackageFor } from '@/lib/caisse/packages';
import { coveringSubscription, coverageLabel } from '@/lib/caisse/subscriptions';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, Theme, gaugeTrack, dangerBanner } from '@/lib/theme/theme';
import { durationLabel } from '@/lib/booking/duration';
import { Btn } from '@/components/ui/atoms';
import { QuotaStatus } from '@/components/quota/QuotaStatus';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { capacityFor, courtFormat, defaultPlayFormat, hasFormatChoice, PlayFormat } from '@/lib/booking/courtType';
import { shareDivisor } from '@/lib/match/matchShares';
import { sportHasTeams } from '@/lib/level/level';
import { cancellationPolicyLabel, quotaBites } from '@/lib/booking/reservations';
import { hasAcceptedCgv, rememberCgvAccepted } from '@/lib/club/cgv';
import { CgvConsent } from '@/components/legal/CgvConsent';
import { Icon, IconName } from '@/components/ui/Icon';
import { SheetShell } from '@/components/ui/SheetShell';
import { BookingSuccess } from '@/components/booking/BookingSuccess';
import { SlotHeaderCard } from '@/components/booking/SlotHeaderCard';

const StripePaymentStep = dynamic(() => import('@/components/booking/StripePaymentStep'), { ssr: false });

interface BookingModalProps {
  /** Continue an existing waitlist offer without acquiring a second hold. */
  initialReservation?: Reservation;
  initialExpiresAt?: string;
  slot: TimeSlot;
  resourceId: string;
  price: string;
  duration: number;
  token: string;
  timezone?: string;
  /** Slug du club — active l'ajout de partenaires (annuaire des membres). */
  slug?: string;
  /** Nombre max de joueurs du terrain (single = 2, double = 4) — plafonne les partenaires. */
  maxPlayers?: number;
  /** Clé du sport (padel, tennis…) — capacité nominale du terrain. */
  sportKey?: string;
  /** Format du terrain (single/double) — badge au récap. */
  format?: string;
  /** Sport loué EN ENTIER (simulateur de golf) : celui qui réserve paie tout — ni prix par
   *  personne, ni choix « ma part / toute la partie ». */
  soldWhole?: boolean;
  /** Nom du terrain (ex. « Court 1 ») — affiché au récap. */
  resourceName?: string;
  /** Soldes prépayés utilisables du joueur sur ce club (option « payer avec mon carnet »). */
  packages?: MemberPackage[];
  /** Abonnements actifs du joueur sur ce club (couverture du créneau au booking). */
  subscriptions?: Subscription[];
  /** État des quotas du joueur (compteur affiché à la confirmation) — null si pas de quota. */
  quotaStatus?: MyQuotaStatus | null;
  onClose: () => void;
  /** `paid` (optionnel) résume un règlement par solde prépayé (moyen + restant). */
  onConfirmed: (reservation: Reservation, paid?: { label: string }) => void;
  /** ID du club (pour les appels Stripe). */
  clubId?: string;
  /** Exige un paiement CB en ligne. */
  requireOnlinePayment?: boolean;
  /** Exige une empreinte bancaire (anti-no-show). */
  requireCardFingerprint?: boolean;
  /** Le club a déjà une carte enregistrée pour le joueur → pas de réenregistrement d'empreinte. */
  hasCardOnFile?: boolean;
  /** Le compte Stripe Connect du club est ACTIF — le paiement en ligne facultatif est proposable. */
  stripeActive?: boolean;
  /** Côté de jeu DÉJÀ déclaré par le viewer. `null` (chargé, rien de déclaré) + créneau padel ⇒
   *  on le lui demande avant de confirmer. `undefined` = pas encore chargé ⇒ on ne demande rien
   *  (poser la question à quelqu'un qui a déjà répondu serait pire que de ne pas la poser). */
  viewerPlayingSide?: PlayingSide | null;
  /** Délai d'annulation gratuite du club (heures avant le début) — affichage récap. */
  cancellationCutoffHours?: number;
  /** Remboursement en cas d'annulation dans les délais — affichage récap. */
  refundOnCancelWithinCutoff?: boolean;
}

const HOLD_SECONDS = 300; // miroir de HOLD_TTL_SECONDS (backend)

const BOOKING_ERRORS: Record<string, string> = {
  WAITLIST_OFFER_EXPIRED: 'Votre priorité a expiré. Consultez Mes demandes pour retrouver les disponibilités.',
  WAITLIST_SCHEDULE_CONFLICT: 'Vous avez déjà une réservation à cet horaire.',
  MEMBERSHIP_BLOCKED: 'Votre accès aux réservations de ce club a changé. Contactez le club.',
  SLOT_NOT_AVAILABLE:     "Ce créneau vient d'être pris. Choisissez-en un autre.",
  SLOT_ALREADY_HELD:      "Ce créneau vient d'être pris. Choisissez-en un autre.",
  // Panne passagère du verrou de tenue de place : surtout ne pas dire « créneau pris », ce
  // serait faux et le joueur irait en chercher un autre pour rien.
  BOOKING_LOCK_UNAVAILABLE: 'La réservation est momentanément indisponible. Réessayez dans un instant.',
  QUOTA_PEAK_REACHED:     'Vous avez atteint votre nombre maximum de réservations en heures pleines.',
  QUOTA_OFFPEAK_REACHED:  'Vous avez atteint votre nombre maximum de réservations en heures creuses.',
  // Sans nommer la ressource : un simulateur n'est pas un terrain.
  TOO_MANY_PLAYERS:       'Trop de joueurs pour cette réservation.',
  PARTNER_NOT_MEMBER:     "Un partenaire n'est pas membre du club.",
  PARTNER_DUPLICATE:      'Un partenaire figure en double.',
  RESERVATION_NOT_PENDING: 'La pré-réservation a expiré. Veuillez recommencer.',
  // Pré-conditions de paiement (gardes serveur) — jamais affichées en code brut.
  ONLINE_PAYMENT_REQUIRED: 'Ce club exige le paiement en ligne pour réserver.',
  CARD_FINGERPRINT_REQUIRED: "Ce club demande d'enregistrer une carte bancaire (protection no-show). Acceptez les conditions, puis enregistrez votre carte.",
  CGV_NOT_ACCEPTED:        'Veuillez accepter les conditions générales de vente.',
  PAYMENT_NOT_SUCCEEDED:   "Le paiement n'a pas abouti. Veuillez réessayer.",
  SETUP_NOT_SUCCEEDED:     "L'enregistrement de la carte n'a pas abouti. Veuillez réessayer.",
};

/**
 * Bloc d'info « Conditions d'annulation » — PURE information (lecture seule),
 * volontairement distinct des cartes de choix au-dessus : pas de bordure « carte »,
 * fond plat discret et titre en petit capitale → ne se lit pas comme une option à cocher.
 */
function CancellationNotice({ text, th }: { text: string; th: Theme }) {
  return (
    <div style={{ marginTop: 16, background: th.surface2, borderRadius: 12, padding: '11px 13px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span style={{ width: 26, height: 26, flex: '0 0 auto', borderRadius: 8, background: '#fff1e9', color: '#f97316', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>↺</span>
      <div>
        <div style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textMute, marginBottom: 2 }}>Conditions d&apos;annulation</div>
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.45 }}>{text}</div>
      </div>
    </div>
  );
}

export default function BookingModal({
  slot, resourceId, price, duration, token, timezone, slug, maxPlayers, sportKey, format, soldWhole = false, resourceName, packages = [], subscriptions = [], quotaStatus, onClose, onConfirmed,
  clubId, requireOnlinePayment, requireCardFingerprint, hasCardOnFile, stripeActive, cancellationCutoffHours, refundOnCancelWithinCutoff,
  viewerPlayingSide, initialReservation, initialExpiresAt,
}: BookingModalProps) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();

  const [phase, setPhase]             = useState<'holding' | 'held' | 'error' | 'confirmed'>('holding');
  // Résa confirmée + résumé du paiement (affichage succès) + note pour onConfirmed.
  const [confirmedInfo, setConfirmedInfo] = useState<{ reservation: Reservation; summary: string; restantEuros?: number; paid?: { label: string } } | null>(null);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(HOLD_SECONDS);
  const [errorMsg, setErrorMsg]       = useState('');
  const [busy, setBusy]               = useState(false); // confirm/applyHoldSetup en vol
  const didHold                       = useRef(false);   // garde anti double-hold (StrictMode)
  const settled                       = useRef(false);   // résa réglée (confirmée OU annulée par l'utilisateur) → ne pas (ré)annuler
  const reservationRef                = useRef<Reservation | null>(null); // dernière résa connue (même avant le setState)
  const closedRef                     = useRef(false);   // l'utilisateur a fermé (handleClose) — distinct du faux démontage StrictMode

  // Soldes prépayés valables pour le sport du terrain réservé : un carnet/porte-monnaie
  // limité à certains sports (`template.sportKeys`) n'apparaît que si ce sport correspond ;
  // `sportKeys` vide = tous sports. Sans sportKey connu, on n'exclut rien (pas de régression).
  const sportPackages = sportKey
    ? packages.filter((p) => {
        const keys = p.template?.sportKeys ?? [];
        return keys.length === 0 || keys.includes(sportKey);
      })
    : packages;

  // Défaut intelligent : abonnement couvrant (via l'effet useSub) > premier solde prépayé
  // capable de couvrir > régler au club. Jamais de carnet pré-choisi si le club impose
  // le paiement en ligne (l'avenue carnet reste disponible derrière « changer »).
  const [paySource, setPaySource]     = useState<string | null>(() => {
    if (requireOnlinePayment) return null;
    if (coveringSubscription(subscriptions, { sportKey: sportKey ?? '', isOffPeak: slot.offPeak ?? false })) return null;
    // ⚠️ La part, pas le total : un solde de 12 € couvre désormais une place à 10 € sur un
    // terrain à 40 €, alors qu'il était écarté quand le carnet réglait le terrain entier.
    // Formule dupliquée (dispo plus bas comme `shareCents`) car cet initialiseur s'exécute
    // avant que ces constantes existent dans le composant.
    const totalCentsInit = Math.round(Number(slot.price ?? price) * 100);
    const shareCentsInit = Math.round(totalCentsInit / shareDivisor(soldWhole, capacityFor(sportKey, format, defaultPlayFormat(sportKey))));
    return pickPackageFor(sportPackages, shareCentsInit)?.id ?? null;
  });
  // Ligne de paiement repliée par défaut (« … · changer ») → dépliée révèle les avenues.
  const [payExpanded, setPayExpanded] = useState(false);
  const [useSub, setUseSub]           = useState(false); // utiliser l'abonnement couvrant (défaut true s'il existe)
  // Acceptation CGV — requise dès qu'on passe par une empreinte/paiement CB Stripe.
  const [cgvAccepted, setCgvAccepted] = useState(false);
  // Acceptation retrouvée en mémoire locale (joueur récurrent) → rappel au lieu de la carte.
  const [cgvPreAccepted, setCgvPreAccepted] = useState(false);
  // Incrémenté quand on tape le CTA sans avoir coché → la carte CGV pulse.
  const [cgvNudge, setCgvNudge] = useState(0);
  // Le club a-t-il publié ses CGV ? ('published' → lien /cgv ; 'fallback' → CGV plateforme).
  const [cgvStatus, setCgvStatus]     = useState<'published' | 'fallback' | null>(null);
  // Empreinte forcée : le backend a renvoyé CARD_FINGERPRINT_REQUIRED alors que la prop
  // requireCardFingerprint était périmée (toggle activé après le chargement de la page).
  const [fingerprintForced, setFingerprintForced] = useState(false);
  // Avenue de paiement (mutuellement exclusive avec un carnet) : régler au club ou en ligne.
  const [payMode, setPayMode]         = useState<'club' | 'online'>(requireOnlinePayment ? 'online' : 'club');
  // Paiement en ligne OU porte-monnaie : régler sa PART (défaut) ou TOUTE la partie. ⚠️ UN SEUL
  // booléen partagé entre les deux avenues (`onlineShare` le lit pour la CB, `prepaidWhole` pour
  // le porte-monnaie) : tout bouton qui CHANGE d'avenue doit le remettre à `false`, sinon un
  // « Toute la partie » choisi pour la CB contamine silencieusement le porte-monnaie choisi
  // juste après (et réciproquement) — trouvé en revue, cf. les 4 `setPayWholeMatch(false)`
  // ci-dessous.
  const [payWholeMatch, setPayWholeMatch] = useState(false);
  // Multi-joueurs : bloc « Organisez votre partie » (joueurs + ouverture aux membres, cette
  // dernière restreinte au padel) affiché sur l'écran de succès dès qu'un court a plusieurs
  // places et un club connu.
  const cap = maxPlayers ?? 1;
  const showPartners = !!slug && cap > 1;
  const euros = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ','));

  // Prix du créneau calculé par le backend (slot.price : tarif creux ssi
  // entièrement en heures creuses) ; repli sur le prix du terrain.
  const totalCents = Math.round(Number(slot.price ?? price) * 100);
  const totalEuros = totalCents / 100;
  const totalPrice = totalCents % 100 === 0 ? String(totalCents / 100) : (totalCents / 100).toFixed(2).replace('.', ',');
  const durLabel = durationLabel(duration);

  // Couverture par abonnement : le créneau est creux ssi slot.offPeak (calculé par le backend,
  // = entièrement en heures creuses). On cherche le 1er abo qui couvre ce sport/ce créneau.
  const isOffPeak = slot.offPeak ?? false;
  const cover = coveringSubscription(subscriptions, { sportKey: sportKey ?? '', isOffPeak });

  // Simple ou double (tennis, badminton, pickleball) : le joueur choisit, la capacité — donc le
  // prix d'une place — suit. Défaut = celui que la tenue de place a posé côté serveur.
  const [playFormat, setPlayFormat] = useState<PlayFormat | null>(() => defaultPlayFormat(sportKey));
  const showFormatChoice = hasFormatChoice(sportKey) && format !== 'single' && !soldWhole;
  // ⚠️ Le choix part au serveur DÈS le clic : la part payée en ligne est calculée côté serveur
  // sur la réservation. Confirmer ou créer un paiement attend donc cet envoi.
  const formatSync = useRef<Promise<unknown> | null>(null);
  const choosePlayFormat = (next: PlayFormat) => {
    if (!reservation || next === playFormat) return;
    const prev = playFormat;
    setPlayFormat(next);
    formatSync.current = api.applyHoldSetup(reservation.id, token, { playFormat: next }).catch(() => {
      setPlayFormat(prev);
      setErrorMsg('Impossible de changer le format — réessayez.');
    });
  };
  // Récap : capacité nominale du terrain (sport + format + choix) → prix par personne (toujours affiché).
  const capacity = capacityFor(sportKey, format, playFormat);
  // Loué en entier : une seule « place » payante, celle de l'organisateur (miroir serveur).
  const shareCents = Math.round(totalCents / shareDivisor(soldWhole, capacity));
  const perPerson = euros(shareCents);
  // La part en euros — même source que `perPerson`, qui n'est qu'un libellé formaté. ⚠️ Ne
  // jamais recalculer `totalEuros / capacity` ailleurs : deux diviseurs divergent sur un
  // arrondi, et celui-ci est déjà d'accord avec le serveur.
  const perPersonEuros = shareCents / 100;

  const shareTooSmall = shareCents < 50; // minimum Stripe (0,50 €) → le backend refuse (AMOUNT_TOO_SMALL)

  // Le prépayé règle la part par défaut, comme la CB. Un CARNET n'a pas le choix : une entrée
  // vaut une place, « toute la partie » vaudrait quatre entrées.
  const selPkgKind = paySource ? sportPackages.find((p) => p.id === paySource)?.kind ?? null : null;
  const prepaidWhole = payWholeMatch && selPkgKind === 'WALLET';
  const prepaidEuros = prepaidWhole ? totalEuros : perPersonEuros;

  // Le paiement en ligne est-il disponible ? (compte Stripe actif, ou imposé par le club)
  const onlineAvailable = !!stripeActive || !!requireOnlinePayment;
  // Cas défensif : le club EXIGE le paiement en ligne mais son compte Stripe n'est pas actif.
  const onlineRequiredButUnavailable = !!requireOnlinePayment && !stripeActive;
  // En ligne : la part par personne par défaut ; l'utilisateur peut choisir de régler
  // toute la partie (payWholeMatch). Part trop faible (< 0,50 €) → total forcé.
  // Loué en entier : pas de « part », le montant EST le prix du créneau.
  const onlineShare = !soldWhole && !shareTooSmall && !payWholeMatch;
  const onlineAmountLabel = onlineShare ? `${perPerson}€` : `${totalPrice}€`;

  // Y a-t-il autre chose à choisir que le défaut ? (sinon, pas de bouton « changer »)
  const avenueCount = (cover ? 1 : 0) + sportPackages.length + (onlineAvailable ? 1 : 0) + (requireOnlinePayment ? 0 : 1);
  const hasAlternatives = avenueCount > 1;
  // Quand le paiement en ligne est possible et qu'il existe plusieurs avenues, on affiche
  // directement les possibilités (au lieu de la ligne repliée « … · changer » qui cacherait
  // l'option « Payer en ligne »). Le repli reste pour les cas sans paiement en ligne.
  const showAvenues = payExpanded || (onlineAvailable && hasAlternatives);

  // La confirmation va-t-elle passer par un intent CB Stripe (paiement OU empreinte) ?
  // Miroir exact de la condition de bascule dans handleConfirm. Dans ce cas seulement,
  // on exige l'acceptation des CGV (le backend l'impose aussi côté serveur).
  // L'empreinte n'est exigée que si le club n'a pas déjà la carte du joueur.
  const needsFingerprint = (!!requireCardFingerprint || fingerprintForced) && !hasCardOnFile;
  const cardIntentPath = !useSub && !paySource && ((payMode === 'online' && onlineAvailable) || needsFingerprint);
  // Chemin Stripe réellement jouable (paiement en ligne ou empreinte) : le formulaire Stripe
  // s'affiche en place des boutons « Abandonner / Valider ». Exclut le cas défensif « en ligne
  // imposé mais Stripe inactif » (qui garde une rangée d'action avec bouton désactivé).
  const cardPath = cardIntentPath && !onlineRequiredButUnavailable;

  // Hold au montage : pose le blocage Redis (organisateur seul, sans partenaires/visibilité).
  // Les joueurs/visibilité choisis ensuite sont appliqués via applyHoldSetup avant la confirmation.
  // Le hold est posé UNE seule fois (garde didHold). Pas de cleanup ici : en dev,
  // React StrictMode monte le composant 2× et un cleanup poserait alive=false sur le
  // hold en vol → à sa résolution il s'annulerait au lieu de passer en 'held' (créneau
  // bloqué « pour toujours »). La libération en cas de fermeture passe par closedRef
  // (posé par handleClose), jamais par le faux démontage de StrictMode.
  useEffect(() => {
    if (didHold.current) return;
    didHold.current = true;
    (async () => {
      try {
        const res = initialReservation ?? await api.holdSlot(
          { resourceId, startTime: slot.startTime, endTime: slot.endTime }, token,
        );
        reservationRef.current = res;
        // Fermé avant l'arrivée du blocage : le serveur a réservé mais plus personne ne
        // confirmera → on libère (sinon lock Redis orphelin 5 min).
        if (closedRef.current) {
          if (!settled.current) { settled.current = true; api.cancelReservation(res.id, token).catch(() => {}); }
          return;
        }
        setReservation(res);
        setSecondsLeft(initialExpiresAt ? Math.max(0, Math.floor((Date.parse(initialExpiresAt) - Date.now()) / 1000)) : HOLD_SECONDS);
        setPhase('held');
      } catch (err) {
        if (closedRef.current) return;
        setErrorMsg(BOOKING_ERRORS[(err as Error).message] ?? (err as Error).message);
        setPhase('error');
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Abonnement couvrant : sélectionné par défaut dès qu'il existe (le joueur peut le désélectionner
  // en choisissant un autre mode de paiement). Réinitialise quand l'abo couvrant change.
  useEffect(() => {
    setUseSub(!!cover);
  }, [cover?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pré-coche la case CGV si le joueur a déjà accepté les conditions de CE club
  // (mémoire locale). Lu en effet — jamais au render — car le deep-link
  // `?resource=&start=` peut pré-ouvrir la modale (hydration-safe). La trace légale
  // est enregistrée à la création de l'intent puis à la confirmation ; ceci ne fait que pré-cocher.
  useEffect(() => {
    if (hasAcceptedCgv(slug)) { setCgvAccepted(true); setCgvPreAccepted(true); }
  }, [slug]);

  // Au moment où le chemin CB Stripe devient actif, on vérifie (une seule fois) si le
  // club a publié ses CGV. Publié → lien vers /cgv ; sinon (PAGE_NOT_FOUND ou erreur) →
  // repli sur les conditions générales de la plateforme.
  useEffect(() => {
    if (!cardIntentPath || cgvStatus !== null) return;
    if (!slug) { setCgvStatus('fallback'); return; }
    let cancelled = false;
    api.getClubPage(slug, 'CGV')
      .then(() => { if (!cancelled) setCgvStatus('published'); })
      .catch(() => { if (!cancelled) setCgvStatus('fallback'); });
    return () => { cancelled = true; };
  }, [cardIntentPath, slug, cgvStatus]);

  // Timer : tourne en phase held ; à 0 → écran d'erreur.
  useEffect(() => {
    if (phase !== 'held') return;
    if (secondsLeft <= 0) {
      setPhase('error');
      setErrorMsg('La pré-réservation a expiré. Veuillez recommencer.');
      return;
    }
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, secondsLeft]);
  const urgent = secondsLeft <= 60;

  // ── Rattrapage du côté de jeu ───────────────────────────────────────────────
  // Le champ est obligatoire à l'inscription depuis le 2026-08-15, mais aucun compte antérieur
  // (ni aucune fiche créée par le club) ne le porte — et c'est ici que passe l'organisateur.
  // ⚠️ La question ne se pose PAS ici (décision d'Emil, 2026-08-16) : elle est passée à l'écran
  // de succès, où l'on organise la partie et où le mini-terrain montre le déplacement. Le tunnel
  // ne fait plus que décider s'il y a lieu de la poser là-bas.
  const needsSide = sportKey === 'padel' && capacity >= 4 && viewerPlayingSide === null;

  const handleConfirm = async () => {
    if (!reservation || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await formatSync.current;
      // Source de paiement : abonnement couvrant prioritaire, sinon carnet, sinon rien (régler au club).
      const paymentSource = useSub && cover ? { subscriptionId: cover.id }
        : paySource ? { packageId: paySource, scope: prepaidWhole ? 'full' as const : 'share' as const } : undefined;
      const usedPkg = paySource ? sportPackages.find((p) => p.id === paySource) ?? null : null;
      const confirmed = await api.confirmReservation(
        reservation.id, token, paymentSource ? { paymentSource } : undefined,
      );
      settled.current = true; // réservation confirmée → le cleanup ne doit pas l'annuler
      // ⚠️ Le titulaire reste responsable du terrain ENTIER : ne rien dire, c'est le laisser
      // croire qu'il a soldé sa réservation en réglant sa part. Ce qui vient d'être réglé : la
      // part prépayée, la part couverte par l'abonnement, ou rien (« à régler au club » ne
      // règle rien à cet instant).
      const regleEuros = usedPkg ? prepaidEuros : (useSub && cover ? perPersonEuros : 0);
      const restantEuros = Math.max(0, totalEuros - regleEuros);
      setConfirmedInfo({
        reservation: confirmed,
        summary: useSub && cover ? 'Votre part couverte par votre abonnement'
          : usedPkg ? paidWithLabel(usedPkg, prepaidEuros)
          : 'À régler au club',
        restantEuros,
        paid: usedPkg ? { label: paidWithLabel(usedPkg, prepaidEuros) } : undefined,
      });
      setPhase('confirmed');
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'INSUFFICIENT_BALANCE') { setPaySource(null); setPayExpanded(true); setErrorMsg('Solde insuffisant — réglez au club.'); return; }
      // ⚠️ Un abonnement ne « solde » jamais le terrain (il ne couvre que la part) : ce cas
      // exige l'empreinte au même titre qu'un prépayé partiel (cf. reservation.service.ts).
      // `useSub` DOIT être vidé ici, pas seulement `paySource` — sinon `cardIntentPath` reste
      // gardé par `!useSub` et le formulaire d'empreinte n'apparaît jamais : l'abonné (défaut
      // pré-sélectionné dès qu'un abonnement couvre, cf. l'effet `setUseSub(!!cover)`) restait
      // bloqué sur un message d'erreur sans aucune action possible pour en sortir.
      if (msg === 'CARD_FINGERPRINT_REQUIRED') { setFingerprintForced(true); setPaySource(null); setUseSub(false); setErrorMsg(BOOKING_ERRORS.CARD_FINGERPRINT_REQUIRED); return; }
      if (BOOKING_ERRORS[msg] && msg !== 'SLOT_NO_LONGER_AVAILABLE') { setErrorMsg(BOOKING_ERRORS[msg]); return; }
      setPhase('error');
      setErrorMsg(msg === 'SLOT_NO_LONGER_AVAILABLE' ? 'Ce créneau a été pris entre-temps. Veuillez recommencer.' : (BOOKING_ERRORS[msg] ?? msg));
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    // closedRef signale aux effets que l'utilisateur a fermé (≠ faux démontage StrictMode).
    // Si le hold est déjà posé, on le LIBÈRE ICI, immédiatement — sans bloquer la fermeture
    // sur la réponse réseau (fire-and-forget) : le créneau se libère dès le clic « Abandonner »
    // / clic sur le fond, et la modale se ferme dans la foulée. Si le hold arrive APRÈS
    // (fermeture pendant le blocage), l'effet de montage le libère via closedRef.
    closedRef.current = true;
    const r = reservation ?? reservationRef.current;
    if (r && !settled.current) {
      settled.current = true;
      api.cancelReservation(r.id, token).catch(() => { /* cleanup job récupèrera */ });
    }
    onClose();
  };

  // Fermeture de l'écran de succès (« Terminé » ou backdrop) : c'est ICI que la page
  // est prévenue — même contrat onConfirmed qu'avant, décalé à la fin de l'organisation.
  const handleDone = () => {
    if (!confirmedInfo) return;
    onConfirmed(confirmedInfo.reservation, confirmedInfo.paid);
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  // ── Briques de présentation (closure sur le thème) ──────────────────────────
  // Intitulé de section : micro-icône + label majuscule discret, rythme constant.
  const sectionLabel = (icon: IconName, label: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
      <Icon name={icon} size={13} color={th.textMute} />
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute }}>{label}</span>
    </div>
  );
  // Carte d'avenue de paiement (sélectionnable) : anneau + lavis accent quand choisie.
  const payCard = (selected: boolean): React.CSSProperties => ({
    border: `1.5px solid ${selected ? th.accent : th.lineStrong}`,
    background: selected ? `${th.accent}14` : th.surface,
    borderRadius: 14,
    transition: 'border-color .15s, background .15s',
  });
  // Tuile-icône de l'avenue (pleine quand choisie).
  const payTile = (selected: boolean): React.CSSProperties => ({
    width: 36, height: 36, flex: '0 0 auto', borderRadius: 10,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: selected ? th.accent : `${th.accent}14`,
  });
  const payTitle: React.CSSProperties = { flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text };
  const payDesc: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, lineHeight: 1.4, marginTop: 3, paddingLeft: 48 };
  // Pastille de validation (✓) sur la carte choisie.
  const checkBadge = (
    <span style={{ width: 22, height: 22, flex: '0 0 auto', borderRadius: '50%', background: th.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="check" size={13} color={th.onAccent} />
    </span>
  );
  // Bouton radio des avenues de paiement : cercle vide quand non choisi, rempli (✓) quand choisi.
  // Le cercle TOUJOURS visible (même vide) signale clairement « choix unique entre ces options ».
  const radioDot = (selected: boolean) => (
    <span style={{ width: 22, height: 22, flex: '0 0 auto', borderRadius: '50%',
      border: `2px solid ${selected ? th.accent : th.lineStrong}`, background: selected ? th.accent : 'transparent',
      display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'border-color .15s, background .15s' }}>
      {selected && <Icon name="check" size={12} color={th.onAccent} />}
    </span>
  );

  return (
    <SheetShell appearance="reservation" label={phase === 'confirmed' ? 'Réservation confirmée' : 'Réserver un créneau'}
      onClose={phase === 'confirmed' ? handleDone : handleClose}>
        {/* Barre de timer fine (cachée en phase error / confirmed) */}
        {phase !== 'error' && phase !== 'confirmed' && (
          <div style={gaugeTrack(th, 4, 0)}>
            <div style={{ height: '100%', width: `${(secondsLeft / HOLD_SECONDS) * 100}%`, background: urgent ? ACCENTS.coral : th.accent, transition: 'width 1s linear' }} />
          </div>
        )}
        <div style={{ padding: '16px 20px 30px' }}>

          {phase === 'error' ? (
            <>
              <div style={dangerBanner(th)}>{errorMsg}</div>
              <div style={{ marginTop: 14 }}><Btn full variant="surface" onClick={onClose}>Fermer</Btn></div>
            </>
          ) : phase === 'confirmed' && confirmedInfo ? (
            <BookingSuccess
              reservationId={confirmedInfo.reservation.id}
              token={token} summary={confirmedInfo.summary} restantEuros={confirmedInfo.restantEuros}
              slot={slot} timezone={timezone} resourceName={resourceName} duration={duration}
              showPartners={showPartners}
              askSide={needsSide}
              onDone={handleDone}
            />
          ) : (
            <>
              {/* En-tête : pill « créneau bloqué » + chip timer */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
                  color: phase === 'held' ? th.successInk : th.textMute, background: phase === 'held' ? `${th.success}22` : th.surface2, borderRadius: 999, padding: '5px 12px 5px 10px' }}>
                  {phase === 'held'
                    ? <><span style={{ width: 7, height: 7, borderRadius: '50%', background: th.success, boxShadow: `0 0 0 4px ${th.success}2e` }} />Créneau bloqué pour vous</>
                    : <><span style={{ width: 7, height: 7, borderRadius: '50%', background: th.textFaint }} />Blocage du créneau…</>}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: th.fontMono, fontWeight: 700, fontSize: 13,
                  color: urgent ? ACCENTS.coral : th.textMute, background: urgent ? `${ACCENTS.coral}1f` : th.surface2, borderRadius: 999, padding: '4px 11px' }}>
                  <Icon name="clock" size={12} color={urgent ? ACCENTS.coral : th.textMute} />{mm}:{ss}
                </span>
              </div>

              {/* Header carte hero (partagé avec la feuille « rejoindre une partie ») */}
              <SlotHeaderCard
                title={resourceName ?? 'Court'}
                icon={sportHasTeams(sportKey) ? 'ball' : 'flag'}
                // « Double / Simple » ne veut rien dire hors d'un sport camp contre camp.
                chip={showFormatChoice ? (playFormat === 'DOUBLE' ? 'Double' : 'Simple')
                  : sportHasTeams(sportKey) ? (courtFormat(format) ?? 'Double') : undefined}
                amount={`${totalPrice}€`} amountNote={soldWhole ? undefined : <>≈ {perPerson} € / pers · {capacity} j.</>}
                startTime={slot.startTime} endTime={slot.endTime} timezone={timezone}
                durationLabel={durLabel} offPeak={slot.offPeak ?? false} />

              {/* Contenu interactif : visible une fois le créneau sécurisé (phase held). */}
              {phase === 'held' && (
              <>
              {showFormatChoice && (
                <div role="group" aria-label="Simple ou double" style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                  {(['SINGLE', 'DOUBLE'] as const).map((f) => {
                    const on = playFormat === f;
                    return (
                      <button key={f} type="button" aria-pressed={on} onClick={() => choosePlayFormat(f)}
                        style={{
                          flex: 1, padding: '10px 12px', borderRadius: 12, cursor: 'pointer',
                          border: 'none', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600,
                          background: on ? th.accent : th.surface2, color: on ? th.onAccent : th.text,
                          boxShadow: on ? 'none' : `inset 0 0 0 1px ${th.line}`,
                        }}>
                        {f === 'SINGLE' ? 'Simple · 2 joueurs' : 'Double · 4 joueurs'}
                      </button>
                    );
                  })}
                </div>
              )}
              {/* Quota : affiché seulement s'il mord (≤ 1 résa possible pour la classe du créneau). */}
              {quotaStatus && quotaBites(quotaStatus, isOffPeak) && (
                <div style={{ marginTop: 16 }}>
                  <QuotaStatus status={quotaStatus} compact />
                </div>
              )}

              {/* Choix du mode de paiement — avenues mutuellement exclusives. */}
              <div style={{ marginTop: 20 }}>
                {sectionLabel('card', 'Mode de paiement')}
                {!showAvenues ? (() => {
                  // Ligne repliée : le moyen pré-choisi + sa conséquence, bouton « changer » si alternatives.
                  const selPkg = paySource ? sportPackages.find((p) => p.id === paySource) ?? null : null;
                  const online = !useSub && !selPkg && payMode === 'online' && onlineAvailable;
                  const icon: IconName = useSub ? 'bolt' : selPkg ? (selPkg.kind === 'ENTRIES' ? 'ticket' : 'wallet') : online ? 'card' : 'home';
                  const title = useSub ? 'Couvert par votre abonnement' : selPkg ? packageLabel(selPkg) : online ? 'Payer en ligne' : 'Régler au club';
                  const desc = useSub && cover ? `${soldWhole ? 'Montant' : 'Votre part'} : ${perPerson}€ · ${coverageLabel(cover)}`
                    : selPkg ? `Après paiement : ${remainingAfterLabel(selPkg, prepaidEuros)}`
                    : online ? (onlineRequiredButUnavailable ? 'Paiement en ligne momentanément indisponible — contactez le club.'
                        : onlineShare ? `Votre part : ${perPerson}€ · ${totalPrice}€ ÷ ${capacity} joueurs` : `Montant : ${totalPrice}€`)
                    : requireCardFingerprint ? 'Carte en garantie · rien n’est débité · règlement sur place'
                    : 'Aucune carte enregistrée · vous réglez sur place';
                  return (
                    <div style={{ ...payCard(true), display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px' }}>
                      <span style={payTile(true)}><Icon name={icon} size={18} color={th.onAccent} /></span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text }}>{title}</span>
                        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 2 }}>{desc}</span>
                      </span>
                      {hasAlternatives && (
                        <button type="button" onClick={() => setPayExpanded(true)}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.accentInk, padding: 0, flex: '0 0 auto' }}>
                          changer
                        </button>
                      )}
                    </div>
                  );
                })() : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>

                  {/* Avenue 0 — couverture par abonnement (sélectionnée par défaut si le créneau est couvert). */}
                  {cover && (
                    <button type="button" onClick={() => { setUseSub(true); setPaySource(null); setPayMode('club'); setPayWholeMatch(false); }}
                      style={{ ...payCard(useSub), display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', cursor: 'pointer', padding: '11px 13px' }}>
                      <span style={payTile(useSub)}><Icon name="bolt" size={18} color={useSub ? th.onAccent : th.accentInk} /></span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text }}>Couvert par votre abonnement</span>
                        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 2 }}>Votre part : {perPerson}€ · {coverageLabel(cover)}</span>
                      </span>
                      {useSub && checkBadge}
                    </button>
                  )}

                  {/* Avenue 1 — régler au club (caché si paiement en ligne imposé). Toute la carte est cliquable (pas seulement le titre). */}
                  {!requireOnlinePayment && (() => {
                    const sel = !useSub && payMode === 'club' && !paySource;
                    return (
                    <button type="button" onClick={() => { setUseSub(false); setPayMode('club'); setPaySource(null); setPayWholeMatch(false); }}
                      style={{ ...payCard(sel), display: 'flex', flexDirection: 'column', width: '100%', textAlign: 'left', cursor: 'pointer', padding: '11px 13px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={payTile(sel)}><Icon name="home" size={18} color={sel ? th.onAccent : th.accentInk} /></span>
                        <span style={payTitle}>Régler au club</span>
                        {sel && checkBadge}
                      </span>
                      <span style={{ ...payDesc, display: 'block' }}>
                        {requireCardFingerprint
                          ? <>Votre carte sert de <b style={{ color: th.textMute }}>garantie, pas de paiement</b> : rien n’est débité. Le club ne prélève qu’en cas d’absence ; sinon vous réglez sur place.</>
                          : <>Vous réglez directement au club — <b style={{ color: th.textMute }}>aucune carte enregistrée</b>.</>}
                      </span>
                    </button>
                    );
                  })()}

                  {/* Avenue 2 — payer en ligne (visible si Stripe actif ou imposé). */}
                  {onlineAvailable && (() => {
                    const sel = !useSub && payMode === 'online' && !paySource;
                    return (
                    <div style={{ ...payCard(sel), padding: '11px 13px', opacity: onlineRequiredButUnavailable ? 0.55 : 1 }}>
                      <button type="button" disabled={onlineRequiredButUnavailable}
                        onClick={() => { setUseSub(false); setPayMode('online'); setPaySource(null); setPayWholeMatch(false); }}
                        style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', cursor: onlineRequiredButUnavailable ? 'default' : 'pointer', padding: 0 }}>
                        <span style={payTile(sel)}><Icon name="card" size={18} color={sel ? th.onAccent : th.accentInk} /></span>
                        <span style={payTitle}>Payer en ligne</span>
                        {sel && checkBadge}
                      </button>
                      {onlineRequiredButUnavailable ? (
                        <div style={payDesc}>Paiement en ligne momentanément indisponible — contactez le club.</div>
                      ) : sel && (
                        <div style={{ ...payDesc, color: th.textMute, fontSize: 12 }}>
                          {onlineShare
                            ? <>Votre part : <b style={{ color: th.text }}>{perPerson}€</b> <span style={{ color: th.textFaint }}>· {totalPrice}€ ÷ {capacity} joueurs</span></>
                            : <>Montant : <b style={{ color: th.text }}>{totalPrice}€</b>{!soldWhole && <span style={{ color: th.textFaint }}> · part trop faible (minimum 0,50 €)</span>}</>}
                        </div>
                      )}
                    </div>
                    );
                  })()}

                  {/* Avenue 3 — carnets/porte-monnaie prépayés (règlent la PART par défaut ;
                      le porte-monnaie peut aussi régler toute la partie, cf. choix ci-dessous —
                      un carnet, lui, n'a pas ce choix : une entrée vaut une place). */}
                  {sportPackages.length > 0 && (() => {
                    const selPkg = paySource ? sportPackages.find((p) => p.id === paySource) ?? null : null;
                    return (
                    <div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {sportPackages.map((p) => {
                          const ok = canCover(p, prepaidEuros);
                          const sel = paySource === p.id;
                          return (
                            <button key={p.id} type="button" disabled={!ok}
                              onClick={() => { setUseSub(false); setPaySource(p.id); setPayMode('club'); setPayWholeMatch(false); }}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: `1.5px solid ${sel ? th.accent : th.lineStrong}`, background: sel ? `${th.accent}14` : th.surface, borderRadius: 12, padding: '9px 12px', cursor: ok ? 'pointer' : 'default', opacity: ok ? 1 : 0.5, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text }}>
                              <Icon name="ticket" size={15} color={sel ? th.accentInk : th.textMute} />
                              {packageLabel(p)}
                              {!ok && <span style={{ color: th.textFaint, fontWeight: 600 }}>· solde insuffisant</span>}
                              {sel && <Icon name="check" size={13} color={th.accentInk} />}
                            </button>
                          );
                        })}
                      </div>
                      {selPkg && (
                        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 8 }}>
                          Après paiement : {remainingAfterLabel(selPkg, prepaidEuros)}
                        </div>
                      )}
                    </div>
                    );
                  })()}
                </div>) }
              </div>

              {/* Choix part / toute la partie — CB en ligne ou porte-monnaie. Un abonnement ne
                  couvre jamais que la part, un carnet vaut une place : ni l'un ni l'autre n'a
                  ce choix (pas de branche pour eux ci-dessous). */}
              {/* Loué en entier : rien à partager, donc aucun choix de montant. */}
              {!soldWhole && !useSub && ((payMode === 'online' && onlineAvailable && !onlineRequiredButUnavailable && !shareTooSmall && !paySource) || selPkgKind === 'WALLET') && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textMute, marginBottom: 8 }}>
                    {selPkgKind === 'WALLET' ? 'Montant à régler' : 'Montant à régler en ligne'}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {([
                      { whole: false, label: 'Ma part', amt: `${perPerson}€`, sub: `${totalPrice}€ ÷ ${capacity} joueurs` },
                      { whole: true,  label: 'Toute la partie', amt: `${totalPrice}€`, sub: `pour ${capacity} joueurs` },
                    ] as const).map((opt) => {
                      const active = payWholeMatch === opt.whole;
                      return (
                        <button key={String(opt.whole)} type="button" aria-pressed={active}
                          onClick={() => setPayWholeMatch(opt.whole)}
                          style={{ flex: 1, textAlign: 'left', cursor: 'pointer', borderRadius: 12, padding: '10px 12px',
                            border: `1.5px solid ${active ? th.accent : th.lineStrong}`, background: active ? `${th.accent}14` : th.surface,
                            transition: 'border-color .15s, background .15s' }}>
                          <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text }}>{opt.label}</span>
                          <span style={{ display: 'block', fontFamily: th.fontDisplay, fontSize: 18, fontWeight: 800, letterSpacing: -0.5, color: active ? th.accentInk : th.text, marginTop: 1 }}>{opt.amt}</span>
                          <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 10.5, color: th.textFaint, marginTop: 1 }}>{opt.sub}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Conditions d'annulation — toujours affiché */}
              <CancellationNotice text={cancellationPolicyLabel(cancellationCutoffHours, refundOnCancelWithinCutoff ?? false)} th={th} />

              {errorMsg && (
                <div style={{ ...dangerBanner(th), marginTop: 14 }}>{errorMsg}</div>
              )}

              {/* Pied d'action : chemin Stripe → CGV puis formulaire Stripe DIRECT (ses propres
                  boutons « Annuler / Payer ») ; sinon rangée « Abandonner / Confirmer ». */}
              {cardPath ? (
                <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
                  {/* CGV — requise avant tout intent CB ; cocher révèle le formulaire Stripe.
                      Déjà accepté (mémoire locale) → simple rappel ; la trace légale par
                      transaction est enregistrée avant le paiement puis envoyée au confirmReservation. */}
                  <CgvConsent
                    accepted={cgvAccepted}
                    alreadyAccepted={cgvPreAccepted}
                    fallbackNote={cgvStatus === 'fallback'}
                    nudge={cgvNudge}
                    onChange={(v) => { setCgvAccepted(v); if (v) rememberCgvAccepted(slug); }}
                  />

                  {cgvAccepted && reservation ? (
                    <div style={{ marginTop: 16 }}>
                      <StripePaymentStep
                        // Remonte (donc recrée l'intent) si le type OU le montant part/total change,
                        // même après affichage du formulaire — l'intent est figé à sa création.
                        key={`${(payMode === 'online' && onlineAvailable) ? (onlineShare ? 'pay-share' : 'pay-full') : 'setup'}-${playFormat ?? ''}`}
                        type={(payMode === 'online' && onlineAvailable) ? 'payment' : 'setup'}
                        amountLabel={(payMode === 'online' && onlineAvailable) ? onlineAmountLabel : `${totalPrice}€`}
                        cgvAccepted={cgvAccepted}
                        createIntent={async () => {
                          await formatSync.current;
                          const intentType = (payMode === 'online' && onlineAvailable) ? 'payment' : 'setup';
                          const r = await api.createStripeIntent(
                            slug ?? '',
                            { reservationId: reservation.id, type: intentType, payShare: intentType === 'payment' ? onlineShare : undefined, cgvAccepted },
                            token,
                          );
                          return { clientSecret: r.clientSecret, stripeAccountId: r.stripeAccountId ?? null, customerSessionClientSecret: r.customerSessionClientSecret ?? null, platformFeeCents: r.platformFeeCents, totalCents: r.totalCents };
                        }}
                        confirm={async (ids) => { await api.confirmReservation(reservation.id, token, { ...ids, cgvAccepted }); }}
                        onSuccess={() => {
                          settled.current = true;
                          // ⚠️ Même règle que handleConfirm : un SetupIntent (empreinte seule,
                          // 'setup') ne règle RIEN — le total reste dû. Un PaymentIntent règle
                          // la part (défaut) ou le total (payWholeMatch) selon `onlineShare`.
                          const stripeType = (payMode === 'online' && onlineAvailable) ? 'payment' : 'setup';
                          const regleEuros = stripeType === 'payment' ? (onlineShare ? perPersonEuros : totalEuros) : 0;
                          const restantEuros = Math.max(0, totalEuros - regleEuros);
                          setConfirmedInfo({
                            reservation,
                            summary: (payMode === 'online' && onlineAvailable) ? `Payée en ligne · ${onlineAmountLabel}` : 'À régler au club',
                            restantEuros,
                          });
                          setPhase('confirmed');
                        }}
                        onCancel={handleClose} />
                    </div>
                  ) : (
                    <div style={{ marginTop: 14 }}>
                      {/* CTA toujours visible : dimmé tant que la case n'est pas cochée — le
                          taper fait pulser la carte CGV (au lieu d'un pied sans action). */}
                      <div style={{ display: 'flex', flexDirection: isDesktop ? 'row' : 'column', gap: 11 }}>
                        <Btn variant="surface" onClick={handleClose} disabled={busy} style={isDesktop ? { flex: '0 0 38%' } : { width: '100%' }}>Abandonner</Btn>
                        <Btn icon="arrowR"
                          onClick={() => { if (!cgvAccepted) setCgvNudge((n) => n + 1); }}
                          style={{ ...(isDesktop ? { flex: 1 } : { width: '100%' }), ...(cgvAccepted ? {} : { opacity: 0.45 }) }}>
                          {(payMode === 'online' && onlineAvailable) ? `Valider le paiement · ${onlineAmountLabel}` : 'Enregistrer ma carte'}
                        </Btn>
                      </div>
                      {!cgvAccepted && (
                        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginTop: 8, textAlign: isDesktop ? 'right' : 'center' }}>
                          Acceptez les conditions pour continuer.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: isDesktop ? 'row' : 'column', gap: 11, marginTop: 20, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
                  {/* Mobile : boutons empilés pleine largeur (le libellé du bouton principal
                      tient sur une ligne) ; desktop : rangée Abandonner / Confirmer. */}
                  <Btn variant="surface" onClick={handleClose} disabled={busy} style={isDesktop ? { flex: '0 0 38%' } : { width: '100%' }}>Abandonner</Btn>
                  <Btn icon="arrowR" onClick={handleConfirm}
                    disabled={phase !== 'held' || busy || (payMode === 'online' && onlineRequiredButUnavailable && !paySource)}
                    style={isDesktop ? { flex: 1 } : { width: '100%' }}>
                    {useSub ? 'Confirmer avec mon abonnement'
                      : paySource ? 'Confirmer avec mon solde'
                      : (payMode === 'online' && onlineAvailable) ? `Valider le paiement · ${onlineAmountLabel}`
                      : 'Confirmer la réservation'}
                  </Btn>
                </div>
              )}
              </>
              )}
            </>
          )}

          <div style={{ width: 38, height: 5, borderRadius: 3, background: th.lineStrong, margin: '18px auto 0' }} />
        </div>
    </SheetShell>
  );
}
