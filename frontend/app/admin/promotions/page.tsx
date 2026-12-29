'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * `/admin/promotions` a été absorbée le 2026-08-04 par l'onglet « Promotions » de
 * `/admin/packages` (« Offres & tarifs »). La route SURVIT en redirection : elle a vécu plusieurs
 * mois dans la navigation, elle est probablement en favori chez des clubs.
 */
export default function AdminPromotionsRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/admin/packages?tab=promotions'); }, [router]);
  return null;
}
