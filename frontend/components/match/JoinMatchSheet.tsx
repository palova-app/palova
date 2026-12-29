'use client';
import { ReactNode, useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Z, dangerBanner } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import { Icon, IconName } from '@/components/ui/Icon';
import { SlotHeaderCard } from '@/components/booking/SlotHeaderCard';
import { durationLabel } from '@/lib/booking/duration';
import { eurosTrim } from '@/lib/caisse/payments';
import { newClubNotice } from '@/lib/admin/membershipNotice';
import StripePaymentStep from '@/components/booking/StripePaymentStep';
import { MemberPackage, PlayingSide } from '@/lib/api';
import { packageLabel, canCover } from '@/lib/caisse/packages';
import { PlayingSidePicker } from '@/components/ui/PlayingSidePicker';

/** Ce que la feuille a besoin de savoir d'une partie — commun à `OpenMatch` (page club) et
 *  `RailMatch` (rails), qui portent tous deux ces champs. */
export interface JoinMatchSheetMatch {
  resourceName: string;
  startTime: string;
  endTime: string;
  maxPlayers: number;
  spotsLeft: number;
  /** Part d'un joueur, en euros — calculée par le serveur (`matchShares`), jamais ici. */
  pricePerPlayer?: string;
  /** Ce que le viewer devrait RÉELLEMENT régler, en centimes — plafonné au reste dû du
   *  terrain (0 si l'organisateur a déjà tout réglé) et diminué de ce que couvre son
   *  abonnement. Absent (payload antérieur) → repli sur `pricePerPlayer`, comportement
   *  d'avant. Jamais recalculé côté client. */
  amountDueCents?: number;
  /** Ce que l'abonnement du viewer absorbe sur cette place, en centimes (0 = aucun). Sert à
   *  DIRE pourquoi il n'y a rien à régler — « votre abonnement » et « l'organisateur a déjà
   *  payé » ne sont pas la même nouvelle pour le joueur. */
  subscriptionCoversCents?: number;
}

/** Étape de règlement par carte : le join est DÉJÀ acquis quand elle est fournie. */
export interface JoinMatchSheetStripe {
  amountLabel: string;
  createIntent: () => Promise<{ clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret?: string | null; platformFeeCents?: number; totalCents?: number }>;
  confirm: (ids: { stripePaymentIntentId?: string; stripeSetupIntentId?: string }) => Promise<void>;
  onSuccess: () => void;
  onCancel: () => void;
}

/**
 * LA feuille de « rejoindre une partie » — une seule page, du choix du mode de paiement
 * jusqu'au formulaire de carte, dans le langage graphique de la réservation (`BookingModal`) :
 * même chrome descendant du haut, même carte hero (`SlotHeaderCard`, partagée), mêmes cartes
 * d'avenue de paiement, même pied d'action.
 *
 * ⚠️ Elle remplace le doublet « ConfirmDialog puis feuille Stripe » : le paiement ne rouvre plus
 * un second dialogue. C'est l'appelant qui garde la feuille montée d'un état à l'autre (rendre
 * tant que `pending || paying`) — la démonter entre les deux ramènerait les deux pages.
 *
 * ⚠️ Le montant vient du serveur (`pricePerPlayer`) : on ne divise jamais ici. Sans lui (payload
 * antérieur au lot « part gelée »), la feuille reste utilisable, simplement muette sur le prix.
 */
export function JoinMatchSheet({
  match, clubName, timezone, payable, clubOffered, levelWarning = false, newClub = false,
  busy = false, error, stripe, packages, onCancel, onJoinAtClub, onPayOnline, onPayWithPackage,
  viewerPlayingSide, onSaveSide,
}: {
  match: JoinMatchSheetMatch;
  /** Nom du club — affiché en pastille (rails multi-clubs) et dans la mention d'adhésion. */
  clubName: string;
  /** Fuseau du club : la date et l'horaire sont TOUJOURS ceux du club, jamais du navigateur. */
  timezone?: string;
  /** Le paiement en ligne est proposable (club Stripe actif + part au-dessus du plancher). */
  payable: boolean;
  /** Le règlement au club reste offert à côté du paiement en ligne. */
  clubOffered: boolean;
  levelWarning?: boolean;
  newClub?: boolean;
  /** Appel réseau en vol (join) — verrouille la feuille, y compris sa fermeture. */
  busy?: boolean;
  error?: ReactNode;
  /** Fournie une fois la place acquise → le formulaire de carte prend la place du pied. */
  stripe?: JoinMatchSheetStripe | null;
  /** Soldes prépayés utilisables du joueur sur CE club — 3ᵉ avenue de règlement. */
  packages?: MemberPackage[];
  onCancel: () => void;
  onJoinAtClub: () => void;
  onPayOnline: () => void;
  /** Appelé avec l'identifiant du solde choisi. */
  onPayWithPackage?: (packageId: string) => void;
  /** Côté de jeu DÉJÀ déclaré par le viewer. `null` + `onSaveSide` fourni ⇒ on le lui demande
   *  avant de rejoindre — le champ est obligatoire à l'inscription depuis le 2026-08-15, mais
   *  aucun compte antérieur (ni aucune fiche créée par le club) ne le porte. */
  viewerPlayingSide?: PlayingSide | null;
  /** Enregistre le côté choisi. Absent ⇒ AUCUN rattrapage : c'est ainsi que l'appelant dit
   *  « hors padel » ou « je ne sais pas encore ce que le viewer a déclaré ». */
  onSaveSide?: (side: PlayingSide) => Promise<void> | void;
}) {
  const { th } = useTheme();
  // Avenue choisie. Le paiement en ligne prend la main dès qu'il est proposable — c'était déjà
  // l'action principale de l'ancienne confirmation (« Payer maintenant » en bouton d'accent).
  // ⚠️ Pas de défaut intelligent sur un solde prépayé (contrairement à BookingModal) : cette
  // 3ᵉ avenue est nouvelle ici, le joueur la choisit explicitement.
  const [online, setOnline] = useState(payable);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  // Rattrapage du côté de jeu — demandé ICI, dans la feuille, jamais dans une feuille par-dessus.
  const [side, setSide] = useState<PlayingSide | null>(null);
  const [sideError, setSideError] = useState('');
  const needsSide = !!onSaveSide && !viewerPlayingSide;
  // ⚠️ Enregistrer AVANT de rejoindre : c'est ce qui permet au serveur de placer le joueur du
  // bon côté dès CE join. Un échec ne doit jamais coûter la place — on poursuit, et le placement
  // retombe simplement sur le remplissage par ordre d'arrivée.
  const guarded = (act: () => void) => async () => {
    if (needsSide && !side) { setSideError('Indiquez de quel côté vous jouez.'); return; }
    if (needsSide && side) { try { await onSaveSide!(side); } catch { /* best-effort */ } }
    act();
  };

  // Échap ferme, comme le clic sur le voile. Pendant l'étape de carte, c'est elle qu'on ferme
  // (la place, elle, reste tenue 15 min — cf. `onCancel` de l'appelant).
  const close = stripe ? stripe.onCancel : onCancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, busy]);

  const minutes = Math.max(0, Math.round((new Date(match.endTime).getTime() - new Date(match.startTime).getTime()) / 60000));
  const share = match.pricePerPlayer;
  // ⚠️ Le hero garde le prix AFFICHÉ de la place (`share`) — la part gelée promet que le prix
  // ne MONTE pas derrière le joueur, pas qu'il paiera forcément ce montant. Ce que le viewer
  // règle RÉELLEMENT vient de `amountDueCents` (plafonné par le serveur au reste dû du
  // terrain) : 0 si l'organisateur a déjà tout réglé. Sans ce champ (payload antérieur), on
  // retombe sur la part — comportement d'avant, rien ne casse.
  const heroAmountLabel = share ? `${eurosTrim(share)}€` : '';
  const dueCents = match.amountDueCents ?? Math.round(Number(share ?? 0) * 100);
  const rienADevoir = dueCents === 0;
  // Ce que l'abonnement absorbe. Deux raisons possibles de ne rien devoir, et elles ne se
  // disent pas pareil : « l'organisateur a déjà réglé le terrain » et « votre abonnement couvre
  // votre place ». Annoncer la première à un abonné serait faux.
  const aboCents = match.subscriptionCoversCents ?? 0;
  const aboLabel = `${eurosTrim((aboCents / 100).toFixed(2))}€`;
  const amountLabel = dueCents > 0 ? `${eurosTrim((dueCents / 100).toFixed(2))}€` : '';
  // ⚠️ Libellé COURT : la rangée d'en-tête porte déjà un titre de 22 caractères, et « 3 places
  // libres » suffisait à le faire passer sur deux lignes en 390 px. « 3 places » est de toute
  // façon le mot des cartes de partie.
  const spotsLabel = match.spotsLeft <= 1 ? 'Dernière place' : `${match.spotsLeft} places`;

  // ── Briques de présentation, reprises telles quelles de BookingModal ────────
  const sectionLabel = (icon: IconName, label: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
      <Icon name={icon} size={13} color={th.textMute} />
      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute }}>{label}</span>
    </div>
  );
  const payCard = (selected: boolean): React.CSSProperties => ({
    border: `1.5px solid ${selected ? th.accent : th.lineStrong}`,
    background: selected ? `${th.accent}14` : th.surface,
    borderRadius: 14,
    transition: 'border-color .15s, background .15s',
  });
  const payTile = (selected: boolean): React.CSSProperties => ({
    width: 36, height: 36, flex: '0 0 auto', borderRadius: 10,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: selected ? th.accent : `${th.accent}14`,
  });
  const payTitle: React.CSSProperties = { flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text };
  const payDesc: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, lineHeight: 1.4, marginTop: 8, paddingLeft: 48 };
  const checkBadge = (
    <span style={{ width: 22, height: 22, flex: '0 0 auto', borderRadius: '50%', background: th.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="check" size={13} color={th.onAccent} />
    </span>
  );
  // Note d'information (lecture seule) — même traitement que « Conditions d'annulation » côté
  // réservation : fond plat, pas de bordure, ne se lit jamais comme une option à choisir.
  const note = (icon: IconName, color: string, text: ReactNode) => (
    <div style={{ marginTop: 12, background: th.surface2, borderRadius: 12, padding: '11px 13px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span style={{ width: 26, height: 26, flex: '0 0 auto', borderRadius: 8, background: `${color}22`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={14} color={color === th.accent ? th.accentInk : color} />
      </span>
      <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.45, paddingTop: 3 }}>{text}</div>
    </div>
  );

  // Ligne d'avenue non choisissable (une seule voie possible) — pendant de la ligne repliée
  // de BookingModal, sans le bouton « changer » puisqu'il n'y a rien à changer.
  const singleAvenue = (icon: IconName, title: string, desc: string) => (
    <div style={{ ...payCard(true), display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px' }}>
      <span style={payTile(true)}><Icon name={icon} size={18} color={th.onAccent} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text }}>{title}</span>
        <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 2 }}>{desc}</span>
      </span>
    </div>
  );

  return (
    <div onClick={(e) => e.stopPropagation()}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, zIndex: Z.confirm, display: 'flex', flexDirection: 'column', justifyContent: 'center', pointerEvents: 'auto' }}>
      <div onClick={busy ? undefined : close}
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)', animation: 'sp-fade .25s ease' }} />
      <div role="dialog" aria-modal="true" aria-label="Rejoindre cette partie"
        style={{ position: 'relative', width: '100%', boxSizing: 'border-box', maxWidth: 480, margin: '0 auto', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', background: th.bgElev, borderRadius: 28, boxShadow: '0 14px 50px rgba(0,0,0,0.34)', animation: 'sp-fade .2s ease' }}>
        <div style={{ padding: '16px 20px 30px' }}>

          {/* En-tête : ce qu'on est en train de faire, et où en est la place. */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 700, letterSpacing: -0.3, color: th.text, minWidth: 0 }}>
              {stripe ? 'Votre place est tenue' : 'Rejoindre cette partie'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flex: '0 0 auto', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
              color: stripe ? th.successInk : th.textMute, background: stripe ? `${th.success}22` : th.surface2, borderRadius: 999, padding: '5px 12px 5px 10px' }}>
              {stripe
                ? <><span style={{ width: 7, height: 7, borderRadius: '50%', background: th.success, boxShadow: `0 0 0 4px ${th.success}2e` }} />15 min</>
                : <><Icon name="users" size={12} color={th.textMute} />{spotsLabel}</>}
            </span>
          </div>

          <SlotHeaderCard
            title={match.resourceName} chip={clubName}
            amount={heroAmountLabel}
            amountNote={share ? <>votre part · {match.maxPlayers} joueurs</> : undefined}
            startTime={match.startTime} endTime={match.endTime} timezone={timezone}
            durationLabel={minutes > 0 ? durationLabel(minutes) : undefined} />

          {stripe ? (
            <>
              {note('clock', th.accent, <>Votre place est réservée <b style={{ color: th.text }}>15 minutes</b>, le temps de régler votre part. Passé ce délai, elle repart aux autres joueurs.</>)}
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
                {sectionLabel('card', 'Paiement par carte')}
                <StripePaymentStep
                  type="payment"
                  amountLabel={stripe.amountLabel}
                  createIntent={stripe.createIntent}
                  confirm={stripe.confirm}
                  onSuccess={stripe.onSuccess}
                  onCancel={stripe.onCancel}
                  feeNote="Les frais de réservation en ligne vous sont rendus si vous quittez la partie."
                />
              </div>
            </>
          ) : (
            <>
              {/* Mode de paiement — mêmes cartes d'avenue que la réservation. */}
              <div style={{ marginTop: 20 }}>
                {sectionLabel('card', 'Mode de paiement')}
                {rienADevoir ? (
                  <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                    {aboCents > 0
                      ? <>Rien à régler — <b style={{ color: th.text }}>votre abonnement</b> couvre cette place.</>
                      : <>Rien à régler — le terrain est déjà réglé par l’organisateur.</>}
                  </div>
                ) : payable && clubOffered ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button type="button" onClick={() => { setOnline(true); setSelectedPackageId(null); }}
                      style={{ ...payCard(online && !selectedPackageId), display: 'flex', flexDirection: 'column', width: '100%', textAlign: 'left', cursor: 'pointer', padding: '11px 13px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                        <span style={payTile(online && !selectedPackageId)}><Icon name="card" size={18} color={online && !selectedPackageId ? th.onAccent : th.accentInk} /></span>
                        <span style={payTitle}>Payer en ligne</span>
                        {online && !selectedPackageId && checkBadge}
                      </span>
                      {online && !selectedPackageId && (
                        <span style={{ ...payDesc, display: 'block' }}>
                          Vous réglez votre part <b style={{ color: th.textMute }}>maintenant, par carte</b> — la place vous est tenue le temps du paiement.
                        </span>
                      )}
                    </button>
                    <button type="button" onClick={() => { setOnline(false); setSelectedPackageId(null); }}
                      style={{ ...payCard(!online && !selectedPackageId), display: 'flex', flexDirection: 'column', width: '100%', textAlign: 'left', cursor: 'pointer', padding: '11px 13px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                        <span style={payTile(!online && !selectedPackageId)}><Icon name="home" size={18} color={!online && !selectedPackageId ? th.onAccent : th.accentInk} /></span>
                        <span style={payTitle}>Régler au club</span>
                        {!online && !selectedPackageId && checkBadge}
                      </span>
                      {!online && !selectedPackageId && (
                        <span style={{ ...payDesc, display: 'block' }}>
                          Vous réglez votre part <b style={{ color: th.textMute }}>directement au club</b> — aucune carte enregistrée.
                        </span>
                      )}
                    </button>
                    {/* 3ᵉ avenue — soldes prépayés du joueur sur ce club (carnet/porte-monnaie).
                        Un solde insuffisant est GRISÉ, jamais masqué : le joueur doit voir qu'il
                        a un avoir, et pourquoi il ne peut pas s'en servir ici. */}
                    {!!packages?.length && (
                      <div style={{ ...payCard(!!selectedPackageId), padding: '11px 13px' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {packages.map((p) => {
                            const ok = canCover(p, dueCents / 100);
                            const sel = selectedPackageId === p.id;
                            return (
                              <button key={p.id} type="button" disabled={!ok}
                                onClick={() => { setSelectedPackageId(p.id); setOnline(false); }}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: `1.5px solid ${sel ? th.accent : th.lineStrong}`, background: sel ? `${th.accent}14` : th.surface, borderRadius: 12, padding: '9px 12px', cursor: ok ? 'pointer' : 'default', opacity: ok ? 1 : 0.5, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text }}>
                                <Icon name="ticket" size={15} color={sel ? th.accentInk : th.textMute} />
                                {packageLabel(p)}
                                {!ok && <span style={{ color: th.textFaint, fontWeight: 600 }}>· solde insuffisant</span>}
                                {sel && <Icon name="check" size={13} color={th.accentInk} />}
                              </button>
                            );
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                ) : payable ? (
                  // ⚠️ Le montant n'est répété NULLE PART ailleurs que le hero et le bouton
                  // d'action : trois fois le même prix dans 480 px de large, c'est trois fois
                  // rien à lire (et deux nœuds de plus à départager pour les tests).
                  singleAvenue('card', 'Payer en ligne', 'Ce club règle les parties par carte, en ligne.')
                ) : (
                  singleAvenue('home', 'Régler au club', 'Vous réglez votre part directement au club.')
                )}
                {/* Abonnement à REMISE : il reste quelque chose à payer, mais moins — et sans
                    cette ligne le joueur voit un montant plus bas que la part affichée au hero
                    sans savoir pourquoi. Le cas « couvert entièrement » est dit plus haut. */}
                {!rienADevoir && aboCents > 0 && note('ticket', th.accent,
                  <>Votre abonnement couvre <b style={{ color: th.text }}>{aboLabel}</b> de cette place — il ne reste que la différence.</>)}
              </div>

              {needsSide && (
                <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
                  <PlayingSidePicker value={side} onChange={(v) => { setSide(v); setSideError(''); }}
                    hint="Sert à vous placer automatiquement sur le terrain. Vous pourrez changer de côté à tout moment." />
                  {sideError && <div style={{ ...dangerBanner(th), marginTop: 10 }}>{sideError}</div>}
                </div>
              )}

              {levelWarning && note('info', th.warning, 'Cette partie est hors de votre fourchette de niveau.')}
              {newClub && note('users', th.accent, newClubNotice(clubName))}

              {/* ⚠️ Pas d'invitation aux notifications ICI (retirée le 2026-09-30) : elle
                  détournait le joueur juste avant de payer. Elle vit sur la page de la partie,
                  une fois la place prise (`JoinSuccessSheet`). */}

              {error && <div style={{ ...dangerBanner(th), marginTop: 14 }}>{error}</div>}

              {/* ⚠️ « Annuler » est un LIEN discret SOUS l'action, jamais un 2ᵉ bouton de même
                  poids à côté d'elle : il détournait le regard du paiement (2026-09-30).
                  Le ✕ et le voile ferment aussi. */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, marginTop: 20, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
                <Btn icon="arrowR" disabled={busy} style={{ width: '100%' }}
                  // ⚠️ Rien à devoir → toujours `onJoinAtClub`, jamais `onPayOnline` ni
                  // `onPayWithPackage` : le clic doit suivre le libellé. Sans ce garde, `online`
                  // (par défaut à `payable`, souvent vrai) déclenchait quand même l'étape Stripe
                  // pour la part nominale — un formulaire de carte pour un montant que le
                  // serveur, lui, sait déjà nul.
                  onClick={guarded(rienADevoir ? onJoinAtClub : selectedPackageId ? () => onPayWithPackage?.(selectedPackageId) : online ? onPayOnline : onJoinAtClub)}>
                  {/* ⚠️ Rien à devoir → « Rejoindre la partie », jamais « Payer ma part · 0€ » :
                      ce court-circuit vaut aussi bien pour la CB que pour un solde. */}
                  {busy ? '…' : rienADevoir ? 'Rejoindre la partie' : (online || selectedPackageId) ? `Payer ma part · ${amountLabel}` : 'Rejoindre la partie'}
                </Btn>
                <button type="button" onClick={onCancel} disabled={busy}
                  style={{ background: 'none', border: 'none', padding: '8px 12px', fontSize: 13.5, fontWeight: 500, color: th.textMute, cursor: busy ? 'default' : 'pointer' }}>
                  Annuler
                </button>
              </div>
            </>
          )}

          <div style={{ width: 38, height: 5, borderRadius: 3, background: th.lineStrong, margin: '18px auto 0' }} />
        </div>
      </div>
    </div>
  );
}
