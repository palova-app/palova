'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { cardStyle } from '@/components/clubhouse/SectionHeader';

/**
 * Porte vers `/classement` — LA seule surface qui rend le classement du club depuis le
 * 2026-08-11.
 *
 * ⚠️ **Un composant partagé, pas deux copies.** Il est posé au pied de `/parties` et sur le
 * Club-house ; ces deux portes doivent dire la même chose et se ressembler, sinon on retombe
 * dans le motif qui a coûté cette refonte (la même matière rendue deux fois, différemment).
 * La troisième porte est la tuile « Ma place » du profil, qui, elle, porte déjà mon rang.
 *
 * ⚠️ **À réserver aux connectés par l'appelant** : le classement exige un jeton côté serveur,
 * une porte qui ne mènerait qu'à « connectez-vous » ne vaut pas la place qu'elle prend.
 */
export function LeaderboardLink({ clubName }: { clubName: string }) {
  const { th } = useTheme();
  return (
    <Link href="/classement" style={{
      display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none',
      ...cardStyle(th), padding: '14px 16px',
    }}>
      <Icon name="trophy" size={18} color={th.accentInk} />
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text }}>
          Classement du club
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
          Voir où vous vous situez parmi les joueurs de {clubName}.
        </span>
      </span>
      <span aria-hidden="true" style={{ color: th.textMute, flexShrink: 0 }}>→</span>
    </Link>
  );
}
