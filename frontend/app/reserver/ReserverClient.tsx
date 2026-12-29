'use client';
import { useClub } from '@/lib/club/ClubProvider';
import { ClubReserve } from '@/components/booking/ClubReserve';
import { ClubFallback } from '@/components/club/ClubFallback';

// /reserver = expérience de réservation du club (cf. components/booking/ClubReserve) ;
// la racine du sous-domaine affiche le Club-house.
export function ReserverClient() {
  const { club, loading } = useClub();
  if (loading || !club) return <ClubFallback />;
  return <ClubReserve club={club} />;
}
