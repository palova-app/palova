'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { ClubDetail, MyProfile, MyRating } from '@/lib/api';
import { usePlayerCard } from '@/lib/hooks/usePlayerCard';
import { ProfileLevel } from '@/components/profile/tabs/ProfileLevel';

const SPORT = 'padel';

/**
 * Le côté Palova de la page Niveau : mon niveau, le classement du club, mon jeu.
 * ⚠️ Le bilan et l'historique viennent de MA fiche joueur (`usePlayerCard`), la même lecture que
 * celle servie à qui la consulte : jamais un agrégat refait ici.
 */
export function LevelSide({ token, club, profile, onCalibrated }: {
  token: string; club: ClubDetail | null; profile: MyProfile; onCalibrated: () => void;
}) {
  const router = useRouter();
  const [rating, setRating] = useState<MyRating | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = usePlayerCard(profile.id, token);
  useEffect(() => { api.getMyRating(token, SPORT).then(setRating).catch(() => {}); }, [token]);

  const calibrate = async (level: number | null) => {
    setBusy(true);
    try { setRating(await api.calibrateRating(level, token, SPORT)); setCalibrating(false); onCalibrated(); } finally { setBusy(false); }
  };
  return (
    <ProfileLevel
      sports={[]} ratingSport={SPORT} onRatingSport={() => {}} rating={rating}
      levelPoints={card.profile?.levelPoints ?? []} stats={card.profile?.stats ?? null}
      matches={card.profile?.matches ?? []} matchesTotal={card.profile?.matchesTotal ?? 0} hasMoreMatches={card.profile?.hasMoreMatches ?? false}
      onLoadMoreMatches={card.onLoadMore} loadingMoreMatches={card.loadingMore} matchQuery={card.search} onMatchQuery={card.onSearch}
      // Sur l'app d'un club, dire que l'agrégat dépasse ce club (le niveau aussi).
      statsScopeLabel={club ? 'tous vos clubs' : undefined}
      calibrating={calibrating} ratingBusy={busy} onStartCalibrate={() => setCalibrating(true)} onCalibrate={calibrate}
      club={club} viewerUserId={profile.id} statsVisibility={profile.statsVisibility ?? 'PALOVA'}
      onOpenPrivacy={() => router.push('/me/profile?tab=confidentialite')}
    />
  );
}
