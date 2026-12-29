'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { PillTabs } from '@/components/ui/atoms';
import { HelpBrowser, type HelpBrowserEntry } from '@/components/help/HelpBrowser';
import {
  HELP_CATEGORIES, HELP_ENTRIES, canFollowLink, filterHelp, roleBadge,
  type HelpEntry, type HelpFilter,
} from '@/lib/admin/helpContent';
import type { ClubStaffRole } from '@/lib/admin/adminRole';

const ROLE_TABS: { value: HelpFilter; label: string }[] = [
  { value: 'owner', label: 'Gérant' },
  { value: 'admin', label: 'Admin' },
  { value: 'staff', label: 'Staff' },
  { value: 'coach', label: 'Coach' },
  { value: 'referee', label: 'Juge-arbitre' },
  { value: 'all', label: 'Tout voir' },
];

/** Rôle back-office du lecteur → filtre pré-sélectionné. */
export function filterForRole(role: ClubStaffRole | null | undefined): HelpFilter {
  if (role === 'OWNER') return 'owner';
  if (role === 'ADMIN') return 'admin';
  if (role === 'STAFF') return 'staff';
  return 'all';
}

/**
 * Centre d'aide Palova : les réponses filtrables par rôle, servies dans /admin/support
 * (onglet « Aide ») et sur /me/aide pour les facettes sans back-office.
 *
 * Coquille au-dessus de HelpBrowser (rendu commun, sans rôles) : n'ajoute que le
 * filtre de rôle, la pastille et le lien profond.
 *
 * `entries` n'est surchargé que par les tests ; en production c'est HELP_ENTRIES.
 * `viewerRole` est le rôle RÉEL du lecteur (contexte hôte) — il ne pilote que la
 * visibilité des liens profonds, jamais le filtrage (cf. canFollowLink).
 */
export function HelpCenter({ entries = HELP_ENTRIES, viewerRole = null, initialRole = 'all' }: {
  entries?: HelpEntry[];
  viewerRole?: ClubStaffRole | null;
  initialRole?: HelpFilter;
}) {
  const { th } = useTheme();
  const [role, setRole] = useState<HelpFilter>(initialRole);

  // Filtre de rôle SEUL (query vide) : HelpBrowser applique la recherche par-dessus.
  const roleFiltered = useMemo(() => filterHelp(entries, { role, query: '' }), [entries, role]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const footerOf = (entry: HelpBrowserEntry) => {
    const full = byId.get(entry.id);
    if (!full || !canFollowLink(full, viewerRole) || !full.link) return undefined;
    return (
      <Link href={full.link.href} style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.accentInk, textDecoration: 'none' }}>
        {full.link.label} →
      </Link>
    );
  };

  const badgeOf = (entry: HelpBrowserEntry) => {
    const full = byId.get(entry.id);
    return full ? roleBadge(full) : undefined;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textMute }}>Je suis</span>
        <PillTabs options={ROLE_TABS} value={role} onChange={setRole} size="sm" />
      </div>

      <HelpBrowser
        entries={roleFiltered}
        categories={HELP_CATEGORIES}
        total={entries.length}
        showCount={role !== 'all'}
        badgeOf={badgeOf}
        footerOf={footerOf}
        emptyMessage="Aucune réponse ne correspond. Essayez « Tout voir », ou écrivez-nous depuis l’onglet « Nous écrire »."
      />
    </div>
  );
}
