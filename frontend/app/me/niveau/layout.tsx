import type { Metadata } from 'next';

// ⚠️ Jamais indexé : la page nomme des joueurs, dont certains ne sont pas sur Palova.
export const metadata: Metadata = { title: 'Mon niveau | Palova', robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
