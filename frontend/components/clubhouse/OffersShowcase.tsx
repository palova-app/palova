'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { api, assetUrl, ClubDetail, PreRegistration, PublicOffers, PublicPlan, PublicPackageTemplate } from '@/lib/api';
import { openRequestFor, preRegistrationErrorLabel, preRegistrationStatusLabel } from '@/lib/caisse/preRegistration';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { railCardShadow, tintInk } from '@/lib/theme/theme';
import { useClub } from '@/lib/club/ClubProvider';
import { sportTag, clubIsMultiSport } from '@/lib/booking/sportBadge';
import { offerTint, sportOfferTint, sportKeyColor, sportGroupLabel, groupOffersBySport } from '@/lib/admin/adminOffers';
import { Btn } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { lockScroll, unlockScroll } from '@/lib/scrollLock';
import { SectionHeader, cardStyle } from '@/components/clubhouse/SectionHeader';
import { CgvGate } from '@/components/legal/CgvGate';
import { useScrollRail } from '@/lib/hooks/useScrollRail';
import { RailArrows } from '@/components/ui/RailArrows';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { newClubNotice } from '@/lib/admin/membershipNotice';
import { planPriceSuffix } from '@/lib/admin/offerPeriod';

const StripePaymentStep = dynamic(() => import('@/components/booking/StripePaymentStep'), { ssr: false });

const euros = (v: string) => `${Number(v).toFixed(2).replace('.', ',')} €`;

type Target = { kind: 'plan'; plan: PublicPlan } | { kind: 'package'; tpl: PublicPackageTemplate };
type Stage = 'details' | 'payment' | 'done';

const planBenefits = (p: PublicPlan, club: ClubDetail | null): string[] => {
  const tag = sportTag(club, p.sportKeys);
  return [
    ...(tag ? [tag] : []),
    p.offPeakOnly ? 'Heures creuses' : 'Toutes heures',
    p.benefit === 'INCLUDED' ? 'Réservations incluses' : `−${p.discountPercent ?? 0} % sur les réservations`,
    ...(p.dailyCap ? [`${p.dailyCap} résa/jour max`] : []),
    ...(p.weeklyCap ? [`${p.weeklyCap} résa/sem. max`] : []),
    // Une saison à dates fixes se décrit par ses dates, pas par une durée en mois.
    ...(p.fixedStartAt && p.fixedEndAt ? [`Saison ${seasonLabel(p.fixedStartAt, p.fixedEndAt)}`] : []),
    ...(p.billingMode === 'RECURRING' ? ['Reconduit automatiquement'] : []),
    // L'engagement n'existe qu'en reconduction : en paiement unique la période est réglée
    // d'avance, il n'y a rien à s'engager à ne pas résilier.
    ...(p.commitmentMonths > 0 ? [`Engagement ${p.commitmentMonths} mois`] : []),
  ];
};

/** Suffixe de prix : le prix est celui d'une PÉRIODE, pas forcément d'un mois. */
export { planPriceSuffix } from '@/lib/admin/offerPeriod';

/** « sept. 2026 → juil. 2027 » — les deux bornes d'une saison, en clair. */
const seasonLabel = (startIso: string, endIso: string) => {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
  return `${fmt(startIso)} → ${fmt(endIso)}`;
};

const packageBenefits = (t: PublicPackageTemplate, club: ClubDetail | null): string[] => {
  const tag = sportTag(club, t.sportKeys);
  return [
    ...(tag ? [tag] : []),
    t.kind === 'ENTRIES' ? `${t.entriesCount} entrées` : `${euros(t.walletAmount ?? '0')} crédités`,
    t.validityDays ? `Valable ${t.validityDays} jours` : 'Sans expiration',
  ];
};

type CardEntry = {
  id: string;
  name: string;
  price: string;
  suffix: string | null;
  lines: string[];
  kindLabel: string;
  typeTint: string;
  sportKeys: string[];
  /** Libellé du bouton : « Souscrire », ou pour une offre sur pré-inscription « Sur demande » /
   *  l'état de la demande du joueur. */
  cta: string;
  onOpen: () => void;
};

// Chrome de la feuille de détail d'une offre : descend du haut (même geste que le kiosque du
// club-house), corps défilant et pied d'action HORS du défilement — le bouton « Souscrire » ne
// doit jamais partir sous le pli d'une offre bavarde.
// ⚠️ Le voile est le FRÈRE du panneau, jamais son parent : l'ancêtre commun n'a aucun
// gestionnaire, donc un glissé de sélection qui relâche hors du panneau ne ferme rien
// (cf. `useOverlayClose`, le montage voile-parent est le piège qu'on évite ici par construction).
// ⚠️ `closable` est FAUX pendant le paiement : un clic à côté ou un Échap ne doit pas jeter
// une saisie de carte en cours — la feuille Stripe porte son propre « Annuler ».
function OfferSheet({ label, closable, onClose, children }: {
  label: string;
  closable: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { th } = useTheme();

  useEffect(() => { lockScroll(); return () => unlockScroll(); }, []);

  useEffect(() => {
    if (!closable) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closable, onClose]);

  return (
    <div style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, zIndex: 120, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
      <div onClick={closable ? onClose : undefined}
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)', animation: 'sp-fade .25s ease' }} />
      <div role="dialog" aria-modal="true" aria-label={label} style={{
        position: 'relative', width: '100%', maxWidth: 520, boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', maxHeight: '88vh', overflow: 'hidden',
        background: th.bgElev, borderRadius: 28,
        boxShadow: '0 14px 46px rgba(0,0,0,0.34)',
        animation: 'sp-fade .2s ease',
      }}>
        {children}
      </div>
    </div>
  );
}


/**
 * Pied de la feuille d'une offre sur PRÉ-INSCRIPTION : un mot pour le club, puis une demande
 * sans paiement. Si le joueur a déjà une demande ouverte, on lui dit où elle en est à la place.
 */
function PreRegistrationFooter({ sent, openStatus, comment, onComment, busy, error, onSend, onClose }: {
  sent: boolean; openStatus: PreRegistration['status'] | null;
  comment: string; onComment: (v: string) => void;
  busy: boolean; error: string | null; onSend: () => void; onClose: () => void;
}) {
  const { th } = useTheme();
  const note = (text: string) => (
    <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 12, padding: '10px 12px', marginBottom: 12 }}>
      <Icon name="info" size={16} color={th.textMute} style={{ marginTop: 1 }} />
      <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text, lineHeight: 1.45 }}>{text}</span>
    </div>
  );
  if (sent || openStatus) {
    return (
      <>
        {sent && !openStatus && (
          <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text, marginBottom: 6 }}>Demande envoyée</div>
        )}
        {openStatus && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, color: th.text, background: th.surface2, borderRadius: 999, padding: '6px 12px', marginBottom: 10 }}>
            <Icon name="clock" size={14} color={th.textMute} />{preRegistrationStatusLabel(openStatus)}
          </div>
        )}
        {note(openStatus === 'ACCEPTED'
          ? 'Le club a accepté votre demande : réglez à l’accueil du club pour activer votre offre.'
          : 'Le club étudie votre demande. Vous serez prévenu dès qu’il l’aura acceptée.')}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Btn variant="ghost" onClick={onClose} style={{ flex: '0 0 auto' }}>Fermer</Btn>
        </div>
      </>
    );
  }
  return (
    <>
      <label htmlFor="prereg-comment" style={{ display: 'block', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, marginBottom: 6 }}>
        Un mot pour le club (facultatif)
      </label>
      <textarea id="prereg-comment" value={comment} maxLength={500} rows={2} onChange={(e) => onComment(e.target.value)}
        placeholder="Ex. prénoms des membres de la famille"
        style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', borderRadius: 12, border: `1px solid ${th.line}`, background: th.bg, color: th.text, padding: '10px 12px', fontFamily: th.fontUI, fontSize: 14, lineHeight: 1.45, marginBottom: 10 }} />
      {note('Aucun paiement maintenant. Le club étudie votre demande ; une fois acceptée, vous réglerez à l’accueil du club.')}
      {error && (
        <div role="alert" style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.danger, marginBottom: 10 }}>{error}</div>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        <Btn variant="ghost" onClick={onClose} style={{ flex: '0 0 auto' }}>Fermer</Btn>
        <Btn onClick={onSend} disabled={busy} style={{ flex: 1 }}>{busy ? 'Envoi…' : 'Envoyer ma demande'}</Btn>
      </div>
    </>
  );
}

// Vitrine des formules : cartes abonnements + carnets, groupées par sport sur un club multi-sport
// (sections avec kicker coloré, ordre des sports du club). Le bouton « Souscrire » ouvre une
// modale de détail (description complète + caractéristiques) ; le paiement en ligne n'y est
// proposé que si le club l'a activé, sinon la modale invite à régler à l'accueil.
export function OffersShowcase({ offers, token, isMember, onAuthPrompt, onPurchased, layout = 'rail', title = 'Abonnements & offres' }: {
  offers: PublicOffers;
  token: string | null;
  /** Le viewer est-il déjà membre ACTIF de CE club ? (le club-house est public : un connecté
   *  peut le parcourir sans en être membre — cf. OpenMatchesShowcase, même contrat.) */
  isMember: boolean;
  onAuthPrompt: () => void;
  onPurchased: () => void;
  /** `rail` (Club-house) : un défileur horizontal, une section parmi d'autres. `grid` (page
   *  « Nos offres ») : tout est à l'écran, les cartes passent à la ligne — cette page-là n'a
   *  qu'un sujet, rien ne doit y rester caché derrière un chevron. */
  layout?: 'rail' | 'grid';
  title?: string;
}) {
  const { th } = useTheme();
  const { slug, club } = useClub();
  const [target, setTarget] = useState<Target | null>(null);
  const [stage, setStage] = useState<Stage>('details');
  const [confirmingClub, setConfirmingClub] = useState(false);

  const { railRef, edges, scrollByPage } = useScrollRail([offers.plans.length, offers.packages.length]);

  // Pré-inscription : les demandes du joueur, lues À PART de `getPublicOffers` (lecture publique,
  // sans session). Échec ⇒ liste vide, en silence : la vitrine ne doit pas tomber pour ça.
  const [myRequests, setMyRequests] = useState<PreRegistration[]>([]);
  const [reqComment, setReqComment] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSent, setReqSent] = useState(false);
  const hasPreReg = offers.plans.some((p) => p.preRegistration) || offers.packages.some((t) => t.preRegistration);
  const loadRequests = useCallback(() => {
    if (!token || !slug || !hasPreReg) { setMyRequests([]); return; }
    Promise.resolve().then(() => api.getMyPreRegistrations(slug, token))
      .then((rows) => setMyRequests(Array.isArray(rows) ? rows : []))
      .catch(() => setMyRequests([]));
  }, [token, slug, hasPreReg]);
  useEffect(() => { loadRequests(); }, [loadRequests]);

  // Les abonnements sont TOUJOURS affichés, même si le joueur est déjà abonné (choix produit :
  // sur un club multi-sport, un abonné padel doit pouvoir voir/souscrire l'abonnement squash).
  const plans = offers.plans;
  if (plans.length === 0 && offers.packages.length === 0) return null;

  const openDetails = (t: Target) => { setStage('details'); setTarget(t); setReqComment(''); setReqError(null); setReqSent(false); };
  const close = () => { setTarget(null); setConfirmingClub(false); };
  // Libellé du bouton d'une carte : l'état de la demande du joueur l'emporte (il sait où il en
  // est sans ouvrir la feuille), puis « Sur demande » pour une offre sur pré-inscription.
  const ctaFor = (kind: 'plan' | 'package', id: string, preReg: boolean | undefined) => {
    if (!preReg) return 'Souscrire';
    const open = openRequestFor(myRequests, kind, id);
    return open ? preRegistrationStatusLabel(open.status) : 'Sur demande';
  };

  const multiSport = clubIsMultiSport(club);

  const cardEntries: CardEntry[] = [
    ...plans.map((p): CardEntry => ({
      id: `plan-${p.id}`, name: p.name, price: euros(p.periodPrice), suffix: planPriceSuffix(p),
      lines: planBenefits(p, club), kindLabel: 'Abonnement', typeTint: offerTint('SUBSCRIPTION'),
      sportKeys: p.sportKeys, cta: ctaFor('plan', p.id, p.preRegistration), onOpen: () => openDetails({ kind: 'plan', plan: p }),
    })),
    ...offers.packages.map((t): CardEntry => ({
      id: `tpl-${t.id}`, name: t.name, price: euros(t.price), suffix: null,
      lines: packageBenefits(t, club), kindLabel: t.kind === 'ENTRIES' ? 'Carnet' : 'Porte-monnaie',
      typeTint: offerTint(t.kind), sportKeys: t.sportKeys, cta: ctaFor('package', t.id, t.preRegistration), onOpen: () => openDetails({ kind: 'package', tpl: t }),
    })),
  ];

  const groups = multiSport
    ? groupOffersBySport(cardEntries, club?.clubSports ?? [])
    : [{ key: null as string | null, items: cardEntries }];

  const count = `${cardEntries.length} offre${cardEntries.length > 1 ? 's' : ''}`;

  // Carte compacte du rail : prix en chiffre vedette, bénéfices en 2 lignes, CTA fin.
  // sportTint colore le bandeau du haut (couleur de sport ; couleur de type si le club n'a qu'un
  // sport) ; typeTint colore le badge et le bouton (abonnement/carnet/porte-monnaie), inchangé.
  const OfferCard = ({ name, price, suffix, lines, kindLabel, sportTint, typeTint, cta, onOpen }: {
    name: string; price: string; suffix: string | null; lines: string[]; kindLabel: string;
    sportTint: string; typeTint: string; cta: string; onOpen: () => void;
  }) => (
    // En grille la carte remplit sa colonne (largeur fixée par la grille, identique d'un sport
    // à l'autre) ; dans le rail elle garde sa largeur fixe.
    <div className="of-card" style={{ ...cardStyle(th), ...(layout === 'grid' ? null : { flex: '0 0 236px' }), padding: '16px 16px 14px', display: 'flex', flexDirection: 'column', gap: 4, position: 'relative', overflow: 'hidden', background: th.mode === 'floodlit' ? th.surface : sportTint + '0b' }}>
      <span aria-hidden="true" data-testid="offer-stripe" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: sportTint }} />
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', borderRadius: 999, padding: '3px 8px', background: th.mode === 'floodlit' ? `${typeTint}26` : `${typeTint}40`, color: th.mode === 'floodlit' ? typeTint : th.ink }}>
          {kindLabel}
        </span>
      </div>
      <div style={{ position: 'relative', fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, color: th.text, marginTop: 6 }}>{name}</div>
      <div style={{ position: 'relative', fontFamily: th.fontTitle, fontWeight: 700, fontSize: 27, letterSpacing: -0.5, color: th.text }}>
        <span>{price}</span>{suffix && <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.textMute, letterSpacing: 0 }}> {suffix}</span>}
      </div>
      <div style={{ position: 'relative', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.55, flex: 1 }}>
        {lines.join(' · ')}
      </div>
      <div style={{ position: 'relative', margin: '10px -16px -14px', padding: '10px 16px 14px', borderTop: '1px solid ' + sportTint + '35', background: th.mode === 'floodlit' ? th.surface2 : sportTint + '12' }}>
        <button onClick={onOpen} style={{
          width: '100%', border: '1.5px solid ' + typeTint, background: th.mode === 'floodlit' ? 'transparent' : typeTint + '12', color: th.mode === 'floodlit' ? typeTint : th.ink,
          borderRadius: 10, padding: '8px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, cursor: 'pointer',
        }}>
          {cta}
        </button>
      </div>
    </div>
  );

  // Un bloc par sport : étiquette EN HAUT + sa rangée de cartes dessous. Le même bloc sert au
  // rail (posé côte à côte, défilement horizontal) et à la grille (empilés, cartes qui wrappent).
  const groupBlocks = groups.map((g) => (
    <div key={g.key ?? '_other'} style={{ flex: layout === 'grid' ? undefined : '0 0 auto', display: 'flex', flexDirection: 'column', gap: 8, scrollSnapAlign: 'start' }}>
      {multiSport && (
        <div data-testid="offer-sport-kicker" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 2, fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute }}>
          <span aria-hidden style={{ width: 7, height: 7, borderRadius: 99, background: sportKeyColor(g.key) }} />
          {sportGroupLabel(g.key, club)}
        </div>
      )}
      {/* Rail — flex:1 → la rangée remplit la colonne-sport (étirée par le rail à la hauteur du
          plus grand groupe) ; les cartes s'égalisent donc en hauteur d'un sport à l'autre
          et les boutons « Souscrire » s'alignent (align-items:stretch fait le reste).
          Grille — colonnes RÉGULIÈRES (`auto-fill`, pas `auto-fit`) : la largeur de colonne ne
          dépend pas du nombre de cartes du sport, sinon un sport à une seule offre l'étirerait
          et les cartes ne s'aligneraient plus d'un bloc à l'autre ni sur la colonne de texte. */}
      <div style={layout === 'grid'
        ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, alignItems: 'stretch' }
        : { display: 'flex', gap: 12, flex: 1, alignItems: 'stretch' }}>
        {g.items.map((entry) => (
          <OfferCard key={entry.id} name={entry.name} price={entry.price} suffix={entry.suffix}
            kindLabel={entry.kindLabel} typeTint={entry.typeTint}
            sportTint={multiSport ? sportOfferTint(entry.sportKeys) : entry.typeTint}
            lines={entry.lines} cta={entry.cta} onOpen={entry.onOpen} />
        ))}
      </div>
    </div>
  ));

  const targetName = target?.kind === 'plan' ? target.plan.name : target?.tpl.name ?? '';
  const targetKindLabel = target?.kind === 'plan' ? 'Abonnement' : target?.kind === 'package' ? (target.tpl.kind === 'ENTRIES' ? 'Carnet' : 'Porte-monnaie') : '';
  const targetDescription = target?.kind === 'plan' ? target.plan.description : target?.kind === 'package' ? target.tpl.description : null;
  const targetImageUrl = target?.kind === 'plan' ? target.plan.imageUrl : target?.kind === 'package' ? target.tpl.imageUrl : null;
  const targetLines = target?.kind === 'plan' ? planBenefits(target.plan, club) : target?.kind === 'package' ? packageBenefits(target.tpl, club) : [];
  // Prix EN DEUX MORCEAUX : le montant est la vedette de la feuille (grande taille), la période
  // n'en est que la légende — les fondre en une chaîne les mettait à la même force.
  const targetAmount = target?.kind === 'plan' ? euros(target.plan.periodPrice) : target ? euros(target.tpl.price) : '';
  const targetSuffix = target?.kind === 'plan' ? planPriceSuffix(target.plan) : null;
  // Couleur du TYPE d'offre (abonnement / carnet / porte-monnaie) : la feuille reprend celle du
  // bandeau de la carte d'où on vient, pour que l'ouverture se lise comme un agrandissement.
  const targetTint = target?.kind === 'plan' ? offerTint('SUBSCRIPTION') : target ? offerTint(target.tpl.kind) : th.accent;
  // « À régler » dit ce que le serveur débitera VRAIMENT (`priceNow`, prorata de saison compris) :
  // le prix de catalogue reste la vedette de la feuille, ce libellé est celui du bouton de paiement.
  const planDueNow = target?.kind === 'plan' && target.plan.billingMode !== 'RECURRING'
    ? (target.plan.priceNow ?? target.plan.periodPrice) : null;
  const planProrated = planDueNow != null && target?.kind === 'plan'
    && Number(planDueNow) !== Number(target.plan.periodPrice);
  const amountLabel = target?.kind === 'plan'
    ? `${target.plan.billingMode === 'RECURRING' ? '1re échéance' : planProrated ? 'Saison entamée, à régler' : 'À régler'} · ${euros(planDueNow ?? target.plan.periodPrice)}`
    : target ? euros(target.tpl.price) : '';
  // Une offre reconduite ne s'achète pas, elle s'engage : le joueur enregistre sa carte
  // (SetupIntent, rien n'est débité à cette étape), puis le serveur crée l'abonnement Stripe,
  // qui prélève la 1re échéance immédiatement et les suivantes tout seul.
  const isRecurring = target?.kind === 'plan' && target.plan.billingMode === 'RECURRING';
  const targetPreReg = target?.kind === 'plan' ? !!target.plan.preRegistration : target ? !!target.tpl.preRegistration : false;
  const targetOpenReq = target
    ? openRequestFor(myRequests, target.kind, target.kind === 'plan' ? target.plan.id : target.tpl.id)
    : null;

  // Pré-inscription : une DEMANDE, sans paiement ni CGV — la vente a lieu au comptoir une fois
  // la demande acceptée. Le refus du serveur s'écrit DANS la feuille, jamais derrière elle.
  const demander = async () => {
    if (!target) return;
    if (!token) { onAuthPrompt(); return; }
    setReqBusy(true); setReqError(null);
    try {
      const comment = reqComment.trim() || null;
      if (target.kind === 'plan') await api.preRegisterPlan(slug ?? '', target.plan.id, comment, token);
      else await api.preRegisterPackage(slug ?? '', target.tpl.id, comment, token);
      setReqSent(true);
      loadRequests();
    } catch (e) { setReqError(preRegistrationErrorLabel(e)); }
    finally { setReqBusy(false); }
  };

  const souscrire = () => {
    if (!token) { onAuthPrompt(); return; }
    if (!isMember) { setConfirmingClub(true); return; }
    setStage('payment');
  };

  return (
    <section>
      <SectionHeader title={title} count={count} />
      {/* Sous 700px, pas de chevrons : on balaie au doigt (règle commune à tous les rails du
          club-house, cf. `.ag-arrows`/`.kio-arrows`). ⚠️ La règle vise le CONTENEUR, jamais
          `.of-arrows button` : `RailArrows` pose `display:'flex'` en style INLINE sur ses boutons,
          qu'aucune règle de feuille de style ne peut battre sans `!important`. Le dégradé de bord
          part avec eux, comme sur les autres rails — la carte suivante dépasse de ~100px (236px de
          large dans 390px de viewport), c'est elle qui dit « on ne voit pas tout ». */}
      {/* `.of-feats` : les caractéristiques passent à DEUX colonnes dès que la feuille en a la
          largeur (elle est plafonnée à 520px, donc la requête sur le viewport suffit) — en une
          seule colonne, 6 lignes courtes laissaient la moitié de la feuille vide. */}
      <style>{`.of-card{transition:transform .18s ease}.of-card:hover{transform:translateY(-3px)}
.of-feats{display:grid;grid-template-columns:1fr;gap:9px 18px;margin:0;padding:0;list-style:none}
@media(min-width:470px){.of-feats{grid-template-columns:1fr 1fr}}
.of-x{transition:background .15s ease}.of-x:hover{filter:brightness(.94)}
@media(max-width:699.98px){.of-arrows{display:none}}`}</style>
      {layout === 'grid' ? (
        // Page « Nos offres » : les blocs-sport s'empilent, les cartes passent à la ligne.
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>{groupBlocks}</div>
      ) : (
        // Un seul rail horizontal : chaque sport est un bloc vertical — étiquette EN HAUT + sa
        // rangée de cartes dessous —, les blocs posés côte à côte dans le rail qui défile. Le sport
        // reste au-dessus de ses cartes sans jamais forcer un saut de ligne entre sports. Dégradé de
        // bord + chevron ‹ › quand il reste des cartes cachées → « on ne voit pas tout ».
        <div style={{ position: 'relative', margin: '0 -20px' }}>
          {/* `--pl-card-shadow` : ombre courte des cartes du rail — le scroller trancherait l'ombre
              profonde de `cardStyle` en aplat gris dans la gouttière (cf. `railCardShadow`). */}
          <div ref={railRef} className="sp-scroll-x" style={{ ...({ '--pl-card-shadow': railCardShadow(th) } as React.CSSProperties), display: 'flex', gap: 24, padding: '6px 20px 14px', scrollSnapType: 'x proximity', scrollPaddingLeft: 20 }}>
            {groupBlocks}
          </div>
          <span className="of-arrows">
            <RailArrows edges={edges} onPrev={() => scrollByPage(-1)} onNext={() => scrollByPage(1)} prevLabel="Offres précédentes" nextLabel="Voir plus d’offres" fadeBottom={14} />
          </span>
        </div>
      )}

      {target && !confirmingClub && (
        <OfferSheet label={targetName} closable={stage !== 'payment'} onClose={close}>
          {stage === 'done' ? (
            <div style={{ padding: '30px 24px 22px', textAlign: 'center', fontFamily: th.fontUI }}>
              <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 52, height: 52, borderRadius: 999, background: `${th.success}22` }}>
                <Icon name="check" size={26} color={th.successInk} stroke={2.4} />
              </span>
              <div style={{ fontWeight: 700, fontSize: 17, color: th.text, marginTop: 14 }}>C&rsquo;est fait !</div>
              <p style={{ fontSize: 13.5, color: th.textMute, lineHeight: 1.55, margin: '6px 0 20px' }}>
                Votre {target.kind === 'plan' ? 'abonnement est actif' : 'solde est disponible'} — retrouvez-le dans votre profil.
              </p>
              <Btn full onClick={() => { close(); onPurchased(); }}>Fermer</Btn>
            </div>
          ) : stage === 'payment' ? (
            <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '20px 22px 22px' }}>
              <CgvGate>
                <StripePaymentStep
                  type={isRecurring ? 'setup' : 'payment'}
                  amountLabel={amountLabel}
                  createIntent={async () => {
                    const r = target.kind !== 'plan'
                      ? await api.createOfferPackageIntent(slug ?? '', target.tpl.id, token!)
                      : isRecurring
                        ? await api.createOfferPlanSetup(slug ?? '', target.plan.id, token!)
                        : await api.createOfferPlanIntent(slug ?? '', target.plan.id, token!);
                    return { clientSecret: r.clientSecret, stripeAccountId: r.stripeAccountId ?? null, customerSessionClientSecret: r.customerSessionClientSecret ?? null };
                  }}
                  confirm={async (ids) => {
                    // Reconduit : la carte vient d'être posée, c'est le serveur qui engage
                    // l'abonnement (et prélève la 1re échéance).
                    if (isRecurring && target.kind === 'plan') {
                      await api.subscribeOfferPlan(slug ?? '', target.plan.id, ids.stripeSetupIntentId, token!);
                      return;
                    }
                    if (ids.stripePaymentIntentId) await api.confirmOfferPayment(slug ?? '', ids.stripePaymentIntentId, token!);
                  }}
                  onSuccess={() => setStage('done')}
                  onCancel={close}
                />
              </CgvGate>
            </div>
          ) : (
            <>
              <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
                {/* Même filet de 4px que le haut de la carte d'où l'on vient. */}
                <span aria-hidden="true" style={{ display: 'block', height: 4, background: targetTint }} />
                {targetImageUrl && (
                  // Bandeau pleine largeur, JAMAIS de texte par-dessus : la photo est téléversée par
                  // le club, la lisibilité du nom ne doit pas dépendre d'elle (cf. clubPanelCoverScrim).
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={assetUrl(targetImageUrl) ?? ''} alt={targetName} style={{ display: 'block', width: '100%', height: 156, objectFit: 'cover' }} />
                )}
                {/* En-tête d'identité : lavis du type d'offre, l'objet et son prix d'un seul regard. */}
                <div style={{ position: 'relative', padding: '18px 58px 16px 22px', background: `linear-gradient(150deg, ${targetTint}26, ${targetTint}08)`, borderBottom: `1px solid ${th.line}` }}>
                  <button className="of-x" type="button" onClick={close} aria-label="Fermer le détail"
                    style={{ position: 'absolute', top: 14, right: 14, width: 32, height: 32, borderRadius: 999, border: 'none', cursor: 'pointer', background: th.bgElev, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: th.shadowSoft }}>
                    <Icon name="x" size={16} color={th.textMute} />
                  </button>
                  <span style={{ display: 'inline-block', fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', borderRadius: 999, padding: '4px 10px', background: th.bgElev, color: tintInk(th.mode, targetTint) }}>
                    {targetKindLabel}
                  </span>
                  <h3 style={{ margin: '10px 0 0', fontFamily: th.fontTitle, fontWeight: 700, fontSize: 24, lineHeight: 1.15, letterSpacing: -0.2, color: th.text }}>{targetName}</h3>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 10 }}>
                    <span style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 34, lineHeight: 1, letterSpacing: -1, color: th.text }}>{targetAmount}</span>
                    {targetSuffix && <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.textMute }}>{targetSuffix}</span>}
                  </div>
                </div>

                <div style={{ padding: '16px 22px 20px' }}>
                  {targetDescription && (
                    <p style={{ margin: '0 0 16px', fontFamily: th.fontUI, fontSize: 14, color: th.text, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                      {targetDescription}
                    </p>
                  )}
                  <div style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textFaint, marginBottom: 10 }}>
                    En bref
                  </div>
                  <ul className="of-feats">
                    {targetLines.map((l, i) => (
                      <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 9, fontFamily: th.fontUI, fontSize: 13, color: th.text }}>
                        <span aria-hidden="true" style={{ flexShrink: 0, width: 18, height: 18, borderRadius: 999, background: `${targetTint}2e`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name="check" size={11} color={tintInk(th.mode, targetTint)} stroke={2.6} />
                        </span>
                        <span>{l}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Pied HORS du défilement : l'achat reste sous les yeux, quelle que soit la
                  longueur de la description. */}
              <div style={{ flexShrink: 0, borderTop: `1px solid ${th.line}`, background: th.bgElev, padding: '14px 22px' }}>
                {targetPreReg ? (
                  <PreRegistrationFooter
                    sent={reqSent} openStatus={targetOpenReq?.status ?? null}
                    comment={reqComment} onComment={setReqComment}
                    busy={reqBusy} error={reqError} onSend={demander} onClose={close}
                  />
                ) : (<>
                {!offers.onlinePurchase && (
                  <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 12, padding: '10px 12px', marginBottom: 12 }}>
                    <Icon name="info" size={16} color={th.textMute} style={{ marginTop: 1 }} />
                    <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text, lineHeight: 1.45 }}>
                      Cette offre se règle directement à l&rsquo;accueil du club.
                    </span>
                  </div>
                )}
                {/* Sans achat en ligne, « Fermer » reste seul À DROITE, là où se tient toujours
                    l'action de la feuille — pleine largeur, un bouton qui ne fait que congédier
                    deviendrait l'élément le plus fort de l'écran. */}
                <div style={{ display: 'flex', gap: 10, justifyContent: offers.onlinePurchase ? 'stretch' : 'flex-end' }}>
                  <Btn variant="ghost" onClick={close} style={{ flex: '0 0 auto' }}>Fermer</Btn>
                  {offers.onlinePurchase && (
                    // Le montant SEUL, sans sa période : elle est écrite en grand juste au-dessus,
                    // et « Souscrire · 89,00 € / 12 mois » débordait du bouton sur mobile.
                    <Btn onClick={souscrire} style={{ flex: 1 }}>Souscrire · {targetAmount}</Btn>
                  )}
                </div>
                </>)}
              </div>
            </>
          )}
        </OfferSheet>
      )}

      {target && confirmingClub && (
        <ConfirmDialog
          title="Souscrire cette offre ?"
          message={newClubNotice(club?.name ?? 'ce club')}
          confirmLabel="Continuer"
          cancelLabel="Annuler"
          onConfirm={() => { setConfirmingClub(false); setStage('payment'); }}
          onCancel={() => setConfirmingClub(false)}
        />
      )}
    </section>
  );
}
