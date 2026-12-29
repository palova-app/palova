'use client';
import { useEffect, useState } from 'react';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { HelpCenter } from '@/components/help/HelpCenter';
import type { HelpFilter } from '@/lib/admin/helpContent';

const ROLES: HelpFilter[] = ['owner', 'admin', 'staff', 'coach', 'referee', 'all'];

/**
 * Aide Palova hors back-office : le coach et le juge-arbitre n'ont pas accès à /admin
 * (le layout y gate sur le rôle OWNER/ADMIN/STAFF), or ce sont eux qui reçoivent une
 * facette sans mode d'emploi. `?role=` pré-filtre depuis le lien de leur espace.
 * `viewerRole` reste null : aucun lien profond vers /admin n'est proposé ici.
 */
export default function MeAidePage() {
  const { th } = useTheme();
  const { slug, club } = useClub();
  const [role, setRole] = useState<HelpFilter>('all');

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('role');
    if (raw && (ROLES as string[]).includes(raw)) setRole(raw as HelpFilter);
  }, []);

  return (
    <Screen>
      {slug && club && <ClubNav club={club} />}
      <div style={{ padding: '16px 20px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 24, margin: 0, color: th.text }}>Aide</h1>
          <span style={{ marginLeft: 'auto' }}><ProfileMenu /></span>
        </div>
        {/* `key` remonte le centre d'aide quand le pré-filtre arrive au commit suivant :
            `initialRole` n'est lu qu'au montage. */}
        <HelpCenter key={role} initialRole={role} />
      </div>
    </Screen>
  );
}
