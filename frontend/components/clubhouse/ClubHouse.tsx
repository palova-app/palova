'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ClubDetail, Announcement, Sponsor, Tournament, ClubEvent, OpenMatch, ClubPresentation, PublicOffers, PlayingSide } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { kiosqueSlides, resolveSections, hiddenSectionKeys } from '@/lib/club/clubhouse';
import { AgendaListItem, buildAgendaList, agendaItemClubSlug } from '@/lib/agenda/calendar';
import { mergeAgenda } from '@/lib/events/events';
import { AnnouncementKiosk } from '@/components/clubhouse/AnnouncementKiosk';
import { SectionHeader } from '@/components/clubhouse/SectionHeader';
import { TournamentsAlaUne } from '@/components/clubhouse/TournamentsAlaUne';
import { MyReservationsCard } from '@/components/clubhouse/MyReservationsCard';
import { clubIsMultiSport } from '@/lib/booking/sportBadge';
import { clubHasPadel, clubOpenMatchSports } from '@/lib/booking/sport';
import { OpenMatchesShowcase } from '@/components/clubhouse/OpenMatchesShowcase';
import { OffersShowcase } from '@/components/clubhouse/OffersShowcase';
import { RankCourt } from '@/components/playerRank/RankCourt';
import { ClubShowcase } from '@/components/clubhouse/ClubShowcase';
import { showShowcase } from '@/lib/club/clubShowcase';
import { SponsorFlipDeck } from '@/components/clubhouse/SponsorFlipDeck';
import { AuthPromptDialog } from '@/components/match/AuthPromptDialog';
import { ResultsToRecord } from '@/components/match/ResultsToRecord';
import { ResultsToConfirm } from '@/components/match/ResultsToConfirm';
import { clubStripeActive } from '@/lib/caisse/payments';

// Page « Club-house » : kiosque « À la une » (les annonces du club), vitrine du club
// (présentation, offres, parties ouvertes), rivière de partenaires. L'ordre
// des sections s'adapte au visiteur (découverte d'abord) ou au membre (action d'abord).
// Chaque bloc charge en indépendance et se masque en silence si vide ou en erreur.
export function ClubHouse({ club }: { club: ClubDetail }) {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const router = useRouter();
  const [ann, setAnn] = useState<Announcement[]>([]);
  const [spons, setSpons] = useState<Sponsor[]>([]);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [next, setNext] = useState<AgendaListItem[]>([]);
  const [openMatches, setOpenMatches] = useState<OpenMatch[]>([]);
  const [myLevel, setMyLevel] = useState<number | null>(null);
  const [viewerSide, setViewerSide] = useState<PlayingSide | null>(null);
  const [isMember, setIsMember] = useState(false);
  const [presentation, setPresentation] = useState<ClubPresentation | null>(null);
  const [offers, setOffers] = useState<PublicOffers | null>(null);
  const [authPrompt, setAuthPrompt] = useState(false);
  // Horloge des countdowns : null au premier rendu (hydration-safe), puis tick chaque minute.
  const [clock, setClock] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setClock(new Date());
    const t = setTimeout(tick, 0);
    const h = setInterval(tick, 60_000);
    return () => { clearTimeout(t); clearInterval(h); };
  }, []);

  // Sections masquées par la config admin : leurs fetchs sont sautés (les annonces
  // restent inconditionnelles — le kiosque « À la une » en dépend).
  const hidden = useMemo(() => hiddenSectionKeys(club.clubHouseSections), [club.clubHouseSections]);
  // Le club classe-t-il ses joueurs ? Éteint : plus de porte vers le classement, plus de
  // relance de résultat, plus d'avertissement de fourchette au moment de rejoindre.
  const levelEnabled = club.levelSystemEnabled !== false;
  // Capacité Stripe DU club-house — même calcul que ClubReserve.tsx pour BookingModal. Passée à
  // OpenMatchesShowcase (mono-club : le club-house est TOUJOURS celui de la carte) pour que la
  // confirmation « rejoindre » propose « Payer maintenant » quand ce club l'accepte.
  const stripeActive = clubStripeActive(club);

  // Même moteur que Mon agenda (buildAgendaList), simplement cloisonné au club courant et capé :
  // les tournois/events/cours du joueur et les parties qu'il a rejointes y figurent enfin.
  // Les 3 sources annexes sont best-effort (une seule est indispensable) et ne sont chargées
  // que si la section « reservations » est visible.
  const loadNext = useCallback(async () => {
    if (!token) { setNext([]); return; }
    try {
      const [rs, regs, evts, lessons] = await Promise.all([
        api.getMyReservations(token),
        api.getMyTournaments(token).catch(() => []),
        api.getMyEvents(token).catch(() => []),
        api.getMyLessons(token).catch(() => []),
      ]);
      const mine = buildAgendaList(rs, regs, evts, lessons, new Date())
        .filter((i) => !i.past && agendaItemClubSlug(i) === club.slug);
      setNext(mine.slice(0, 3));
    } catch { /* silencieux */ }
  }, [token, club.slug]);

  useEffect(() => { api.getClubAnnouncements(club.slug).then(setAnn).catch(() => setAnn([])); }, [club.slug]);
  useEffect(() => {
    if (hidden.has('sponsors')) return;
    api.getClubSponsors(club.slug).then(setSpons).catch(() => setSpons([]));
  }, [club.slug, hidden]);
  useEffect(() => {
    if (hidden.has('events')) return;
    api.getClubTournaments(club.slug).then(setTournaments).catch(() => setTournaments([]));
  }, [club.slug, hidden]);
  useEffect(() => {
    if (hidden.has('events')) return;
    api.getClubEvents(club.slug).then(setEvents).catch(() => setEvents([]));
  }, [club.slug, hidden]);
  useEffect(() => {
    if (hidden.has('clubCard')) return;
    api.getClubPresentation(club.slug).then(setPresentation).catch(() => setPresentation(null));
  }, [club.slug, hidden]);
  useEffect(() => {
    if (hidden.has('offers')) return;
    api.getClubOffers(club.slug).then(setOffers).catch(() => setOffers(null));
  }, [club.slug, hidden]);
  useEffect(() => { if (ready && token && !hidden.has('reservations')) loadNext(); }, [ready, token, loadNext, hidden]);
  // Parties ouvertes visibles de tous : token facultatif (flags viewer à false en anonyme).
  useEffect(() => {
    if (!ready || hidden.has('matches')) return;
    api.getOpenMatches(club.slug, token ?? undefined).then(setOpenMatches).catch(() => setOpenMatches([]));
  }, [club.slug, token, ready, hidden]);
  // Niveau du viewer : nécessaire uniquement pour rejoindre depuis le mini-terrain de
  // « Ça joue bientôt » (avertissement fourchette de niveau).
  // Club sans classement : `myLevel` reste null, donc `useRailJoin` n'a plus de quoi calculer
  // son avertissement « hors de ta fourchette » — les bornes survivent pourtant en base
  // (leur écriture est gatée sur le sport, pas sur le réglage).
  useEffect(() => {
    if (!token || hidden.has('matches') || !levelEnabled) { setMyLevel(null); return; }
    api.getMyRating(token, 'padel').then((r) => setMyLevel(r?.level ?? null)).catch(() => setMyLevel(null));
  }, [token, hidden, levelEnabled]);
  // Côté déclaré : indépendant du système de niveau (le mini-terrain, lui, reste utile même
  // club sans classement — la mention de côté n'a pas besoin d'un niveau pour exister... mais
  // la phrase d'équilibre entière, elle, en a besoin : sans myLevel, MatchBalanceHint rend
  // toujours null. On fetch quand même dès qu'on a un token, sans dépendre de levelEnabled.
  useEffect(() => {
    if (!token || hidden.has('matches')) { setViewerSide(null); return; }
    api.getMyProfile(token).then((p) => setViewerSide(p.playingSide)).catch(() => setViewerSide(null));
  }, [token, hidden]);
  // Adhésion du viewer : sert au mini-terrain (mention d'adhésion silencieuse) ET à l'achat
  // d'une offre (OffersShowcase) — indépendant de la visibilité de « Ça joue bientôt », sinon
  // un club qui masque cette section afficherait à tort « vous rejoignez ce club » à un membre
  // réel qui achète une offre (le club-house est public, un connecté peut le parcourir sans
  // être membre de CE club, d'où le calcul malgré tout).
  useEffect(() => {
    if (!token) { setIsMember(false); return; }
    api.getMyMemberships(token).then((ms) => setIsMember(ms.some((m) => m.slug === club.slug && m.status === 'ACTIVE'))).catch(() => setIsMember(false));
  }, [token, club.slug]);

  const now = new Date();
  // Kiosque « À la une » : toutes les annonces actives (avec ou sans image), dans l'ordre
  // manuel choisi par l'admin (page Annonces) — « épinglée » n'est plus qu'un badge.
  const slides = kiosqueSlides(ann, now);
  const nextEvents = mergeAgenda(tournaments, events, [], now).slice(0, 8);
  const upcomingMatches = openMatches.filter((m) => new Date(m.startTime) > now);
  const showClubCard = showShowcase(presentation);
  const showOffers = !!offers && (offers.plans.length > 0 || offers.packages.length > 0);

  // Config admin (Club.clubHouseSections) : un seul ordre pour tous ; null → ordre adaptatif.
  const { order } = resolveSections(club.clubHouseSections, !!token);
  // Les annonces sont fetchées inconditionnellement : si la section kiosque est masquée elles
  // ne s'affichent nulle part et ne doivent donc pas empêcher l'état vide (sinon page blanche).
  const kioskVisible = order.includes('kiosk');

  // La porte vers le classement est un vrai contenu : une page qui la porte n'est pas « vide »,
  // sinon « Pas d'informations pour le moment » s'afficherait juste sous elle. (Contrairement
  // aux fetchs, elle n'a pas de liste à peser : sa visibilité seule décide.)
  const showRanking = levelEnabled && clubHasPadel(club) && !!token && !hidden.has('ranking');

  // Le terrain : mon niveau (porte vers /classement) et mon rang FFT. Juste sous la première
  // section, pour rester visible sans passer devant les annonces. ⚠️ `ranking` masquée par le
  // club éteint le côté « niveau » ; sa POSITION, elle, ne joue plus (les deux classements se
  // lisent ensemble). Le rang FFT appartient au joueur : le club ne le masque pas.
  const myPadel = token && clubHasPadel(club)
    ? <RankCourt key="my-padel" token={token} club={club} level={showRanking} style={{ padding: '18px 20px 0' }} />
    : null;

  const empty = (!kioskVisible || slides.length === 0) && nextEvents.length === 0 && spons.length === 0
    && next.length === 0 && upcomingMatches.length === 0 && !showClubCard && !showOffers
    && !showRanking;

  const wrap = (key: string, node: React.ReactNode) => node && <div key={key} style={{ padding: '30px 20px 0' }}>{node}</div>;

  const sections: Record<string, React.ReactNode> = {
    // Kiosque « À la une » : rendu dès que la section est visible — il porte lui-même son
    // repli (« brume bleue ») quand il n'y a aucune annonce, et gère son propre bord.
    kiosk: <AnnouncementKiosk key="kiosk" clubName={club.name} slides={slides} now={clock} intervalSeconds={club.clubHouseKioskSeconds} />,
    clubCard: showClubCard && presentation && (
      <div>
        <SectionHeader title="Le club" action={{ label: 'Découvrir →', href: '/club' }} />
        <ClubShowcase presentation={presentation} club={club} now={clock} />
      </div>
    ),
    // « Prochains events » (tournois + animations à venir) et « Vos réservations » sont deux
    // sections indépendantes depuis leur scission (2026-07-28) : réordonnables et masquables
    // séparément dans l'éditeur admin (ex-clé unique `agenda`).
    events: nextEvents.length > 0 && (
      <TournamentsAlaUne items={nextEvents} timezone={club.timezone} now={clock} multiSport={clubIsMultiSport(club)} />
    ),
    reservations: next.length > 0 && <MyReservationsCard items={next} />,
    // ⚠️ La liste COMPLÈTE : la coupe à 6 se fait dans la section, APRÈS le filtrage par les
    // critères du joueur. Couper ici filtrerait une liste déjà tronquée (spec 2026-09-05).
    // ⚠️ `levelEnabled` reçoit la MÊME condition que /parties (réglage du club ET sport noté) :
    // les deux surfaces doivent juger « le critère Niveau s'applique-t-il ? » à l'identique.
    matches: upcomingMatches.length > 0 && (
      <OpenMatchesShowcase matches={upcomingMatches} timezone={club.timezone}
        club={{ slug: club.slug, name: club.name, stripeActive, requireOnlinePayment: club.requireOnlinePayment }}
        token={token} myLevel={myLevel} isMember={isMember} viewerSide={viewerSide}
        levelEnabled={levelEnabled && clubHasPadel(club)} sportOptions={clubOpenMatchSports(club)}
        offPeakHours={club.offPeakHours ?? null} now={clock} alertHours={club.alertHours} />
    ),
    offers: showOffers && offers && (
      <OffersShowcase
        offers={offers}
        token={token}
        isMember={isMember}
        onAuthPrompt={() => setAuthPrompt(true)}
        onPurchased={() => { /* offres toujours affichées : rien à rafraîchir ici */ }}
      />
    ),
    // `ranking` n'a pas de bloc à elle : c'est le côté « niveau » du terrain (`myPadel`).
    // SponsorFlipDeck gère déjà son propre padding de bord (contrairement aux autres sections,
    // wrappées par `wrap()`) — rendu tel quel dans la boucle, jamais passé à `wrap()`.
    sponsors: spons.length > 0 && <SponsorFlipDeck key="sponsors" sponsors={spons} now={clock} />,
  };

  return (
    <>
      {/* Invite d'action (rare : membre connecté avec un résultat en attente). Depuis que le
          kiosque est une section repositionnable, cette bannière passe AU-DESSUS de lui —
          choix produit assumé (une invite d'action se voit mieux en tête). Ne pas « corriger »
          vers l'ancien ordre (kiosque puis bannière). */}
      {/* ⚠️ « À confirmer » n'est PAS gaté sur le classement : un club qui le coupe laisse des
          matchs déjà saisis en attente, que le cron validera d'office sous 72 h. Le résultat
          appartient au joueur (PlayerRating n'a pas de clubId), lui masquer l'écran
          appliquerait un score qu'il n'a jamais pu contester. Le bloc rend `null` quand la
          liste est vide : il s'efface donc tout seul en ≤ 72 h.
          « À saisir », lui, reste gaté — créer un match neuf est refusé côté serveur. */}
      <ResultsToConfirm token={token} clubSlug={club.slug} />
      {levelEnabled && <ResultsToRecord token={token} clubSlug={club.slug} />}

      {/* Kiosque et partenaires portent leur propre bord → jamais passés à wrap().
          Le kiosque n'a besoin d'un espacement que s'il n'est plus en tête de page. */}
      {order.map((k, i) => {
        const node = k === 'sponsors' ? sections[k]
          : k === 'kiosk' ? <div key="kiosk" style={i > 0 ? { paddingTop: 30 } : undefined}>{sections[k]}</div>
            : wrap(k, sections[k]);
        return i === 0 ? [node, myPadel] : node;
      })}
      {order.length === 0 && myPadel}

      {empty && (
        <div style={{ padding: '40px 20px', textAlign: 'center', fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>
          Pas d&apos;informations pour le moment.
        </div>
      )}

      {authPrompt && (
        <AuthPromptDialog
          // Seule la vitrine des offres déclenche cette invite ici (« Ça joue bientôt » porte
          // la sienne) : le libellé parle donc d'offre, pas de partie.
          title="Souscrire une offre"
          message="Créez un compte (ou connectez-vous) pour souscrire cette offre."
          detail={club.name}
          onRegister={() => router.push('/register?next=/')}
          onLogin={() => router.push('/login?next=/')}
          onClose={() => setAuthPrompt(false)}
        />
      )}
    </>
  );
}
