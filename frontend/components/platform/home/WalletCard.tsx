'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { cardShadow } from '@/lib/theme/theme';
import { api, MyWalletEntry } from '@/lib/api';
import { Chip } from '@/components/ui/atoms';
import { packageLabel } from '@/lib/caisse/packages';
import { SectionHeader } from '@/components/platform/home/SectionHeader';
import { AgendaRail } from '@/components/agenda/AgendaRail';

function fmtDay(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

// « Mon portefeuille » : abonnements + carnets tous clubs, chip accentColor par club
// (même langage que le marqueur d'agenda). Section absente si tout est vide.
export function WalletCard({ token }: { token: string }) {
  const { th } = useTheme();
  const [entries, setEntries] = useState<MyWalletEntry[] | null>(null);
  useEffect(() => {
    api.getMyWallet(token).then(setEntries).catch(() => setEntries([]));
  }, [token]);
  if (!entries || entries.length === 0) return null;
  const line = { background: th.surface, borderRadius: 14, padding: '11px 13px', boxShadow: cardShadow(th.shadow), display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: 8, height: '100%', boxSizing: 'border-box' as const };
  const label = { fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, color: th.text } as const;
  const sub = { fontFamily: th.fontUI, fontSize: 12, color: th.textMute } as const;
  return (
    <section>
      <SectionHeader kicker="Mon portefeuille" />
      <AgendaRail desktopColumns="280px" mobileColumns="240px" desktopRows={1}
        prevLabel="Portefeuille précédent" nextLabel="Portefeuille suivant">
        {entries.flatMap((e) => [
          ...e.subscriptions.map((s) => (
            <div key={`s-${s.id}`} style={line}>
              <span style={label}>⚡ {s.plan.name}</span>
              <Chip color={e.club.accentColor}>{e.club.name}</Chip>
              <span style={sub}>jusqu&apos;au {fmtDay(s.expiresAt)}</span>
            </div>
          )),
          ...e.packages.map((p) => (
            <div key={`p-${p.id}`} style={line}>
              <span style={label}>🎟 {packageLabel(p)}</span>
              <Chip color={e.club.accentColor}>{e.club.name}</Chip>
              {p.expiresAt && <span style={sub}>jusqu&apos;au {fmtDay(p.expiresAt)}</span>}
            </div>
          )),
        ])}
      </AgendaRail>
    </section>
  );
}
