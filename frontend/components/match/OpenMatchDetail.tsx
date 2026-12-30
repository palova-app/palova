'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, OpenMatch, PlayingSide } from '@/lib/api';
import { useClub } from '@/lib/club/ClubProvider';
import { DoorCode } from '@/components/reservations/DoorCode';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { useAuth } from '@/lib/hooks/useAuth';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { Icon } from '@/components/ui/Icon';
import { clubHasOpenMatchSport, clubOpenMatchSports } from '@/lib/booking/sport';
import { sportHasLevels } from '@/lib/level/level';
import { rangeLabel } from '@/lib/level/levelMatch';
import { OpenMatchCard } from '@/components/match/OpenMatchCard';
import { OpenMatchModals } from '@/components/match/OpenMatchModals';
import { useOpenMatchActions } from '@/components/match/useOpenMatchActions';
import { ShareActions } from '@/components/tournament/ShareActions';
import { matchShareUrl, matchShareText } from '@/lib/match/matchShare';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';

// /parties/[id] — vue détaillée d'une partie ouverte (cible d'un lien partagé).
export function OpenMatchDetail({ matchId }: { matchId: string }) {
  const { club, loading } = useClub();
  // Via le hook : ce composant lit `useClub()` en direct, donc son premier rendu a lieu avant
  // que le club soit là — les niveaux de la carte clignotaient.
  const levelEnabled = useLevelSystemEnabled();
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const router = useRouter();
  // Même grille que /parties (2 colonnes dès 700px) : seule sur sa page, la carte garde
  // la largeur qu'elle aurait à côté d'une autre — pleine largeur, le mini-terrain s'étire
  // pour rien. Garder le breakpoint synchro avec OpenMatches.tsx.
  const isDesktop = useIsDesktop(700);

  const [match, setMatch] = useState<OpenMatch | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notfound'>('loading');
  const [myLevel, setMyLevel] = useState<number | null>(null);
  const [viewerUserId, setViewerUserId] = useState('');
  const [viewerSide, setViewerSide] = useState<PlayingSide | null>(null);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [isMember, setIsMember] = useState(false);

  // ⚠️ Le MÊME garde que /parties, jamais `clubHasPadel` : sans lui, l'affiche partagée d'une
  // partie de tennis (spec 2026-08-18) renverrait son destinataire à l'accueil du club.
  const noMatches = !!club && !clubHasOpenMatchSport(club);
  useEffect(() => { if (noMatches) router.replace('/'); }, [noMatches, router]);

  const reload = useCallback(async () => {
    if (!club) return;
    try { setMatch(await api.getOpenMatch(club.slug, matchId, token ?? undefined)); setStatus('ready'); }
    catch { setStatus('notfound'); }
  }, [club, matchId, token]);

  useEffect(() => { if (ready && club) reload(); }, [ready, club, reload]);

  // Club sans classement : `myLevel` reste null → `useOpenMatchActions` ne peut plus lever son
  // avertissement « hors de ta fourchette » (inRange(null) = true), et aucun appel inutile.
  useEffect(() => {
    if (!token || !levelEnabled) { setMyLevel(null); return; }
    api.getMyRating(token, 'padel').then((r) => setMyLevel(r?.level ?? null)).catch(() => {});
  }, [token, levelEnabled]);
  useEffect(() => {
    if (!token) return;
    api.getMyProfile(token).then((p) => { setViewerUserId(p.id); setViewerSide(p.playingSide); }).catch(() => {});
  }, [token]);
  // membershipChecked : distingue "pas encore su" (défaut isMember=false, avant résolution) de
  // "vérifié, non-membre" — sans lui, ouvrir automatiquement le chat (bouton ⤢) court-circuite
  // la garde d'openChat AVANT que la vraie adhésion soit connue et déclenche à tort la
  // confirmation « Ouvrir cette discussion ? » pour un membre actif.
  const [membershipChecked, setMembershipChecked] = useState(false);
  useEffect(() => {
    if (!token || !club) { setIsMember(false); setMembershipChecked(true); return; }
    api.getMyMemberships(token)
      .then((ms) => setIsMember(ms.some((m) => m.slug === club.slug && m.status === 'ACTIVE')))
      .catch(() => setIsMember(false))
      .finally(() => setMembershipChecked(true));
  }, [token, club]);
  useEffect(() => { if (token) api.listFollowing(token).then((fs) => setFriendIds(new Set(fs.map((f) => f.id)))).catch(() => {}); }, [token]);

  const a = useOpenMatchActions({ club: club!, token, myLevel, isMember, reload });

  // Cible du bouton ⤢ « Agrandir » d'OpenMatchChatSheet : ouvre directement le chat de cette
  // partie une fois chargée. Ref (pas un état) pour ne rouvrir qu'une fois — fermer la feuille
  // ensuite ne doit pas la faire reboucler au prochain rendu.
  const chatAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (chatAutoOpenedRef.current || status !== 'ready' || !match || !membershipChecked) return;
    if (new URLSearchParams(window.location.search).get('chat') !== '1') return;
    chatAutoOpenedRef.current = true;
    a.openChat(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, match, membershipChecked]);

  if (loading || !club) return <div style={{ minHeight: '100vh', background: th.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>;
  if (noMatches) return <div style={{ minHeight: '100vh', background: th.bg }} />;

  // ⚠️ Gate PAR PARTIE, comme `renderCard` de /parties : le réglage du club ne suffit pas —
  // dans un club MIXTE il est vrai, et une partie de TENNIS afficherait une fourchette de
  // niveau padel, « Classée » et « saisir le résultat ». Le mur s'étant ouvert aux clubs sans
  // padel (2026-08-23), cette page est désormais atteignable au tennis.
  const levelForThisSport = levelEnabled && sportHasLevels(match?.sport?.key);

  const back = (
    <Link href="/parties" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 14, color: th.textMute, textDecoration: 'none', padding: '16px 20px 0' }}>
      <Icon name="chevL" size={16} color={th.textMute} /> Parties
    </Link>
  );

  return (
    <Screen>
      <div style={{ paddingBottom: 40 }}>
        <ClubNav club={club} />
        {back}
        {status === 'loading' && (
          <div style={{ padding: '40px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
        )}
        {status === 'notfound' && (
          <div style={{ padding: '40px 20px', textAlign: 'center', fontFamily: th.fontUI, color: th.textMute }}>
            Cette partie n&apos;existe plus.
          </div>
        )}
        {status === 'ready' && match && (
          <>
            {/* L'AFFICHE A ÉTÉ RETIRÉE DE LA PAGE le 2026-08-22 (décision d'Emil) : l'image
                générée occupait ~470 px en tête, repoussait la carte de la partie sous le pli, et
                n'apprenait rien à qui arrive de la liste /parties plutôt que d'un lien partagé.
                Elle garde son SEUL emploi : l'aperçu des liens (`generateMetadata` → `card.png`).
                ⚠️ Le bouton plein « Rejoindre · prix » ajouté le 18/08 pour ce cas a été RETIRÉ
                le 2026-09-09 (décision d'Emil) : le mini-terrain (plus bas) reste le seul chemin
                pour rejoindre. */}
            <ShareActions
              uidPrefix="match"
              // Partie déjà jouée : le lien se partage encore (on raconte sa partie), mais
              // l'ajouter à son agenda n'a plus de sens.
              hideCalendar={new Date(match.endTime).getTime() <= Date.now()}
              shareUrl={typeof window !== 'undefined' ? matchShareUrl(window.location.origin, match) : undefined}
              shareText={matchShareText(match, club.name, club.timezone)}
              item={{
                id: match.id,
                name: `Partie ouverte · ${match.resourceName}`,
                description: [
                  new Date(match.endTime).getTime() <= Date.now()
                    ? 'Partie terminée'
                    : match.full ? 'Complet' : `${match.spotsLeft} place${match.spotsLeft > 1 ? 's' : ''}`,
                  // La carte est gatée deux lignes plus bas ; son texte de partage doit l'être aussi.
                  levelForThisSport && (match.targetLevelMin != null || match.targetLevelMax != null)
                    ? rangeLabel(match.targetLevelMin ?? null, match.targetLevelMax ?? null) : null,
                  club.name,
                ].filter(Boolean).join(' · '),
                startTime: match.startTime,
                endTime: match.endTime,
                club: { name: club.name },
              }}
            />
            {match.full && !match.viewerIsParticipant && (
              <div style={{ margin: '16px 20px' }}>
                <Link href={'/me/demandes?match=' + encodeURIComponent(match.id) + '&start=' + encodeURIComponent(match.startTime) + '&end=' + encodeURIComponent(match.endTime) + '&sport=' + encodeURIComponent(match.sport?.key ?? 'padel')}
                  style={{ display: 'block', padding: '13px 16px', borderRadius: 12, border: '1px solid ' + th.line, color: th.accentInk, textAlign: 'center', fontSize: 14, fontWeight: 650, textDecoration: 'none' }}>
                  Rejoindre la liste d’attente
                </Link>
              </div>
            )}
            {a.error && (
              <div style={{ ...dangerBanner(th), margin: '14px 20px 0' }}>{a.error}</div>
            )}
            {token && match.access && (
              <DoorCode reservationId={match.id} token={token} timezone={club.timezone} initial={match.access} style={{ margin: '14px 20px 0' }} />
            )}
            <div data-match-grid style={{ padding: '14px 20px 0', display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 12, alignItems: 'start' }}>
              <OpenMatchCard
                match={match} friendIds={friendIds} timezone={club.timezone} slug={club.slug} token={token ?? ''} clubName={club.name}
                busy={a.busyId === match.id} addingOpen={a.addingId === match.id}
                onJoin={a.join} onLeave={a.leave} onRemovePlayer={a.removePlayer} onSetTeams={a.setTeams} onSwitchSide={a.switchSide}
                onAddPlayer={a.addPlayerToTeam} onReplacePlayer={a.replacePlayer}
                onToggleAdd={a.onToggleAdd} onCancelAdd={a.onCancelAdd}
                onRecordResult={(mm) => a.setRecordingFor(mm)} canRecordResult={levelForThisSport}
                levelSystemEnabled={levelForThisSport}
                onOpenChat={a.openChat}
                showSport={clubOpenMatchSports(club).length > 1} isAnonymous={!token} onAuthPrompt={a.setAuthPrompt}
                viewerUserId={viewerUserId || undefined} myLevel={myLevel} viewerSide={viewerSide}
              />
            </div>
          </>
        )}
      </div>
      <OpenMatchModals club={club} token={token} viewerUserId={viewerUserId} actions={a} reload={reload} authNextPath={`/parties/${matchId}`} />
    </Screen>
  );
}
