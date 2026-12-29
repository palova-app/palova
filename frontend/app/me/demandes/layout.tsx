import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Mes demandes | Palova', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
