import type { Metadata } from 'next';

// Titre d'onglet des pages personnelles — cf. app/me/reservations/layout.tsx pour le pourquoi.
export const metadata: Metadata = {
  title: 'Mes matchs | Palova',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
