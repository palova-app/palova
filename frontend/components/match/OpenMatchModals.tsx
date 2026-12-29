'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ClubDetail, MemberPackage, PlayingSide } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { OpenMatchActions } from '@/components/match/useOpenMatchActions';
import { MatchResultModal } from '@/components/match/MatchResultModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { OpenMatchChatSheet } from '@/components/match/OpenMatchChatSheet';
import { AuthPromptDialog } from '@/components/match/AuthPromptDialog';
import { JoinMatchSheet } from '@/components/match/JoinMatchSheet';
import { JoinSuccessSheet } from '@/components/match/JoinSuccessSheet';
import { newClubNotice } from '@/lib/admin/membershipNotice';
import { eurosFromString, joinPaymentOptions, clubStripeActive } from '@/lib/caisse/payments';

// Les 4 modales d'une partie ouverte, partagées par la liste et la page détail.
export function OpenMatchModals({ club, token, viewerUserId, actions: a, reload, authNextPath }: {
  club: ClubDetail; token: string | null; viewerUserId: string;
  actions: OpenMatchActions; reload: () => Promise<void>; authNextPath: string;
}) {
  const router = useRouter();
  const { th } = useTheme();
  // La feuille de participation vit sur DEUX états successifs du hook — le choix (`pending`)
  // puis le règlement par carte (`paying`) : elle est montée tant que l'un ou l'autre existe,
  // et c'est ce qui en fait une seule page.
  const joining = (a.pending?.kind === 'join' ? a.pending.match : null) ?? a.paying;
  // Capacité Stripe DU CLUB — un seul club en scope ici (page club / détail), contrairement aux
  // rails (cf. RailJoinModals) : même calcul que ClubReserve.tsx pour BookingModal.
  const stripeActive = clubStripeActive(club);
  const { payable, clubOffered } = joinPaymentOptions({
    stripeActive,
    requireOnlinePayment: club.requireOnlinePayment,
    pricePerPlayer: joining?.pricePerPlayer ?? '0',
  });
  // Soldes prépayés du viewer sur CE club — 3ᵉ avenue de règlement (cf. JoinMatchSheet).
  // Même endpoint que ClubReserve.tsx pour BookingModal (`api.getMyClubPackages`).
  // ⚠️ Chargé À LA DEMANDE (dès qu'une feuille de participation s'ouvre), pas au montage : sinon
  // chaque visite de /parties déclenche cette requête même pour un viewer qui ne rejoint jamais
  // rien — incohérent avec `useRailJoin.ts`, qui applique déjà ce principe pour la même donnée.
  const [myPackages, setMyPackages] = useState<MemberPackage[]>([]);
  useEffect(() => {
    if (!joining || !token) return;
    api.getMyClubPackages(club.slug, token).then(setMyPackages).catch(() => setMyPackages([]));
  }, [!!joining, club.slug, token]);
  // Côté de jeu déclaré du viewer — sert le rattrapage de `JoinMatchSheet`.
  // ⚠️ `undefined` (pas encore su) ≠ `null` (su, rien de déclaré) : les confondre poserait la
  // question à quelqu'un qui y a déjà répondu, le temps d'un aller-retour réseau. C'est pour ça
  // qu'`onSaveSide` n'est fourni qu'une fois la valeur connue.
  const [mySide, setMySide] = useState<PlayingSide | null | undefined>(undefined);
  useEffect(() => {
    if (!token) { setMySide(undefined); return; }
    api.getMyProfile(token).then((p) => setMySide(p.playingSide ?? null)).catch(() => setMySide(null));
  }, [token]);
  // Le rattrapage ne vaut qu'en padel : ailleurs, il n'y a pas de côté à choisir.
  const askSide = mySide !== undefined && joining?.sport?.key === 'padel' && !!token;
  return (
    <>
      {a.recordingFor && token && (
        <MatchResultModal
          reservationId={a.recordingFor.id}
          players={a.recordingFor.players.map(({ userId, firstName, lastName, avatarUrl }) => ({ userId, firstName, lastName, avatarUrl }))}
          token={token}
          context={{ whenIso: a.recordingFor.startTime, tz: club.timezone, courtName: a.recordingFor.resourceName }}
          initialTeams={Object.fromEntries(a.recordingFor.players.filter((p) => p.team === 1 || p.team === 2).map((p) => [p.userId, p.team as 1 | 2]))}
          locked
          competitive={a.recordingFor.competitive ?? true}
          onClose={() => a.setRecordingFor(null)}
          onSaved={() => { a.setRecordingFor(null); reload(); }}
        />
      )}
      {/* UNE seule feuille du choix au paiement (le formulaire de carte y prend la place du
          pied une fois le join acquis) : la condition couvre les DEUX états, sinon la feuille
          se démonterait entre les deux et « rejoindre » puis « payer » redeviendraient deux
          pages — cf. `JoinMatchSheet`.
          ⚠️ Annuler l'étape de carte ne remet pas la place en jeu — le joueur a déjà rejoint,
          le job de nettoyage libère la place si l'échéance de règlement expire sans paiement. */}
      {joining && (
        <JoinMatchSheet
          match={joining}
          clubName={club.name}
          timezone={club.timezone}
          payable={payable}
          clubOffered={clubOffered}
          levelWarning={a.pending?.kind === 'join' ? a.pending.levelWarning : false}
          newClub={a.pending?.kind === 'join' ? a.pending.newClub : false}
          busy={a.busyId === joining.id}
          error={a.pending ? a.error : undefined}
          packages={myPackages}
          onPayWithPackage={a.payWithPackage}
          stripe={a.paying && token ? {
            amountLabel: eurosFromString(a.paying.pricePerPlayer ?? '0'),
            createIntent: () => api.createStripeIntent(club.slug, {
              reservationId: a.paying!.id, type: 'payment', payShare: true,
            }, token),
            confirm: async ({ stripePaymentIntentId }) => {
              await api.confirmParticipantPayment(club.slug, a.paying!.id, stripePaymentIntentId!, token);
            },
            onSuccess: a.paidOnline,
            onCancel: a.dismissPaying,
          } : null}
          viewerPlayingSide={mySide ?? null}
          onSaveSide={askSide ? (async (s) => { await api.updateMyProfile({ playingSide: s }, token!); setMySide(s); }) : undefined}
          onCancel={a.cancelPending}
          onJoinAtClub={a.confirmPending}
          onPayOnline={a.payPending}
        />
      )}
      {a.pending && a.pending.kind === 'chat' && (
        <ConfirmDialog
          title="Ouvrir cette discussion ?"
          message={newClubNotice(club.name)}
          confirmLabel="Ouvrir"
          cancelLabel="Annuler"
          onConfirm={a.confirmPending}
          onCancel={a.cancelPending}
        />
      )}
      {a.chatting && token && (
        <OpenMatchChatSheet
          slug={club.slug} token={token} reservationId={a.chatting.id} viewerUserId={viewerUserId}
          onClose={() => { a.setChatting(null); reload(); window.dispatchEvent(new Event('palova:openmatch-unread')); }}
        />
      )}
      {a.authPrompt && (
        <AuthPromptDialog
          detail={a.authPrompt.resourceName}
          onRegister={() => router.push(`/register?next=${authNextPath}`)}
          onLogin={() => router.push(`/login?next=${authNextPath}`)}
          onClose={() => a.setAuthPrompt(null)}
        />
      )}
      {/* Toast après avoir rejoint OU quitté une partie (snackbar fixe, auto-effacé ~4 s par le hook).
          Tappable pour le fermer tout de suite ; role=status pour l'annonce lecteur d'écran.
          Rejoint = ✓ émeraude (positif) ; quitté = ↩ neutre (pas un « succès » vert). */}
      {a.joinedDone && (
        <JoinSuccessSheet
          match={a.joinedDone}
          clubName={club.name}
          timezone={club.timezone}
          // Sur la page de la partie, le lien y ramènerait : on ne l'offre qu'ailleurs.
          href={authNextPath === `/parties/${a.joinedDone.id}` ? undefined : `/parties/${a.joinedDone.id}`}
          onClose={a.closeJoinedDone}
        />
      )}
      {/* « Rejoint » n'a plus de toast : `JoinSuccessSheet` le dit, en plus grand. Seul le départ
          garde le sien. */}
      {a.flash && a.flash.kind === 'left' && (
        <div
          role="status"
          onClick={() => a.setFlash(null)}
          style={{
            position: 'fixed', left: '50%', bottom: 'calc(var(--pl-bottom-nav, 0px) + 20px)', transform: 'translateX(-50%)', zIndex: 60,
            width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box',
            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
            background: th.text, color: th.bg, borderRadius: 12, padding: '12px 16px',
            fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, boxShadow: th.shadow,
          }}
        >
          <span style={{ color: th.bg, opacity: 0.7, fontSize: 15, fontWeight: 800 }}>↩</span>
          <span style={{ flex: 1 }}>
            Vous avez quitté la partie · {a.flash.match.resourceName}
          </span>
        </div>
      )}
    </>
  );
}
