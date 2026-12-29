import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { platformTitle } from '@/lib/seo/seo';

// La page est un composant client : son titre se pose ici.
export const metadata: Metadata = {
  title: platformTitle('Nous contacter'),
  description: 'Une question sur Palova, le logiciel des clubs de padel et de tennis ? Écrivez-nous.',
};

export default function ContactLayout({ children }: { children: ReactNode }) {
  return children;
}
