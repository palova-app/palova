'use client';
import { useEffect, useState } from 'react';
import { dayKeyInTz } from '@/lib/agenda/calendar';

/** Suit le jour du club, y compris après minuit ou un retour sur l'onglet. */
export function useClubDay(timezone = 'Europe/Paris'): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const refresh = () => setNow(new Date().toISOString());
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return dayKeyInTz(now, timezone);
}
