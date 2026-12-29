import type { Metadata } from 'next';

// Titre d'onglet des pages personnelles — cf. app/me/reservations/layout.tsx pour le pourquoi.
// ⚠️ « Organisation », pas « Arbitrage » : l'écran sert aussi les organisateurs d'events, qui
// n'arbitrent rien (son titre à l'écran change déjà selon la facette du lecteur).
export const metadata: Metadata = {
  title: 'Organisation | Palova',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
