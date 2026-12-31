'use client';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { FftRankingPanel } from './FftRankingPanel';

/** Le classement FFT d'un membre, vu et confirmé par le club (fiche membre › Niveau). */
export function MemberFftRanking({ clubId, userId }: { clubId: string; userId: string }) {
  const { token } = useAuth();
  const load = useCallback(() => api.adminGetMemberFftRanking(clubId, userId, token!), [clubId, userId, token]);
  if (!token) return null;
  return (
    <FftRankingPanel audience="club" load={load}
      confirm={(league, nameKey) => api.adminConfirmMemberFftRanking(clubId, userId, league, token, nameKey)}
      reject={(league, nameKey) => api.adminRejectMemberFftRanking(clubId, userId, league, token, nameKey)} />
  );
}
