'use client';
import Link from 'next/link';
import { MouseEvent, ReactNode } from 'react';

/**
 * Lien vers le profil public d'un joueur (/joueurs/:id). N'ajoute QUE la navigation — le
 * libellé affiché reste décidé par l'appelant (playerLabel() ou nom civil selon la surface,
 * cf. spec pseudo du 2026-07-25). stopPropagation : posé dans des cartes elles-mêmes
 * cliquables (partie ouverte, résultat de match…) — cliquer le nom ne doit pas aussi
 * déclencher l'action de la carte.
 */
export function PlayerLink({ userId, children, className }: { userId: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={`/joueurs/${encodeURIComponent(userId)}`}
      onClick={(e: MouseEvent) => e.stopPropagation()}
      className={className}
      // Souligné pointillé discret : sans lui le lien était graphiquement IDENTIQUE à un nom
      // mort (couleur héritée, aucun soulignement, aucun survol) — et sur les mêmes écrans
      // certains noms n'en sont pas (participant sans compte). L'encre reste héritée : ces
      // noms vivent dans des cartes aux fonds variés, un bleu de lien y jurerait.
      style={{
        color: 'inherit',
        textDecoration: 'underline',
        textDecorationStyle: 'dotted',
        textDecorationThickness: 1,
        textUnderlineOffset: 3,
        textDecorationColor: 'currentColor',
      }}
    >
      {children}
    </Link>
  );
}
