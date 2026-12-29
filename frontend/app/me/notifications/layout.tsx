import type { Metadata } from 'next';

// Titre d'onglet des pages personnelles — cf. app/me/reservations/layout.tsx pour le pourquoi.
// ⚠️ Couvre aussi /me/notifications/settings, qui n'a donc pas besoin du sien.
export const metadata: Metadata = {
  title: 'Notifications | Palova',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
