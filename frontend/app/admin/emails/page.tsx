'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `/admin/emails` (le sommaire des 18 modèles) a été absorbée le 2026-08-04 par l'onglet
 * « Emails automatiques » de `/admin/broadcast` (« Communication »). La route SURVIT en
 * redirection.
 *
 * ⚠️ Ne concerne QUE le sommaire : `/admin/emails/[type]` reste une page à part entière, c'est
 * elle qui édite un modèle — et c'est là que pointent les liens du panneau.
 */
export default function AdminEmailsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/admin/broadcast?tab=emails'); }, [router]);
  return null;
}
