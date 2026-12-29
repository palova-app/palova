'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `/admin/announcements` a été absorbée le 2026-08-04 par l'onglet « Annonces » de `/admin/club`
 * (« Page club ») — les trois surfaces composaient déjà la même page publique. La route SURVIT en
 * redirection : elle a vécu des mois dans la navigation et est probablement en favori.
 */
export default function AdminAnnouncementsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/admin/club?tab=annonces'); }, [router]);
  return null;
}
