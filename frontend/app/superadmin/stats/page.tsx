'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, PlatformUsageStats } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { CountBarsChart } from '@/components/superadmin/CountBarsChart';
import { daysSince, sortActivity, ActivitySort, ActivitySortKey } from '@/lib/platform/platformStats';
import { lastVisitLabel } from '@/lib/admin/memberStats';

// Colonnes du tableau d'activité. Le « # » suit l'ordre affiché, il ne se trie pas.
// `firstDir` : le sens du premier clic — les nombres et les dates partent du plus fort.
const COLUMNS: Array<{ label: string; key: ActivitySortKey | null; align: 'left' | 'right'; firstDir: 'asc' | 'desc' }> = [
  { label: '#', key: null, align: 'left', firstDir: 'asc' },
  { label: 'Club', key: 'name', align: 'left', firstDir: 'asc' },
  { label: 'Résas 30 j', key: 'reservations30d', align: 'right', firstDir: 'desc' },
  { label: 'Membres actifs', key: 'activeMembers', align: 'right', firstDir: 'desc' },
  { label: 'Dernier signe de vie', key: 'lastReservationAt', align: 'left', firstDir: 'desc' },
  { label: 'Statut', key: 'status', align: 'left', firstDir: 'asc' },
];

function seriesFor(months: string[], counts: number[]) {
  return months.map((month, i) => ({ month, count: counts[i] ?? 0 }));
}

export default function SuperAdminStats() {
  const { th } = useTheme();
  const { token } = useAuth();
  const [stats, setStats] = useState<PlatformUsageStats | null>(null);
  const [nowIso, setNowIso] = useState<string | null>(null); // posé au montage → hydration-safe
  const [sort, setSort] = useState<ActivitySort>({ key: 'reservations30d', dir: 'desc' });
  const rows = useMemo(() => (stats ? sortActivity(stats.activity, sort) : []), [stats, sort]);
  const toggleSort = (key: ActivitySortKey, firstDir: 'asc' | 'desc') =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir }));

  useEffect(() => {
    setNowIso(new Date().toISOString());
    if (!token) return;
    let cancelled = false;
    api.platformUsageStats(token)
      .then((s) => { if (!cancelled) setStats(s); })
      .catch(() => { if (!cancelled) setStats(null); });
    return () => { cancelled = true; };
  }, [token]);

  const card: React.CSSProperties = {
    background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, padding: '18px 20px',
  };

  const growthCards = stats ? [
    { key: 'clubs', label: 'Nouveaux clubs / mois', series: seriesFor(stats.months, stats.growth.newClubs), unit: 'clubs' },
    { key: 'users', label: 'Nouveaux joueurs / mois', series: seriesFor(stats.months, stats.growth.newUsers), unit: 'joueurs' },
    { key: 'resa', label: 'Réservations / mois', series: seriesFor(stats.months, stats.growth.reservations), unit: 'résas' },
  ] : [];

  return (
    <div>
      <h1 style={{ fontFamily: th.fontDisplay, fontSize: 28, fontWeight: 700, color: th.text, marginBottom: 20 }}>Statistiques</h1>

      {!stats ? (
        <div style={{ color: th.textFaint, fontFamily: th.fontUI }}>Chargement…</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 24 }}>
            {growthCards.map((g) => (
              <section key={g.key} style={card}>
                <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, color: th.text, marginBottom: 4 }}>{g.label}</div>
                <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginBottom: 12 }}>
                  {g.series.reduce((s, x) => s + x.count, 0)} sur 12 mois
                </div>
                <CountBarsChart series={g.series} unit={g.unit} />
              </section>
            ))}
          </div>

          <section style={card}>
            <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 14, color: th.text, marginBottom: 12 }}>
              Activité par club (30 jours)
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
                <thead><tr>
                  {COLUMNS.map((c) => {
                    const active = c.key != null && sort.key === c.key;
                    const thStyle: React.CSSProperties = { textAlign: c.align, padding: '6px 8px', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: active ? th.text : th.textMute, textTransform: 'uppercase', letterSpacing: 0.3, borderBottom: `1px solid ${th.line}`, whiteSpace: 'nowrap' };
                    if (!c.key) return <th key={c.label} style={thStyle}>{c.label}</th>;
                    const key = c.key;
                    return (
                      <th key={c.label} style={thStyle}
                        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" onClick={() => toggleSort(key, c.firstDir)}
                          style={{ font: 'inherit', color: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
                          {c.label}
                          <span aria-hidden style={{ marginLeft: 4, opacity: active ? 1 : 0.35 }}>
                            {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr></thead>
                <tbody>
                  {rows.map((a, i) => {
                    const days = nowIso ? daysSince(a.lastReservationAt, nowIso) : null;
                    return (
                      <tr key={a.clubId}>
                        <td style={{ padding: '9px 8px', fontFamily: th.fontMono, fontSize: 12.5, color: th.textFaint, borderBottom: `1px solid ${th.line}` }}>{i + 1}</td>
                        <td style={{ padding: '9px 8px', fontSize: 13.5, borderBottom: `1px solid ${th.line}` }}>
                          <Link href={`/superadmin/clubs/${a.clubId}`} style={{ color: th.text, textDecoration: 'none', fontWeight: 600 }}>{a.name}</Link>
                        </td>
                        <td style={{ padding: '9px 8px', fontSize: 13.5, textAlign: 'right', fontFamily: th.fontMono, color: th.text, borderBottom: `1px solid ${th.line}` }}>{a.reservations30d}</td>
                        <td style={{ padding: '9px 8px', fontSize: 13.5, textAlign: 'right', fontFamily: th.fontMono, color: th.textMute, borderBottom: `1px solid ${th.line}` }}>{a.activeMembers}</td>
                        <td style={{ padding: '9px 8px', fontSize: 12.5, color: th.textFaint, borderBottom: `1px solid ${th.line}` }}>
                          {days == null ? 'Jamais' : lastVisitLabel(days)}
                        </td>
                        <td style={{ padding: '9px 8px', fontSize: 12.5, fontWeight: 700, color: a.status === 'ACTIVE' ? th.accentInk : th.textFaint, borderBottom: `1px solid ${th.line}` }}>
                          {a.status === 'ACTIVE' ? 'Actif' : 'Suspendu'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
