'use client';
import Link from 'next/link';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';

export function CashNavigation({ active }: { active: 'common' | 'sales' | 'day' | 'vouchers' }) {
  const { club } = useClub();
  const { th } = useTheme();
  if (!club?.cashUi || !Object.values(club.cashUi).some(Boolean)) return null;
  return <nav aria-label="Caisse" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 20, fontFamily: th.fontUI }}>
    {([['common', 'Encaisser', '/admin/encaissement'], ['sales', 'Vendre', '/admin/ventes'], ['day', 'Journée', '/admin/journee']] as const).map(([key, label, href]) =>
      <Link key={key} href={href} aria-current={active === key ? 'page' : undefined}
        style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 20px', borderRadius: 12, textDecoration: 'none', fontWeight: 650,
          color: active === key ? th.onAccent : th.textMute, background: active === key ? th.accent : th.surface,
          boxShadow: `inset 0 0 0 1px ${th.line}` }}>{label}</Link>)}
  </nav>;
}
