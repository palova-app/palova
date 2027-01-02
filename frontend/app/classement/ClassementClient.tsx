'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { clubHasPadel } from '@/lib/booking/sport';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { ClubFallback } from '@/components/club/ClubFallback';
import { RankCourt } from '@/components/playerRank/RankCourt';
import { Leaderboard } from '@/components/match/Leaderboard';

// /classement = la maison du classement du club, décidée le 2026-08-11.
//
// ⚠️ **Page PUBLIQUE du classement.** Pour le joueur connecté, la même liste est aussi sur sa page
// Niveau (`/me/niveau`, depuis le 2027-01-01), et nulle part ailleurs. Elle a vécu dans un onglet de `/parties`, puis
// au fond de « Mon profil › Niveau », puis en pied de `/parties` : trois surfaces qui avaient
// déjà un sujet, et où une liste de N joueurs arrivait toujours en intruse. Il a maintenant sa
// page. Ne pas ré-incruster la liste dans le Club-house ni `/parties` : ils portent le terrain,
// pas le contenu.
//
// ⚠️ Mêmes bornes que `/parties`, et pour les mêmes raisons : padel uniquement (le système de
// niveau l'est), et un club qui a coupé le classement n'a pas de page de classement. Un accès
// direct (favori, vieux lien) est renvoyé à l'accueil du club plutôt que de servir une page
// vide qui n'explique rien.
export function ClassementClient() {
  const { club, loading } = useClub();
  const { th } = useTheme();
  const { token } = useAuth();
  const levelEnabled = useLevelSystemEnabled();
  const router = useRouter();
  // Ma ligne doit se repérer dans la liste : sans mon id, la ladder n'a personne à surligner
  // et je descends onze lignes pour me chercher (même appel que sur /parties).
  const [viewerUserId, setViewerUserId] = useState('');
  useEffect(() => {
    if (!token) return;
    api.getMyProfile(token).then((p) => setViewerUserId(p.id)).catch(() => {});
  }, [token]);

  // ⚠️ `levelEnabled` vaut `false` pendant le chargement du club (cf. useLevelSystem) : ne
  // décider de rediriger qu'une fois le club en main, sinon on renvoie tout le monde à
  // l'accueil le temps d'un aller-retour réseau.
  const closed = !!club && (!clubHasPadel(club) || !levelEnabled);
  useEffect(() => { if (closed) router.replace('/'); }, [closed, router]);

  if (loading || !club) return <ClubFallback />;
  if (closed) return <div style={{ minHeight: '100vh', background: th.bg }} />;

  return (
    <Screen>
      <div style={{ paddingBottom: 40 }}>
        <ClubNav club={club} />
        <div style={{ padding: '18px 20px 0' }}>
          <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, color: th.text, margin: 0, letterSpacing: -0.4 }}>
            Classement du club
          </h1>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5, margin: '8px 0 16px' }}>
            Les joueurs de {club.name} classés par niveau. Seuls ceux qui l’ont accepté y figurent.
          </p>
          {token && <RankCourt token={token} club={club} active="level" style={{ marginBottom: 18 }} />}
          <Leaderboard club={club} viewerUserId={viewerUserId || null} />
        </div>
      </div>
    </Screen>
  );
}
