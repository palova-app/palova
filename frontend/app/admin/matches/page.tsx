'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `/admin/matches` a été absorbée le 2026-08-04 par `/admin/moderation` (« Signalements ») :
 * la route SURVIT en redirection (favoris, liens envoyés au staff).
 */
export default function AdminMatchesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/admin/moderation?tab=matchs'); }, [router]);
  return null;
}
