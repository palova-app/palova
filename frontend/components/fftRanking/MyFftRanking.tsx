'use client';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { FftRankingPanel } from './FftRankingPanel';

/** Le classement FFT du joueur connecté (profil › Niveau). */
export function MyFftRanking() {
  const { token } = useAuth();
  const load = useCallback(() => api.getMyFftRanking(token!), [token]);
  if (!token) return null;
  return (
    <FftRankingPanel audience="self" load={load}
      confirm={(league) => api.confirmMyFftRanking(league, token)}
      reject={(league) => api.rejectMyFftRanking(league, token)} />
  );
}
