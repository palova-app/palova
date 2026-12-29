'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { usePlayerCard } from '@/lib/hooks/usePlayerCard';
import { playerLabel } from '@/lib/names';
import { useAuth } from '@/lib/hooks/useAuth';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { openDm } from '@/lib/chat/messages';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Screen } from '@/components/ui/Screen';
import { BackButton, ThemeToggle } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { LevelBadge } from '@/components/player/LevelBadge';
import { PlayerStatsBilan } from '@/components/player/PlayerStatsBilan';
import { PlayerMatchHistoryList } from '@/components/player/PlayerMatchHistoryList';
import { PlayerTogether } from '@/components/player/PlayerTogether';
import { PlayerPeers } from '@/components/player/PlayerPeers';
import { LevelCurve } from '@/components/player/LevelCurve';
import { playingSideAndHandLabel } from '@/lib/playingSide';
import { statsClosedSentence } from '@/lib/level/playerStats';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { FftRankingBadge } from '@/components/fftRanking/FftRankingBadge';

export function PlayerProfileClient({ userId }: { userId: string }) {
  const router = useRouter();
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const isDesktop = useIsDesktop();
  const [requesting, setRequesting] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  // Chargement, pagination et recherche vivent dans le hook partagé avec « Mon profil ›
  // Niveau » : les deux écrans rendent la même fiche, ils ne doivent pas la charger
  // différemment.
  const { profile, loading, error, loadingMore, search, onSearch, onLoadMore } = usePlayerCard(userId, token);

  useEffect(() => { if (ready && !token) router.replace('/login'); }, [ready, token, router]);

  const requestStats = async () => {
    if (!token) return;
    setRequesting(true);
    try { await api.requestPlayerStats(userId, token); setRequestSent(true); }
    finally { setRequesting(false); }
  };

  if (!ready || !token) return null;

  const card = { ...cardStyle(th), padding: '18px 20px', display: 'flex', flexDirection: 'column' as const, gap: 12, marginBottom: 14 };
  const sideAndHand = profile ? playingSideAndHandLabel(profile.header.playingSide, profile.header.dominantHand) : null;
  const metaFacts: string[] = profile
    ? [
        sideAndHand,
        profile.header.sharedClubs.length > 0 ? `Membre de ${profile.header.sharedClubs.map((c) => c.name).join(', ')}` : null,
        profile.header.totalMatches > 0
          ? `${profile.header.totalMatches} match${profile.header.totalMatches > 1 ? 's' : ''}${
              profile.header.playingSince
                ? ` depuis ${new Date(profile.header.playingSince).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`
                : ''
            }`
          : null,
      ].filter((f): f is string => Boolean(f))
    : [];

  // Gabarit commun aux deux actions du hero (message / retour au profil) : elles occupent la
  // même place et ne doivent pas différer d'un pixel selon qu'on lit sa fiche ou celle d'un autre.
  const heroAction: React.CSSProperties = {
    marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8,
    background: th.accent, color: th.onAccent, borderRadius: 999, padding: '9px 16px',
    fontFamily: th.fontUI, fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap',
  };

  const sectionTitle: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4,
    textTransform: 'uppercase', color: th.textMute, margin: 0,
  };

  return (
    <Screen>
      <div style={{ padding: '28px 20px 48px', width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <BackButton />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ThemeToggle />
            <ProfileMenu />
          </div>
        </div>

        {error && <div style={dangerBanner(th)}>{error}</div>}

        {loading || !profile ? (
          <div style={{ padding: '24px 0', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
        ) : (
          <>
            <section style={card} aria-label="Profil joueur">
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <Avatar firstName={profile.header.firstName} lastName={profile.header.lastName} avatarUrl={profile.header.avatarUrl} size={56} color={colorForSeed(profile.header.userId)} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span style={{ fontFamily: th.fontUI, fontSize: 19, fontWeight: 800, color: th.text }}>
                    {playerLabel(profile.header)}
                  </span>
                  <LevelBadge rating={profile.header.level} wordedReliability />
                  {profile.fftRanking && <FftRankingBadge badge={profile.fftRanking} />}
                </div>
                {/* Raccord fiche → messagerie : sans lui, la fiche était un cul-de-sac (on
                    voyait le niveau de quelqu'un sans pouvoir lui écrire). Reste affiché quand
                    les stats sont fermées — écrire ne dépend pas de les voir.
                    ⚠️ `marginLeft: auto` plutôt que `justifyContent: space-between` : la rangée
                    se replie, et un item à marge auto reste collé à DROITE de sa ligne même
                    une fois passé dessous — un `space-between` l'aurait recentré au repli.
                    ⚠️ **Sur MA fiche, c'est le retour au profil.** Depuis que « Mon profil ›
                    Niveau » y mène, on arrive ici sur soi-même : « Envoyer un message » y
                    proposait de s'écrire à soi, geste que le serveur refuse (CANNOT_MESSAGE_SELF)
                    — un bouton bien visible dont le seul effet possible était une erreur. */}
                {profile.header.isMe ? (
                  <Link href="/me/profile" style={{ ...heroAction, textDecoration: 'none' }}>
                    <Icon name="user" size={16} color={th.onAccent} />
                    Modifier mon profil
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => openDm(profile.header.userId, { isDesktop, navigate: (h) => router.push(h) })}
                    style={{ ...heroAction, cursor: 'pointer', border: '1px solid transparent' }}
                  >
                    <Icon name="chat" size={16} color={th.onAccent} />
                    Envoyer un message
                  </button>
                )}
              </div>
              {/* Les trois faits du socle sur UNE rangée qui se replie, au lieu de trois lignes
                  grises empilées : à l'écran, elles se lisaient comme trois messages sans lien,
                  et poussaient le bilan sous le pli. */}
              {metaFacts.length > 0 && (
                <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 8px', fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
                  {metaFacts.map((fact, i) => (
                    <span key={i} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
                      {i > 0 && <span aria-hidden="true" style={{ color: th.textFaint }}>·</span>}
                      {fact}
                    </span>
                  ))}
                </span>
              )}
            </section>

            {profile.together && (
              <section style={card} aria-label="Vous deux">
                <PlayerTogether together={profile.together} />
              </section>
            )}

            {profile.canViewStats ? (
              <>
                {/* ⚠️ `profile.stats` vient du SERVEUR et porte tout l'historique. Ne jamais le
                    recalculer depuis `profile.matches`, qui n'est qu'une page de 10. */}
                {profile.stats && (
                  <section style={card} aria-label="Bilan">
                    <h2 style={sectionTitle}>Bilan</h2>
                    <PlayerStatsBilan stats={profile.stats} />
                  </section>
                )}
                {/* LevelCurve se tait seule sous 2 points ; la carte doit disparaître avec elle,
                    sinon il reste un cadre vide au milieu de la page. */}
                {profile.levelPoints.length >= 2 && (
                  <section style={card} aria-label="Progression">
                    <LevelCurve points={profile.levelPoints} />
                  </section>
                )}
                {profile.stats && (profile.stats.partners.length > 0 || profile.stats.opponents.length > 0) && (
                  <section style={card} aria-label="Avec qui il joue">
                    <PlayerPeers
                      partners={profile.stats.partners}
                      opponents={profile.stats.opponents}
                      nemesis={profile.stats.nemesis}
                      favouriteOpponent={profile.stats.favouriteOpponent}
                    />
                  </section>
                )}
                <section style={card} aria-label="Derniers matchs">
                  <h2 style={sectionTitle}>Derniers matchs</h2>
                  <PlayerMatchHistoryList
                    matches={profile.matches}
                    total={profile.matchesTotal}
                    hasMore={profile.hasMoreMatches}
                    onLoadMore={onLoadMore}
                    loadingMore={loadingMore}
                    query={search}
                    onQueryChange={onSearch}
                  />
                </section>
              </>
            ) : (
              <section style={{ ...card, alignItems: 'center', textAlign: 'center' as const }} aria-label="Statistiques privées">
                <Icon name="lock" size={28} color={th.textFaint} />
                <p style={{ fontFamily: th.fontUI, fontSize: 14.5, color: th.text, margin: 0 }}>
                  {statsClosedSentence(profile.statsClosedReason, playerLabel(profile.header))}
                </p>
                {requestSent ? (
                  <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: 0 }}>Demande envoyée.</p>
                ) : profile.canRequestStats ? (
                  <button type="button" onClick={requestStats} disabled={requesting} style={{
                    cursor: 'pointer', border: 'none', background: th.accent, color: th.onAccent, borderRadius: 11,
                    padding: '12px 20px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, opacity: requesting ? 0.6 : 1,
                  }}>
                    Demander à voir ses stats
                  </button>
                ) : null}
              </section>
            )}
          </>
        )}
      </div>
    </Screen>
  );
}
