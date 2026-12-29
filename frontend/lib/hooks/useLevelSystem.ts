'use client';
import { useClub } from '../club/ClubProvider';

/**
 * Le système de niveau est-il actif pour le club courant ?
 *
 * Trois situations, pas deux :
 * - **hôte plateforme** (`slug === null`) : il n'y a pas de club, donc pas de réglage. Le niveau
 *   affiché est celui du JOUEUR, global — il reste actif.
 * - **club en cours de chargement** : `ClubProvider` démarre à `club = null` et n'a pas encore
 *   la réponse d'`api.getClub(slug)`. On ne SAIT pas ⇒ on masque. Répondre « actif » ici faisait
 *   afficher puis disparaître tous les niveaux sur un club qui les a coupés ; ce clignotement se
 *   lit comme un bug, alors que l'inverse (masqué puis affiché) est le comportement normal du web.
 * - **club chargé** : on lit le réglage.
 *
 * ⚠️ L'échec de chargement (slug posé, `loading` retombé, toujours pas de club) garde le
 * comportement historique — actif : la page est déjà dégradée, et basculer en « masqué » sur une
 * panne réseau ferait disparaître le niveau d'un club qui l'a bel et bien activé.
 */
export function useLevelSystemEnabled(): boolean {
  const { slug, club, loading } = useClub();
  if (slug === null) return true;
  if (loading) return false;
  return club?.levelSystemEnabled !== false;
}
