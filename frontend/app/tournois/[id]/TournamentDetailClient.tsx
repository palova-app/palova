'use client';
import { useCallback, useEffect, useState } from 'react';
import { TournoiPaletteProvider } from '@/components/tournament/TournoiPaletteProvider';
import { useRouter } from 'next/navigation';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, TournamentDetail, MyProfile, MyTournamentRegistration, MyClubMembership, TournamentParticipant, GroupChatView, RefereeContact, PublicTournamentDraw, MyTournamentDraw } from '@/lib/api';
import { TournamentTabs } from '@/components/tournament/TournamentTabs';
import { usePolling } from '@/lib/hooks/usePolling';
import { Icon } from '@/components/ui/Icon';
import { ClubNav } from '@/components/layout/ClubNav';
import { PlayerPage } from '@/components/tournament/player/PlayerPage';
import { ParticipationCard } from '@/components/tournament/player/ParticipationCard';
import { participationOpen, type ParticipationAnswer } from '@/lib/tournament/participation';
import { ConvocationCard } from '@/components/tournament/player/ConvocationCard';
import { HomeTab } from '@/components/tournament/player/HomeTab';
import { PairsTab } from '@/components/tournament/player/PairsTab';
import { DrawTab } from '@/components/tournament/player/DrawTab';
import { RankingTab } from '@/components/tournament/player/RankingTab';
import { isLive } from '@/lib/tournament/tournamentDraw';
import { TournamentHero } from '@/components/tournament/TournamentHero';
import { clubIsMultiSport } from '@/lib/booking/sportBadge';
import { GroupChatEntryButton } from '@/components/chat/GroupChatEntryButton';
import { GroupChatSheet } from '@/components/chat/GroupChatSheet';
import { tournamentShareText, tournamentShareUrl } from '@/lib/agenda/agendaShare';
import { MyRegistrationCard } from '@/components/tournament/MyRegistrationCard';
import { MyFftRanking } from '@/components/fftRanking/MyFftRanking';
import { ProfileCompletion } from '@/components/tournament/ProfileCompletion';
import { PartnerField } from '@/components/tournament/PartnerField';
import { waitlistPosition } from '@/lib/tournament/tournament';
import StripePaymentStep from '@/components/booking/StripePaymentStep';
import { CgvGate } from '@/components/legal/CgvGate';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm, DM_ERRORS } from '@/lib/chat/messages';
import { dangerBanner } from '@/lib/theme/theme';

const ERROR_FR: Record<string, string> = {
  TOURNAMENT_NOT_OPEN: 'Les inscriptions ne sont pas ouvertes.',
  REGISTRATION_CLOSED: 'Les inscriptions sont closes.',
  PARTICIPATION_CLOSED: 'Le tournoi a commencé : adressez-vous au juge-arbitre.',
  REGISTRATION_LOCKED: 'La date limite de modification est dépassée.',
  PARTNER_NOT_FOUND: "Aucun coéquipier trouvé (il doit avoir un compte actif et être membre du club).",
  PARTNER_IS_SELF: 'Vous ne pouvez pas être votre propre coéquipier.',
  MEMBERSHIP_REQUIRED: "{who} n'est pas membre du club.",
  MEMBERSHIP_BLOCKED: '{who} est bloqué(e) par le club.',
  PHONE_REQUIRED: "{who} doit renseigner un numéro de téléphone.",
  LICENSE_REQUIRED: "{who} doit renseigner un numéro de licence.",
  SEX_REQUIRED: '{who} doit renseigner son sexe dans son profil.',
  GENDER_MISMATCH: "La composition du binôme ne correspond pas à la catégorie du tournoi.",
  ALREADY_REGISTERED: "Un des deux joueurs est déjà inscrit à ce tournoi.",
  NOT_REGISTERED: 'Réservé aux inscrits du tournoi.',
  REFEREE_NOT_CONTACTABLE: "Le juge-arbitre n'est pas joignable pour le moment.",
  TOURNAMENT_NO_REFEREE: "Ce tournoi n'a pas de juge-arbitre désigné.",
  RATE_LIMITED: 'Trop de nouvelles conversations, réessayez plus tard.',
  CANNOT_MESSAGE_SELF: 'Vous ne pouvez pas vous écrire à vous-même.',
  CONVERSATION_NOT_FOUND: "Impossible d'ouvrir cette conversation.",
  ...DM_ERRORS,
};

/**
 * Les onglets de la page joueur. « Tableau » et « Classement » n'existent qu'une fois le
 * tirage lancé — avant, la route publique répond 404 et il n'y a rien à montrer.
 */
type PlayerTab = 'accueil' | 'tableau' | 'classement';

function messageFor(err: unknown): string {
  const e = err as { message?: string; subject?: string };
  const tmpl = ERROR_FR[e.message ?? ''] ?? e.message ?? 'Une erreur est survenue.';
  const who = e.subject === 'partner' ? 'Votre coéquipier' : 'Vous';
  return tmpl.replace('{who}', who);
}

export function TournamentDetailClient({ id }: { id: string }) {
  const { club } = useClub();
  const { th } = useTheme();
  const router = useRouter();
  const { token, ready } = useAuth();
  const isDesktop = useIsDesktop();

  const [t, setT] = useState<TournamentDetail | null>(null);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  // undefined = en cours de chargement ; null = pas membre de ce club ; sinon l'adhésion.
  const [membership, setMembership] = useState<MyClubMembership | null | undefined>(undefined);
  const [myReg, setMyReg] = useState<MyTournamentRegistration | null>(null);
  const [partner, setPartner] = useState<{ id: string; firstName: string; lastName: string } | null>(null);
  const [participants, setParticipants] = useState<TournamentParticipant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Horloge unique de la page : null au premier rendu (hydration-safe), puis tick chaque minute.
  const [now, setNow] = useState<Date | null>(null);
  // Étape de paiement Stripe en cours (non-null quand une inscription payante vient d'être créée).
  const [payStep, setPayStep] = useState<{ regId: string; mode: 'payment' | 'setup' } | null>(null);
  // Groupe de discussion post-clôture — n'existe (et donc n'apparaît) qu'après la clôture des inscriptions.
  const [groupChat, setGroupChat] = useState<GroupChatView | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Canal de contact du J/A — servi par une route AUTHENTIFIÉE, jamais par le payload public
  // (la fiche est indexable et reprise dans le calendrier national). `null` = rien à afficher
  // (non inscrit, hors fenêtre, canal inopérant) → la fiche retombe sur le contact du club.
  const [refContact, setRefContact] = useState<RefereeContact | null>(null);

  const [draw, setDraw] = useState<PublicTournamentDraw | null>(null);
  const [mine, setMine] = useState<MyTournamentDraw | null>(null);
  const [tab, setTab] = useState<PlayerTab>('accueil');

  const load = () => api.getTournament(id).then(setT).catch(() => setT(null));
  // Avec le jeton : quand le J/A cache les paires jusqu'au jour J, le serveur ne rend au lecteur
  // connecté que SA paire — et rien à un anonyme. D'où le rechargement à la connexion.
  const loadParticipants = () => api.getTournamentParticipants(id, token).then(setParticipants).catch(() => setParticipants([]));
  useEffect(() => { load(); }, [id]);
  useEffect(() => { loadParticipants(); }, [id, token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Le tableau public : 404 tant qu'il n'est pas lancé, et c'est l'état NORMAL d'une fiche
  // avant le jour J — l'échec ne pose donc aucune erreur, il retire simplement deux onglets.
  const loadDraw = useCallback(
    () => api.getTournamentDraw(id).then(setDraw).catch(() => setDraw(null)),
    [id],
  );
  useEffect(() => { void loadDraw(); }, [loadDraw]);
  // Pendant le tournoi, la page se rafraîchit toute seule : c'est ce qui rend le QR utile —
  // le joueur scanne une fois et regarde son terrain changer. `usePolling` se met en pause
  // quand l'onglet est masqué.
  usePolling(loadDraw, 15_000, draw?.drawStatus === 'RUNNING');

  // « Mon match » — route authentifiée, silencieuse : 403 si le lecteur n'a pas de binôme
  // confirmé, 404 si rien n'est lancé. Les deux veulent dire « rien à montrer », pas « panne ».
  const loadMine = useCallback(() => {
    if (!token) { setMine(null); return Promise.resolve(); }
    return api.getMyTournamentDraw(id, token).then(setMine).catch(() => setMine(null));
  }, [id, token]);
  // ⚠️ Par l'INSCRIPTION aussi, pas seulement par le tableau public : quand le J/A le garde caché,
  // `draw` reste nul — et l'inscrit doit quand même voir son terrain, son heure et son adversaire.
  const registered = myReg?.status === 'CONFIRMED';
  useEffect(() => { if (draw || registered) void loadMine(); else setMine(null); }, [draw, registered, loadMine]);
  usePolling(loadMine, 15_000, (draw ?? mine)?.drawStatus === 'RUNNING' && Boolean(mine));
  useEffect(() => {
    const tick = () => setNow(new Date());
    // 1er tick différé après le paint : pas de setState synchrone dans l'effet,
    // et la jauge du hero part bien de 0 avant sa transition.
    const t = setTimeout(tick, 0);
    const h = setInterval(tick, 60_000);
    return () => { clearTimeout(t); clearInterval(h); };
  }, []);
  useEffect(() => {
    if (!ready || !token) return;
    api.getMyProfile(token).then(setProfile).catch(() => {});
    api.getMyTournaments(token).then((rs) => setMyReg(rs.find((r) => r.tournament.id === id) ?? null)).catch(() => {});
    if (club) api.getMyClubMembership(club.slug, token).then(setMembership).catch(() => setMembership(null));
  }, [ready, token, id, club?.slug]);
  // Enrichissement SILENCIEUX : un échec n'est pas une erreur utilisateur (il signifie juste
  // « pas de canal à montrer »), il fait reprendre le contact du club. Ne jamais le router vers
  // `setError` — ça poserait un bandeau rouge sur une fiche parfaitement saine.
  useEffect(() => {
    if (!token || !myReg || !t?.referee?.contactable) { setRefContact(null); return; }
    let alive = true;
    api.getRefereeContact(id, token)
      .then((c) => { if (alive) setRefContact(c); })
      .catch(() => { if (alive) setRefContact(null); });
    return () => { alive = false; };
  }, [id, token, myReg?.id, t?.referee?.contactable]);
  // Groupe de discussion — réservé aux connectés, n'existe qu'après la clôture des inscriptions.
  useEffect(() => {
    if (!ready || !token || !club) { setGroupChat(null); return; }
    api.getTournamentGroupChat(club.slug, id, token).then(setGroupChat).catch(() => setGroupChat(null));
  }, [ready, token, id, club?.slug]);

  if (!t || !club) {
    return <div style={{ minHeight: '100vh', background: th.bg, color: th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>Chargement…</div>;
  }

  const closed = new Date(t.registrationDeadline) <= new Date();
  const full = t.maxTeams != null && t.confirmedCount >= t.maxTeams;
  // On attend que profil ET adhésion soient chargés. Si le joueur n'est pas membre (membership null),
  // on ne bloque pas ici : l'inscription renverra MEMBERSHIP_REQUIRED.
  const profileIncomplete =
    !!token && profile != null && membership !== undefined && membership !== null &&
    (!profile.phone || !profile.sex || !membership.membershipNo);

  const saveProfile = async (phone: string, sex: 'MALE' | 'FEMALE', license: string) => {
    if (!token || !club) return;
    setBusy(true); setError(null);
    try {
      const [p, m] = await Promise.all([
        api.updateMyProfile({ phone, sex }, token),
        api.updateMyClubMembership(club.slug, license, token),
      ]);
      setProfile(p);
      setMembership(m);
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  const reloadAfterRegistration = async () => {
    await load();
    loadParticipants();
    if (token) {
      const rs = await api.getMyTournaments(token);
      setMyReg(rs.find((r) => r.tournament.id === id) ?? null);
    }
  };

  const register = async () => {
    if (!token) { router.push('/login'); return; }
    // Le bouton reste cliquable sans coéquipier : désactivé, il ne disait pas pourquoi.
    if (!partner) { setError('Choisissez d\'abord votre coéquipier.'); return; }
    setBusy(true); setError(null);
    try {
      const res = await api.registerTournament(id, partner.id, token);
      setPartner(null);
      if (res.payment) {
        // Épreuve payante : ouvrir le parcours Stripe avant de rafraîchir l'affichage.
        setPayStep({ regId: res.registration.id, mode: res.payment.mode });
      } else {
        // Épreuve gratuite : flux habituel.
        await reloadAfterRegistration();
      }
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  const answerParticipation = async (answer: ParticipationAnswer) => {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await api.answerTournamentParticipation(id, answer, token);
      setMyReg((r) => (r ? { ...r, participationAnswer: answer } : r));
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  const changePartner = async () => {
    if (!token || !partner) return;
    setBusy(true); setError(null);
    try {
      await api.changeTournamentPartner(id, partner.id, token);
      setPartner(null);
      loadParticipants();
      const rs = await api.getMyTournaments(token);
      setMyReg(rs.find((r) => r.tournament.id === id) ?? null);
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await api.cancelTournamentRegistration(id, token);
      setMyReg(null);
      await load();
      loadParticipants();
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  // Contact du J/A : la porte (inscrit + politique) est re-vérifiée serveur ; la conversation
  // renvoyée porte le userId du J/A (révélé seulement contact autorisé) → openDm + brouillon.
  const contactReferee = async () => {
    if (!token || busy) return;
    setBusy(true); setError(null);
    try {
      const conv = await api.contactTournamentReferee(id, token);
      openDm(conv.other.userId, { isDesktop, navigate: (h) => router.push(h), draft: `Bonjour, à propos du tournoi ${t.name}…` });
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  };

  const primaryBtn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 11, padding: '12px 16px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, opacity: busy ? 0.6 : 1 };

  // Les deux derniers onglets n'apparaissent qu'une fois le tirage lancé : avant, la route
  // publique répond 404 et un onglet qui ouvre sur du vide se lit comme une panne.
  // Un match en cours allume le point vert de l'onglet Tableau et la pastille du bandeau.
  const liveLabel = draw?.drawStatus === 'RUNNING' ? (draw.matches.find(isLive)?.label ?? null) : null;
  // ⚠️ Paires cachées par le J/A (cf. `lib/tournament/detailsVisibility.ts`) : le serveur ne rend que la
  // paire du lecteur, donc le compteur de l'onglet vient de la fiche (`confirmedCount`), jamais
  // de la liste — sinon il annoncerait « 1 » sur un tournoi à quatorze binômes.
  const pairsHidden = t.pairsVisible === false;
  // Tiré mais pas lancé (mode « avant le tournoi ») : le tableau se montre, le classement non —
  // avant le premier match il serait vide.
  const launched = draw?.drawStatus === 'RUNNING' || draw?.drawStatus === 'COMPLETED';
  const tabs: { value: PlayerTab; label: string; count?: number; live?: boolean }[] = [
    { value: 'accueil', label: 'Accueil' },
    ...(draw ? [{ value: 'tableau' as PlayerTab, label: 'Tableau', live: liveLabel != null }] : []),
    ...(draw && launched ? [{ value: 'classement' as PlayerTab, label: 'Classement' }] : []),
  ];
  // Le tableau disparaît (réinitialisation par le J/A) pendant qu'on le regardait : on retombe
  // sur l'accueil plutôt que sur un onglet qui n'existe plus.
  const activeTab = tabs.some((x) => x.value === tab) ? tab : 'accueil';
  // La convocation s'efface devant « Votre match » dès que le tournoi est lancé : deux heures
  // différentes sur le même écran, et le joueur ne sait plus laquelle croire.
  const myTeam = participants?.find((p) => p.id === myReg?.id) ?? null;
  // ⚠️ Par `mine` AUSSI : tableau caché (« quand je le décide », « jamais »), `draw` reste nul.
  const started = launched || mine?.drawStatus === 'RUNNING' || mine?.drawStatus === 'COMPLETED';
  const convocation = myReg?.convocation && now && !started && t.status === 'PUBLISHED' ? (
    <ConvocationCard at={myReg.convocation} timezone={t.club.timezone} now={now}
      seed={myTeam?.seed ?? null} weight={myTeam?.seedWeight ?? null} />
  ) : null;
  const participation = myReg && registered && now && !started && t.status === 'PUBLISHED' && participationOpen({
    startTime: t.startTime, ask: myReg.tournament.askParticipation, answer: myReg.participationAnswer, now,
  }) ? (
    <ParticipationCard answer={myReg.participationAnswer ?? null} busy={busy} onAnswer={answerParticipation}
      partnerName={(profile?.id === myReg.partner.id ? myReg.captain : myReg.partner).firstName} />
  ) : null;
  const pairsCount = pairsHidden ? t.confirmedCount : participants?.filter((p) => p.status === 'CONFIRMED').length;
  const shareUrl = typeof window !== 'undefined' ? tournamentShareUrl(window.location.origin, t) : undefined;

  // Le groupe de discussion et le contact de repli du club : le RAIL de l'accueil. Une porte de
  // communication, pas une propriété de la liste des paires.
  // ⚠️ Le contact du club est un REPLI, jamais un second canal : il ne s'affiche que si le J/A
  // n'offre aucun moyen d'être joint (un seul point de contact par lecteur).
  const rail = (
    <>
      {groupChat && <GroupChatEntryButton view={groupChat} onOpen={() => setChatOpen(true)} />}
      {!refContact && t.contactInfo && (
        <div style={{ display: 'flex', gap: 8, fontFamily: th.fontUI, fontSize: 14.5, color: th.textMute, lineHeight: 1.55 }}>
          <Icon name="info" size={16} color={th.textMute} style={{ flexShrink: 0, marginTop: 2 }} />
          <span><b style={{ color: th.text }}>Contact</b> · <span style={{ whiteSpace: 'pre-wrap' }}>{t.contactInfo}</span></span>
        </div>
      )}
    </>
  );

  // Le bloc d'inscription — toute la logique (connexion, paiement, coéquipier, carte « déjà
  // inscrit », inscriptions closes) reste ici ; l'accueil ne fait que le placer.
  const registration = (
    <div className="tp-panel tp-registration">
      {!myReg && !closed && !payStep && <h2 className="tp-registration-title">Votre inscription</h2>}
      {error && <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{error}</div>}

      {/* Non connecté — inutile d'inviter à se connecter si plus personne ne peut s'inscrire. */}
      {ready && !token && !closed && (
        <button onClick={() => router.push('/login')} style={primaryBtn}>Se connecter pour s&apos;inscrire</button>
      )}

      {/* Déjà inscrit */}
      {token && myReg && (
        <MyRegistrationCard
          myReg={myReg} myTeam={participants?.find((p) => p.id === myReg.id) ?? null}
          profileId={profile?.id} closed={closed} busy={busy}
          waitlistPos={participants ? waitlistPosition(participants, myReg.id) : null}
          slug={club.slug} token={token}
          partner={partner} onSelectPartner={setPartner} onClearPartner={() => setPartner(null)}
          onChangePartner={changePartner} onCancel={cancel}
        />
      )}

      {/* Le rang part avec l'inscription : autant le trouver, ou le demander, avant de s'inscrire. */}
      {token && !closed && !payStep && t.clubSport?.sport.key === 'padel' && profile?.sex && (
        <MyFftRanking token={token} hideConfirmed />
      )}

      {/* Étape Stripe — paiement d'une inscription payante ou enregistrement carte (liste d'attente) */}
      {payStep && (
        <div>
          {payStep.mode === 'setup' && (
            <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, marginBottom: 12, lineHeight: 1.5 }}>
              Votre carte sera débitée seulement si une place se libère.
            </div>
          )}
          <CgvGate>
            <StripePaymentStep
              type={payStep.mode}
              amountLabel={`${Number(t.entryFee ?? 0)} €`}
              createIntent={async () => {
                const r = await api.createRegistrationIntent('tournaments', id, payStep.regId, token!);
                return { clientSecret: r.clientSecret, stripeAccountId: r.stripeAccountId, customerSessionClientSecret: r.customerSessionClientSecret ?? null, platformFeeCents: r.platformFeeCents, totalCents: r.totalCents };
              }}
              confirm={payStep.mode === 'payment'
                ? async (ids) => { await api.confirmRegistrationPayment('tournaments', id, payStep.regId, ids.stripePaymentIntentId ?? '', token!); }
                : async () => {}}
              onSuccess={async () => {
                setPayStep(null);
                await reloadAfterRegistration();
              }}
              onCancel={() => setPayStep(null)}
            />
          </CgvGate>
        </div>
      )}

      {/* Pas encore inscrit, inscriptions ouvertes */}
      {token && !myReg && !closed && !payStep && (
        <div>
          {profileIncomplete && (
            <ProfileCompletion busy={busy} initialPhone={profile?.phone ?? ''} initialSex={profile?.sex ?? ''} initialLicense={membership?.membershipNo ?? ''} onSave={saveProfile} />
          )}
          {full && <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, marginBottom: 10, lineHeight: 1.5 }}>Tournoi complet : votre binôme sera placé en liste d&apos;attente.</div>}
          <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, marginBottom: 10, lineHeight: 1.5 }}>
            Votre coéquipier doit être membre du club et avoir renseigné téléphone, licence et sexe.
          </div>
          <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text, marginBottom: 6 }}>Coéquipier</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <PartnerField slug={club.slug} token={token} selected={partner} onSelect={(p) => { setPartner(p); setError(null); }} onClear={() => setPartner(null)} disabled={busy}
              excludeIds={profile ? [profile.id] : []} />
            <button onClick={register} disabled={busy || profileIncomplete} style={primaryBtn}>{busy ? '…' : "S'inscrire"}</button>
          </div>
          {profileIncomplete && <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, marginTop: 8 }}>Complétez votre profil ci-dessus pour pouvoir vous inscrire.</div>}
        </div>
      )}

      {closed && !myReg && (
        <div className="tp-closed">
          <span className="tp-closed-icon" aria-hidden="true"><Icon name="lock" size={20} /></span>
          <div className="tp-closed-copy">
            <span className="tp-closed-label">DATE LIMITE DÉPASSÉE</span>
            <h2>Inscriptions closes</h2>
            <p>La date limite d&apos;inscription à ce tournoi est dépassée.</p>
          </div>
        </div>
      )}
    </div>
  );

  const pairs = (
    <section aria-label="Paires inscrites" className="tp-panel tp-pairs">
      <div className="tp-pairs-heading">
        <span className="tp-status-icon" aria-hidden="true"><Icon name="users" size={20} /></span>
        <h2>Paires inscrites{pairsCount != null ? ` · ${pairsCount}` : ''}</h2>
      </div>
      {pairsHidden ? (
        <>
          <p className="tp-pairs-note">
            {t.pairsVisibility === 'NEVER'
              ? 'Le juge-arbitre ne publie pas la liste des paires.'
              : t.pairsVisibility === 'MANUAL'
                ? 'Le juge-arbitre n’a pas encore publié la liste des paires.'
                : 'Le juge-arbitre publiera la liste des paires le jour du tournoi.'}
          </p>
          {participants != null && participants.length > 0 && (
            <div style={{ paddingTop: 16 }}>
              <PairsTab participants={participants} myRegId={myReg?.id} />
            </div>
          )}
        </>
      ) : (!closed || (participants != null && participants.length > 0)) ? (
        <PairsTab participants={participants} myRegId={myReg?.id} />
      ) : (
        <div className="tp-empty-pairs">
          <span className="tp-status-icon" aria-hidden="true"><Icon name="users" size={20} /></span>
          <p className="tp-pairs-note">Aucun binôme ne s’est inscrit à ce tournoi.</p>
        </div>
      )}
    </section>
  );

  return (
    <TournoiPaletteProvider palette={t.palette}>
      {/* Habillage de la fiche publique, sans modifier les parcours ni le thème du tableau. */}
      <PlayerPage nav={<ClubNav club={club} />}>
        {/* Retour à la liste des tournois. */}
        <div className="tp-toolbar">
          <button onClick={() => router.push('/tournois')} className="tp-back">
            <Icon name="chevL" size={16} />Tous les tournois
          </button>
        </div>

        {/* AVANT la fiche : sur téléphone, dessous, l'heure du joueur tombait hors de l'écran. */}
        {participation && <div style={{ marginBottom: 16 }}>{participation}</div>}
        {convocation && <div style={{ marginBottom: 16 }}>{convocation}</div>}

        <TournamentHero t={t} now={now} multiSport={clubIsMultiSport(club)} live={liveLabel}
          contact={refContact}
          onContactReferee={token && t.referee?.contactable && myReg ? contactReferee : undefined} />

        {/* Les onglets restent à portée sous la navigation du club. */}
        {/* Un seul onglet (pas encore de tableau) = pas de barre : un onglet seul ne mène nulle part. */}
        {tabs.length > 1 && (
          <div className="tp-tabs">
            <TournamentTabs variant="page" ariaLabel="Sections du tournoi" value={activeTab} onChange={setTab} options={tabs} />
          </div>
        )}

        {activeTab === 'accueil' && (
          <HomeTab t={t} mine={mine} draw={draw} now={now} registration={registration} pairs={pairs} rail={rail}
            shareUrl={shareUrl} shareText={tournamentShareText(t, t.club.name, t.club.timezone)} onSeeDraw={() => setTab('tableau')} />
        )}

        {activeTab === 'tableau' && draw && <DrawTab draw={draw} mine={mine} now={now} />}

        {activeTab === 'classement' && draw && (
          <RankingTab ranking={draw.ranking} drawStatus={draw.drawStatus} myRank={mine?.rank ?? null} />
        )}
      </PlayerPage>

      {chatOpen && groupChat && groupChat.exists && token && (
        <GroupChatSheet kind="tournament" slug={club.slug} objectId={id} token={token} viewerUserId={profile?.id ?? ''}
          onClose={() => setChatOpen(false)} />
      )}
    </TournoiPaletteProvider>
  );
}
