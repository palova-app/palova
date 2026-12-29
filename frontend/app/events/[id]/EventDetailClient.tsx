'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useClub } from '@/lib/club/ClubProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, ClubEventDetail, EventParticipant, MyEventRegistration, GroupChatView, RefereeContact } from '@/lib/api';
import { GroupChatEntryButton } from '@/components/chat/GroupChatEntryButton';
import { GroupChatSheet } from '@/components/chat/GroupChatSheet';
import StripePaymentStep from '@/components/booking/StripePaymentStep';
import { CgvGate } from '@/components/legal/CgvGate';
import { waitlistPosition } from '@/lib/tournament/tournament';
import { Screen } from '@/components/ui/Screen';
import { Icon } from '@/components/ui/Icon';
import { ClubNav } from '@/components/layout/ClubNav';
import { EventHero } from '@/components/events/EventHero';
import { clubIsMultiSport } from '@/lib/booking/sportBadge';
import { RegistrationCard, LeaveButton } from '@/components/agenda/RegistrationUI';
import { ShareActions } from '@/components/tournament/ShareActions';
import { eventShareText, eventShareUrl } from '@/lib/agenda/agendaShare';
import { ParticipantsGrid } from '@/components/events/ParticipantsGrid';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm, DM_ERRORS } from '@/lib/chat/messages';
import { dangerBanner } from '@/lib/theme/theme';
import { agendaKindMeta } from '@/lib/agenda/calendar';
import { PlayerPage } from '@/components/tournament/player/PlayerPage';
import { SharePanel } from '@/components/tournament/player/SharePanel';

const ERROR_LABEL: Record<string, string> = {
  MEMBERSHIP_REQUIRED: 'Cet event est réservé aux membres du club.',
  MEMBERSHIP_BLOCKED: "Votre compte est bloqué dans ce club — rapprochez-vous de l'accueil.",
  ALREADY_REGISTERED: 'Vous êtes déjà inscrit.',
  REGISTRATION_CLOSED: 'Les inscriptions sont closes.',
  REGISTRATION_LOCKED: "La date limite est passée, la désinscription se fait à l'accueil.",
  EVENT_NOT_OPEN: "Cet event n'est pas ouvert aux inscriptions.",
  EVENT_NO_ORGANIZER: "Aucun organisateur n'est désigné pour cette animation.",
  ORGANIZER_NOT_CONTACTABLE: "L'organisateur n'est pas joignable pour le moment.",
  NOT_REGISTERED: 'Seuls les inscrits peuvent contacter l’organisateur.',
  RATE_LIMITED: 'Trop de nouvelles conversations, réessayez plus tard.',
  // Cas concret : l'organisateur d'une mêlée s'y inscrit pour jouer → il voit son propre bouton
  // « Contacter » → le serveur lève CANNOT_MESSAGE_SELF. Libellés repris de la fiche tournoi.
  CANNOT_MESSAGE_SELF: 'Vous ne pouvez pas vous écrire à vous-même.',
  CONVERSATION_NOT_FOUND: "Impossible d'ouvrir cette conversation.",
  // Le contact organisateur délègue à la messagerie : ses codes doivent rester lisibles.
  ...DM_ERRORS,
};

export function EventDetailClient({ id }: { id: string }) {
  const { club, loading } = useClub();
  const { token, ready } = useAuth();
  const { th } = useTheme();
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const [event, setEvent] = useState<ClubEventDetail | null>(null);
  const [participants, setParticipants] = useState<EventParticipant[] | null>(null);
  const [myReg, setMyReg] = useState<MyEventRegistration | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  // Horloge unique : null au premier rendu (hydration-safe), pour hero et timeline.
  const [now, setNow] = useState<Date | null>(null);
  // Étape de paiement Stripe en cours (non-null après inscription payante).
  const [payStep, setPayStep] = useState<{ regId: string; mode: 'payment' | 'setup' } | null>(null);
  // id du viewer connecté (pour distinguer ses propres messages dans le groupe de discussion).
  const [viewerId, setViewerId] = useState<string | null>(null);
  useEffect(() => {
    if (!token) { setViewerId(null); return; }
    api.getMyProfile(token).then((p) => setViewerId(p.id)).catch(() => {});
  }, [token]);
  // Groupe de discussion post-clôture — réservé aux connectés, n'existe qu'après la clôture des inscriptions.
  const [groupChat, setGroupChat] = useState<GroupChatView | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (!token || !club) { setGroupChat(null); return; }
    api.getEventGroupChat(club.slug, id, token).then(setGroupChat).catch(() => setGroupChat(null));
  }, [token, club?.slug, id]);
  // Canal de contact de l'organisateur — servi par une route AUTHENTIFIÉE, jamais par le
  // payload public. Enrichissement SILENCIEUX, comme sur la fiche tournoi : un échec signifie
  // « pas de canal à montrer », il ne doit pas poser un bandeau rouge sur une fiche saine.
  const [orgContact, setOrgContact] = useState<RefereeContact | null>(null);
  useEffect(() => {
    if (!token || !myReg || !event?.organizer?.contactable) { setOrgContact(null); return; }
    let alive = true;
    api.getOrganizerContact(id, token)
      .then((c) => { if (alive) setOrgContact(c); })
      .catch(() => { if (alive) setOrgContact(null); });
    return () => { alive = false; };
  }, [id, token, myReg?.id, event?.organizer?.contactable]);

  const load = useCallback(() => {
    api.getEvent(id).then(setEvent).catch(() => setNotFound(true));
    api.getEventParticipants(id).then(setParticipants).catch(() => setParticipants([]));
    if (token) api.getMyEvents(token).then((regs) => setMyReg(regs.find((r) => r.event.id === id) ?? null)).catch(() => setMyReg(null));
  }, [id, token]);

  useEffect(() => { if (ready) load(); }, [ready, load]);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setTimeout(tick, 0);
    const h = setInterval(tick, 60_000);
    return () => { clearTimeout(t); clearInterval(h); };
  }, []);

  if (loading || !club || (!event && !notFound)) {
    return <div style={{ minHeight: '100vh', background: th.bg, color: th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>Chargement…</div>;
  }

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); load(); }
    catch (e) { const code = (e as Error).message; setError(ERROR_LABEL[code] ?? code); }
    finally { setBusy(false); }
  };

  /** Inscription à un event — gère le cas payant (Stripe) et le cas gratuit (flux actuel). */
  const doRegister = async () => {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      const res = await api.registerEvent(event!.id, token);
      if (res.payment) {
        setPayStep({ regId: res.registration.id, mode: res.payment.mode });
      } else {
        load();
      }
    } catch (e) {
      const code = (e as Error).message;
      setError(ERROR_LABEL[code] ?? code);
    } finally {
      setBusy(false);
    }
  };

  // Contact de l'organisateur : la porte (inscrit + politique) est re-vérifiée serveur ; la
  // conversation renvoyée porte son userId (révélé seulement contact autorisé) → openDm + brouillon.
  // Pas via `act()` : ce helper jette le résultat de l'appel, or c'est lui qui porte le userId.
  const contactOrganizer = async () => {
    if (!token || busy) return;
    setBusy(true); setError(null);
    try {
      const conv = await api.contactEventOrganizer(event!.id, token);
      openDm(conv.other.userId, { isDesktop, navigate: (h) => router.push(h), draft: `Bonjour, à propos de ${event!.name}…` });
    } catch (e) {
      const code = (e as Error).message;
      setError(ERROR_LABEL[code] ?? code);
    } finally {
      setBusy(false);
    }
  };

  if (notFound || !event) {
    return (
      <Screen>
        <div style={{ paddingBottom: 40 }}>
          <ClubNav club={club} />
          <div style={{ padding: '40px 20px', fontFamily: th.fontUI, color: th.textMute }}>Cet event n'existe pas ou n'est plus visible.</div>
        </div>
      </Screen>
    );
  }

  const deadlinePassed = new Date(event.registrationDeadline) <= new Date();
  const full = event.capacity != null && event.confirmedCount >= event.capacity;
  const myWaitlistPos = myReg && participants ? waitlistPosition(participants, myReg.id) : null;

  const shareUrl = typeof window !== 'undefined' ? eventShareUrl(window.location.origin, event) : undefined;
  const confirmedCount = participants?.filter((p) => p.status === 'CONFIRMED').length ?? event.confirmedCount;
  const primaryBtn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 11, padding: '12px 16px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, opacity: busy ? 0.6 : 1 };

  // ⚠️ Même graphisme que la fiche tournoi (décision d'Emil du 2026-09-30) : la coquille
  // `PlayerPage`, ses classes `tp-*` et `ActivityHero`. La couleur est celle des events dans
  // l'agenda — chaque type d'activité garde la sienne — et l'en-tête n'a pas de liseré.
  return (
    <PlayerPage nav={<ClubNav club={club} />} accent={agendaKindMeta('event', th.mode).color}>
      {/* Fil d'Ariane + partage sur une seule rangée. */}
      <div className="tp-toolbar">
        <button onClick={() => router.push('/events')} className="tp-back">
          <Icon name="chevL" size={16} />Tous les events
        </button>
        <ShareActions
          item={event}
          uidPrefix="event"
          shareUrl={shareUrl}
          shareText={eventShareText(event, event.club.name, event.club.timezone)}
          bare
        />
      </div>

      <EventHero event={event} now={now} multiSport={clubIsMultiSport(club)}
        contact={orgContact}
        onContactOrganizer={token && event.organizer?.contactable && myReg ? contactOrganizer : undefined} />

      <div className="tp-home">
        <div className="tp-main">
          <div className="tp-panel tp-registration">
            {!myReg && !deadlinePassed && !payStep && <h2 className="tp-registration-title">Votre inscription</h2>}
            {error && <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{error}</div>}

            {!token && ready && !deadlinePassed && (
              <button onClick={() => router.push('/login')} style={primaryBtn}>Se connecter pour s&apos;inscrire</button>
            )}
            {/* Étape Stripe — paiement ou enregistrement carte (liste d'attente) */}
            {payStep && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {payStep.mode === 'setup' && (
                  <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5 }}>
                    Votre carte sera débitée seulement si une place se libère.
                  </div>
                )}
                <CgvGate>
                  <StripePaymentStep
                    type={payStep.mode}
                    amountLabel={`${Number(event.price ?? 0)} €`}
                    createIntent={async () => {
                      const r = await api.createRegistrationIntent('events', event.id, payStep.regId, token!);
                      return { clientSecret: r.clientSecret, stripeAccountId: r.stripeAccountId, customerSessionClientSecret: r.customerSessionClientSecret ?? null, platformFeeCents: r.platformFeeCents, totalCents: r.totalCents };
                    }}
                    confirm={payStep.mode === 'payment'
                      ? async (ids) => { await api.confirmRegistrationPayment('events', event.id, payStep.regId, ids.stripePaymentIntentId ?? '', token!); }
                      : async () => {}}
                    onSuccess={() => { setPayStep(null); load(); }}
                    onCancel={() => setPayStep(null)}
                  />
                </CgvGate>
              </div>
            )}

            {token && !myReg && !deadlinePassed && !payStep && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
                {full && <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5 }}>Event complet : vous serez placé en liste d&apos;attente.</div>}
                <button onClick={doRegister} disabled={busy} style={primaryBtn}>
                  {busy ? '…' : full ? "Rejoindre la liste d'attente" : "S'inscrire"}
                </button>
              </div>
            )}
            {token && myReg && (
              <RegistrationCard
                confirmed={myReg.status === 'CONFIRMED'}
                waitlistPos={myWaitlistPos}
                action={!deadlinePassed ? (
                  <LeaveButton onClick={() => act(() => api.cancelEventRegistration(event.id, token))} disabled={busy} label={busy ? '…' : 'Se désinscrire'} full={false} small />
                ) : undefined}
                note={deadlinePassed ? "Inscriptions closes : la désinscription se fait à l'accueil." : undefined}
              />
            )}
            {deadlinePassed && !myReg && (
              <div className="tp-closed">
                <span className="tp-status-icon" aria-hidden="true"><Icon name="lock" size={20} /></span>
                <div>
                  <h2>Inscriptions closes</h2>
                  <p>La date limite d&apos;inscription à cet event est dépassée.</p>
                </div>
              </div>
            )}
          </div>

          {event.description && (
            <section className="tp-panel tp-description">
              <h2>À propos</h2>
              <p>{event.description}</p>
            </section>
          )}

          <section aria-label="Inscrits" className="tp-panel tp-pairs">
            <div className="tp-pairs-heading">
              <span className="tp-status-icon" aria-hidden="true"><Icon name="users" size={20} /></span>
              <h2>Inscrits · {confirmedCount}</h2>
            </div>
            <ParticipantsGrid participants={participants} myRegId={myReg?.id} />
          </section>
        </div>

        <aside className="tp-aside">
          {/* Le groupe de discussion : une porte de communication, dans le rail. Vide avant la
              clôture — `.tp-rail:empty` le masque alors. */}
          <div className="tp-panel tp-rail">
            {groupChat && <GroupChatEntryButton view={groupChat} onOpen={() => setChatOpen(true)} />}
          </div>
          {shareUrl && (
            <SharePanel url={shareUrl} qrTitle={`Page de l'event ${event.name}`}
              hint="Scannez le code pour retrouver l'event sur votre téléphone." />
          )}
        </aside>
      </div>

      {chatOpen && groupChat && groupChat.exists && token && (
        <GroupChatSheet kind="event" slug={club.slug} objectId={id} token={token} viewerUserId={viewerId ?? ''}
          onClose={() => setChatOpen(false)} />
      )}
    </PlayerPage>
  );
}
