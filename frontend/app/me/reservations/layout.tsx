import type { Metadata } from 'next';

// ⚠️ Les pages sous /me sont des composants CLIENT : sans ce layout, leur onglet s'intitule
// « Palova » tout court, et un joueur qui en garde trois ouverts ne sait plus lequel est lequel.
// ⚠️ Le titre ne porte PAS le nom du club (contrairement à /reserver ou /classement) : ces pages
// sont personnelles et suivent le joueur d'un club à l'autre.
// ⚠️ `noindex` : rien de ce qui vit sous /me n'a à être référencé.
export const metadata: Metadata = {
  title: 'Mon agenda | Palova',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
