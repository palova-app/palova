'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, PublicResource } from '@/lib/api';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { CourtProfile } from '@/components/court/CourtProfile';
import { thisResource } from '@/lib/booking/resourceNoun';

// /terrains/[id] — fiche publique d'un terrain (cible d'un lien partagé ou de la galerie
// « Nos installations » de /club). Le CTA renvoie vers le vrai parcours de réservation
// (partenaires/carnets/quotas/promos) — jamais un mini-flux dégradé (cf. retrait de
// l'ancienne page /courts/[id]).
export function CourtDetailClient({ resourceId }: { resourceId: string }) {
  const { club } = useClub();
  const { th } = useTheme();
  const router = useRouter();
  const [resource, setResource] = useState<PublicResource | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notfound'>('loading');

  useEffect(() => {
    let alive = true;
    api.getResource(resourceId)
      .then((r) => { if (alive) { setResource(r); setStatus('ready'); } })
      .catch(() => { if (alive) setStatus('notfound'); });
    return () => { alive = false; };
  }, [resourceId]);

  return (
    <Screen>
      {club && <ClubNav club={club} />}
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '20px 20px 60px' }}>
        {status === 'loading' && (
          <div style={{ padding: '40px 0', textAlign: 'center', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
        )}
        {status === 'notfound' && (
          <div style={dangerBanner(th)}>Cette fiche est introuvable.</div>
        )}
        {status === 'ready' && resource && (
          <CourtProfile resource={resource} ctaLabel={`Réserver ${thisResource(resource.clubSport?.sport?.resourceNoun)}`} onCta={() => router.push(`/reserver?resource=${resourceId}`)} />
        )}
      </div>
    </Screen>
  );
}
