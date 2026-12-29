'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `/admin/sponsors` a été absorbée le 2026-08-04 par l'onglet « Partenaires » de `/admin/club`
 * (« Page club »). La route SURVIT en redirection (favoris, liens envoyés aux clubs).
 */
export default function AdminSponsorsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/admin/club?tab=partenaires'); }, [router]);
  return null;
}
