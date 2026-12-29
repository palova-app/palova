'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { api, PlayingSide } from '@/lib/api';
import { AuthPromptDialog } from '@/components/match/AuthPromptDialog';
import { JoinMatchSheet } from '@/components/match/JoinMatchSheet';
import { JoinSuccessSheet } from '@/components/match/JoinSuccessSheet';
import { clubUrl } from '@/lib/access/clubUrl';
import { hardNavigate } from '@/lib/nav';
import { eurosFromString, joinPaymentOptions } from '@/lib/caisse/payments';
import { RailJoin } from './useRailJoin';

/** URL de la page de la partie sur le sous-domaine de SON club — cible du `next` post-auth. */
function partyPath(matchId: string): string {
  return `/parties/${matchId}`;
}

// Modales + toast partagés par les rails de parties ouvertes (accueil, club-house) qui
// permettent de rejoindre en tapant une place libre — pendant de OpenMatchModals côté page
// club, mais indépendant de tout ClubDetail (chaque carte du rail peut avoir son propre club).
// À monter UNE fois par rail, à côté du <AgendaRail>.
export function RailJoinModals({ j }: { j: RailJoin }) {
  const { th } = useTheme();
  // La feuille de participation vit sur DEUX états successifs du hook — le choix (`pending`)
  // puis le règlement par carte (`paying`) : elle est montée tant que l'un ou l'autre existe,
  // et c'est ce qui en fait une seule page.
  const open = j.pending ?? j.paying;
  // Capacité Stripe DU CLUB DE LA CARTE ouverte — pas une config globale du hook, cf.
  // useRailJoin.ts (RailJoinClub). Un rail cross-club (DiscoverMatches) n'a pas cette info par
  // carte aujourd'hui : `stripeActive` y est `undefined` → `payable` reste faux, comme avant.
  const { payable, clubOffered } = joinPaymentOptions({
    stripeActive: open?.club.stripeActive,
    requireOnlinePayment: open?.club.requireOnlinePayment,
    pricePerPlayer: open?.match.pricePerPlayer,
  });
  // Côté de jeu déclaré du viewer — sert le rattrapage de `JoinMatchSheet`, pendant exact
  // d'`OpenMatchModals`. ⚠️ `undefined` (pas encore su) ≠ `null` (su, rien de déclaré).
  const [mySide, setMySide] = useState<PlayingSide | null | undefined>(undefined);
  useEffect(() => {
    if (!j.token) { setMySide(undefined); return; }
    api.getMyProfile(j.token).then((p) => setMySide(p.playingSide ?? null)).catch(() => setMySide(null));
  }, [j.token]);
  // ⚠️ `RailMatch` ne porte pas son sport : les rails ne montrent que des PARTIES OUVERTES, et
  // la visibilité PUBLIC est réservée au padel (cf. `setReservationVisibility`). Le garde qui
  // reste ici est celui qui compte vraiment — deux places par équipe, sinon il n'y a pas de côté.
  const askSide = mySide !== undefined && !!j.token && (open?.match.maxPlayers ?? 0) >= 4;
  return (
    <>
      {/* `clubUrl` et non `clubHref` : cette invite ne s'affiche QUE si le viewer n'a pas de
          session (cf. useRailJoin) — il n'y a rien à ponter, et on l'envoie précisément
          s'authentifier sur le sous-domaine du club. */}
      {j.authPrompt && (
        <AuthPromptDialog
          detail={`${j.authPrompt.club.name} · ${j.authPrompt.match.resourceName}`}
          onRegister={() => hardNavigate(clubUrl(j.authPrompt!.club.slug, `/register?${new URLSearchParams({ next: partyPath(j.authPrompt!.match.id) }).toString()}`))}
          onLogin={() => hardNavigate(clubUrl(j.authPrompt!.club.slug, `/login?${new URLSearchParams({ next: partyPath(j.authPrompt!.match.id) }).toString()}`))}
          onClose={j.dismissAuthPrompt}
        />
      )}
      {/* UNE seule feuille du choix au paiement (le formulaire de carte y prend la place du
          pied une fois le join acquis) : la condition couvre les DEUX états, sinon la feuille
          se démonterait entre les deux et « rejoindre » puis « payer » redeviendraient deux
          pages — cf. `JoinMatchSheet`.
          ⚠️ Annuler l'étape de carte ne remet pas la place en jeu — le joueur a déjà rejoint,
          le job de nettoyage libère la place si l'échéance de règlement expire sans paiement. */}
      {open && (
        <JoinMatchSheet
          match={open.match}
          clubName={open.club.name}
          timezone={open.club.timezone}
          payable={payable}
          clubOffered={clubOffered}
          levelWarning={j.pending?.levelWarning}
          newClub={j.pending?.newClub}
          busy={j.busyId === open.match.id}
          error={j.pending ? j.error : undefined}
          packages={j.packages}
          onPayWithPackage={j.payWithPackage}
          stripe={j.paying ? {
            amountLabel: eurosFromString(j.paying.match.pricePerPlayer ?? '0'),
            createIntent: () => api.createStripeIntent(j.paying!.club.slug, {
              reservationId: j.paying!.match.id, type: 'payment', payShare: true,
            }, j.token!),
            confirm: async ({ stripePaymentIntentId }) => {
              await api.confirmParticipantPayment(j.paying!.club.slug, j.paying!.match.id, stripePaymentIntentId!, j.token!);
            },
            onSuccess: j.paidOnline,
            onCancel: j.dismissPaying,
          } : null}
          viewerPlayingSide={mySide ?? null}
          onSaveSide={askSide ? (async (s) => { await api.updateMyProfile({ playingSide: s }, j.token!); setMySide(s); }) : undefined}
          onCancel={j.cancelPending}
          onJoinAtClub={j.confirmPending}
          onPayOnline={j.payPending}
        />
      )}
      {/* Erreur hors feuille seulement : ouverte, elle porte l'erreur elle-même (sans quoi le
          même message s'afficherait deux fois, dont une sous le voile). */}
      {j.error && !open && (
        <div
          role="alert"
          onClick={j.dismissError}
          style={{
            ...dangerBanner(th),
            position: 'fixed', left: '50%', bottom: 'calc(var(--pl-bottom-nav, 0px) + 20px)', transform: 'translateX(-50%)', zIndex: 60,
            width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box', cursor: 'pointer',
            boxShadow: `${th.shadow}, inset 0 0 0 1px ${ACCENTS.coral}55`,
          }}
        >
          {j.error}
        </div>
      )}
      {/* Le toast « Vous avez rejoint » a laissé la place à `JoinSuccessSheet`, qui le dit en
          plus grand et porte l'invitation aux notifications. Le lien mène à la page de la partie
          sur le site de SON club (un rail peut en montrer plusieurs). */}
      {j.joinedDone && (
        <JoinSuccessSheet
          match={j.joinedDone.match}
          clubName={j.joinedDone.club.name}
          timezone={j.joinedDone.club.timezone}
          href={clubUrl(j.joinedDone.club.slug, partyPath(j.joinedDone.match.id))}
          onClose={j.closeJoinedDone}
        />
      )}
    </>
  );
}
