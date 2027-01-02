'use client';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { FftRankingPanel } from './FftRankingPanel';

export const FFT_LIST_PATH = '/me/niveau?cote=fft#france';

/** Le classement FFT du joueur connecté (profil › Niveau, fin d'inscription, page d'un tournoi). */
export function MyFftRanking({ token: given, hideConfirmed, withList = true, onChange }: {
  token?: string; hideConfirmed?: boolean;
  /** Faux sur la page Niveau : le tableau est juste en dessous. */
  withList?: boolean;
  /** Fiche confirmée ou refusée : mes chiffres changent. */
  onChange?: () => void;
} = {}) {
  const auth = useAuth();
  const token = given ?? auth.token;
  const load = useCallback(() => api.getMyFftRanking(token!), [token]);
  if (!token) return null;
  return (
    // Fin d'inscription (jeton fourni) et page d'un tournoi : on ne détourne pas le joueur de ce qu'il fait.
    <FftRankingPanel audience="self" load={load} hideConfirmed={hideConfirmed} listHref={given || !withList ? undefined : FFT_LIST_PATH}
      setSex={(sex) => api.updateMyProfile({ sex }, token).then(onChange)}
      confirm={(league, nameKey) => api.confirmMyFftRanking(league, token, nameKey).then(onChange)}
      reject={(league, nameKey) => api.rejectMyFftRanking(league, token, nameKey).then(onChange)} />
  );
}
