'use client';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { FftRankingPanel } from './FftRankingPanel';

/** Le classement FFT du joueur connecté (profil › Niveau, fin d'inscription, page d'un tournoi). */
export function MyFftRanking({ token: given, hideConfirmed }: { token?: string; hideConfirmed?: boolean } = {}) {
  const auth = useAuth();
  const token = given ?? auth.token;
  const load = useCallback(() => api.getMyFftRanking(token!), [token]);
  if (!token) return null;
  return (
    <FftRankingPanel audience="self" load={load} hideConfirmed={hideConfirmed}
      setSex={(sex) => api.updateMyProfile({ sex }, token)}
      confirm={(league, nameKey) => api.confirmMyFftRanking(league, token, nameKey)}
      reject={(league, nameKey) => api.rejectMyFftRanking(league, token, nameKey)} />
  );
}
