'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { clubHasPadel } from '@/lib/booking/sport';
import { Screen } from '@/components/ui/Screen';
import { BackButton, ThemeToggle } from '@/components/ui/atoms';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { ClubNav } from '@/components/layout/ClubNav';
import { LevelPage } from '@/components/playerRank/LevelPage';

/** « Mon niveau » : niveau Palova et rang FFT du joueur connecté, sur palova.fr comme chez un club. */
export default function MyLevelPage() {
  const router = useRouter();
  const { token, ready } = useAuth();
  const { slug, club, loading } = useClub();
  const level = useLevelSystemEnabled();
  // ⚠️ Le club arrive après le premier rendu : rien ne se décide avant de l'avoir.
  const known = !slug || !loading;
  const fft = !slug || !club || clubHasPadel(club);
  const closed = known && !level && !fft;
  useEffect(() => {
    if (ready && !token) router.replace(`/login?next=${encodeURIComponent(`/me/niveau${window.location.search}`)}`);
    else if (closed) router.replace('/me/profile');
  }, [ready, token, closed, router]);

  return (
    <Screen>
      <div style={{ paddingBottom: 48 }}>
        {slug && club ? <ClubNav club={club} /> : (
          <div style={{ padding: '28px 20px 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <BackButton />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><ThemeToggle /><ProfileMenu /></div>
          </div>
        )}
        <div style={{ padding: '18px 20px 0' }}>
          {token && known && !closed && <LevelPage token={token} club={slug ? club : null} level={level} fft={fft} />}
        </div>
      </div>
    </Screen>
  );
}
