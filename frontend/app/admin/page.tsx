'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { CSSProperties, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ClubReservationsResponse, CaisseSummary } from '@/lib/api';
import { fmtAmount, splitMethodFamilies } from '@/lib/caisse/accounting';
import { fmtEuros } from '@/lib/caisse/caisse';
import { useClubDay } from '@/lib/useClubDay';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner, NAV_TINTS } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';
import { StatTile } from '@/components/admin/stats/StatTile';
import { StartChecklist } from '@/components/admin/StartChecklist';
import { LegalBanner } from '@/components/admin/LegalBanner';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { occupancyPercent, formatMinutes, tileTrend, pointsUnit, eurosUnit } from '@/lib/admin/dashboard';
import { DashboardTodo } from '@/components/admin/DashboardTodo';
import { TaskBoard } from '@/components/admin/TaskBoard';
import { DashboardNextUp } from '@/components/admin/DashboardNextUp';
import { ClubFloor } from '@/components/admin/dashboard/ClubFloor';

type DayResult<T> = { key: string; data: T | null };

/** Les gestes du comptoir restent accessibles avant les indicateurs. */
function ActionRow() {
  const router = useRouter();
  const { th } = useTheme();
  const btn: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer',
    border: 'none', background: th.surface, borderRadius: 12, padding: '10px 14px',
    boxShadow: `${th.shadow}, inset 0 0 0 1px ${th.line}`,
    fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text,
  };
  const actions: Array<{ label: string; icon: IconName; href: string }> = [
    { label: 'Encaisser',            icon: 'euro',     href: '/admin/encaissement' },
    { label: 'Planning',             icon: 'calendar', href: '/admin/planning' },
    { label: 'Nouvelle réservation', icon: 'plus',     href: '/admin/planning' },
  ];
  return (
    <div role="group" aria-label="Raccourcis" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '0 0 20px' }}>
      {actions.map((a) => (
        <button key={a.label} type="button" onClick={() => router.push(a.href)} style={btn}>
          <Icon name={a.icon} size={16} color={th.accentInk} />
          {a.label}
        </button>
      ))}
    </div>
  );
}

export default function AdminDashboard() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const role = useAdminRole();
  const clubId = club?.id;
  const [dayResult, setDayResult] = useState<DayResult<ClubReservationsResponse>>();
  const [weekResult, setWeekResult] = useState<DayResult<ClubReservationsResponse>>();

  const today = useClubDay(club?.timezone);
  const desktop = useIsDesktop(1100);
  const [cashResult, setCashResult] = useState<DayResult<CaisseSummary>>();
  const [weekCashResult, setWeekCashResult] = useState<DayResult<CaisseSummary>>();

  // ⚠️ L'échec est PORTÉ, pas avalé. Sans lui, les tuiles affichaient « 0 réservation
  // aujourd'hui » sur une panne — un chiffre FAUX sur le premier écran du gérant, là où
  // l'absence de chiffre (« — ») dit la vérité.
  const [reloadKey, setReloadKey] = useState(0);
  const dayKey = `${clubId}:${today}:${reloadKey}`;
  const data = dayResult?.key === dayKey ? dayResult.data : null;
  const loadError = dayResult?.key === dayKey && dayResult.data === null;
  const cash = cashResult?.key === dayKey ? cashResult.data : null;
  const cashError = cashResult?.key === dayKey && cashResult.data === null;
  useEffect(() => {
    if (!ready || !token || !clubId) return;
    let annule = false;
    api.adminGetReservations(clubId, { date: today }, token)
      .then((d) => { if (!annule) setDayResult({ key: dayKey, data: d }); })
      .catch(() => { if (!annule) setDayResult({ key: dayKey, data: null }); });
    return () => { annule = true; };
  }, [ready, token, clubId, today, dayKey]);

  // Le même jour, sept jours plus tôt : le seul repère qui donne un sens à « 12 réservations ».
  const lastWeekDate = new Date(new Date(`${today}T12:00:00Z`).getTime() - 7 * 86400_000)
    .toISOString().slice(0, 10);
  const weekKey = `${clubId}:${lastWeekDate}:${reloadKey}`;
  const lastWeek = weekResult?.key === weekKey ? weekResult.data : null;
  const lastWeekCash = weekCashResult?.key === weekKey ? weekCashResult.data : null;

  useEffect(() => {
    if (!ready || !token || !clubId) return;
    let annule = false;
    // ⚠️ Aucun `loadError` ici : la comparaison est un confort. Son échec retire les écarts,
    // rien d'autre — le bandeau d'erreur ne parle que de la journée elle-même.
    api.adminGetReservations(clubId, { date: lastWeekDate }, token)
      .then((d) => { if (!annule) setWeekResult({ key: weekKey, data: d }); })
      .catch(() => { if (!annule) setWeekResult({ key: weekKey, data: null }); });
    return () => { annule = true; };
  }, [ready, token, clubId, lastWeekDate, weekKey]);

  useEffect(() => {
    if (!ready || !token || !clubId) return;
    let cancelled = false;
    api.adminGetCaisse(clubId, today, token)
      .then((d) => { if (!cancelled) setCashResult({ key: dayKey, data: d }); })
      .catch(() => { if (!cancelled) setCashResult({ key: dayKey, data: null }); });
    api.adminGetCaisse(clubId, lastWeekDate, token)
      .then((d) => { if (!cancelled) setWeekCashResult({ key: weekKey, data: d }); })
      .catch(() => { if (!cancelled) setWeekCashResult({ key: weekKey, data: null }); });
    return () => { cancelled = true; };
  }, [ready, token, clubId, today, lastWeekDate, dayKey, weekKey]);

  const calendarDate = new Date(`${today}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' }).format(calendarDate);
  const prepaidCents = cash ? splitMethodFamilies(cash.totalsByMethod).prepaidCents : null;
  const lastWeekConfirmed = lastWeek ? lastWeek.reservations.filter((r) => r.status === 'CONFIRMED').length : null;
  const lastWeekOccupation = lastWeek ? occupancyPercent(lastWeek.summary.soldMinutes, lastWeek.summary.capacityMinutes) : null;

  const reservations = data?.reservations ?? [];
  const confirmed = reservations.filter((r) => r.status === 'CONFIRMED').length;
  const pending   = reservations.filter((r) => r.status === 'PENDING').length;
  const occupation = data ? occupancyPercent(data.summary.soldMinutes, data.summary.capacityMinutes) : null;

  // Les quatre variations, calculées UNE fois : les tuiles les portent, et la phrase de
  // période sous la rangée n'apparaît que si au moins l'une d'elles existe.
  const trendReservations = tileTrend(data ? confirmed : null, lastWeekConfirmed, { weekday });
  const trendOccupation   = tileTrend(occupation, lastWeekOccupation, { weekday, formatValue: pointsUnit });
  const trendEncaisse     = tileTrend(
    cash ? Number(cash.collected) : null,
    lastWeekCash ? Number(lastWeekCash.collected) : null,
    { weekday, formatValue: eurosUnit },
  );
  // ⚠️ Une hausse du reste dû n'est pas une bonne nouvelle : la pastille doit virer au corail.
  const trendResteDu = tileTrend(
    data ? Number(data.summary.outstanding) : null,
    lastWeek ? Number(lastWeek.summary.outstanding) : null,
    { weekday, formatValue: eurosUnit, goodWhenUp: false },
  );
  const hasTrend = Boolean(trendReservations || trendOccupation || trendEncaisse || trendResteDu);

  return (
    <div>
      {/* En-tête : identité du club à gauche, le site public à droite — le gérant l'ouvre en
          arrivant pour voir ce que voient ses adhérents. Un lien (navigation vers une autre
          surface, nouvel onglet), pas un bouton. */}
      <AdminPageHeader style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', margin: '0 0 24px' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {club?.name ? (
            <>
              <div style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: th.accentInk, margin: '0 0 2px' }}>Tableau de bord</div>
              <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, letterSpacing: -0.4, lineHeight: 1.1, margin: '0 0 6px', color: th.text }}>{club.name}</h1>
            </>
          ) : (
            <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: '0 0 4px', color: th.text }}>Tableau de bord</h1>
          )}
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0 }}>
            {new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(calendarDate)}
          </p>
        </div>
        <a href="/" target="_blank" rel="noreferrer" aria-label="Voir le site" title="Voir le site du club (nouvel onglet)" style={{
          display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none',
          background: th.surface, color: th.text, borderRadius: 12, padding: desktop ? '10px 16px' : 12,
          fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, boxShadow: th.shadow,
        }}>
          <Icon name="eye" size={16} color={th.accentInk} />
          {desktop && 'Voir le site'}
        </a>
      </AdminPageHeader>

      <ActionRow />

      {/* Réservé aux admins : le backend répond 403 au staff sur ces deux endpoints. */}
      {isClubAdmin(role) && clubId && token && <StartChecklist clubId={clubId} token={token} />}
      {isClubAdmin(role) && clubId && token && <LegalBanner clubId={clubId} token={token} />}
      {clubId && token && <TaskBoard key={clubId} clubId={clubId} token={token} timezone={club?.timezone} compact />}

      {loadError && (
        <div style={{ ...dangerBanner(th), display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <span>Votre journée n’a pas pu être chargée.</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            style={{ font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'inherit', background: 'none', border: 'none', padding: 0, textDecoration: 'underline' }}
          >
            Réessayer
          </button>
        </div>
      )}

      {cashError && (
        <div role="alert" style={{ ...dangerBanner(th), marginBottom: 14 }}>
          Les encaissements n’ont pas pu être chargés.{' '}
          <button type="button" onClick={() => setReloadKey((k) => k + 1)}
            style={{ font: 'inherit', color: 'inherit', background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}>
            Réessayer les encaissements
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${desktop ? 4 : 2}, minmax(0, 1fr))`, gap: 12 }}>
        {/* ⚠️ « — » et non 0 quand rien n'est chargé : un 0 se lirait « journée vide ». */}
        <StatTile compact
          label="Réservations du jour"
          value={data ? confirmed : '—'}
          tone="accent" icon="ticket" tint={NAV_TINTS.quotidien}
          hint={data ? `${pending} en attente` : undefined}
          trend={trendReservations}
        />
        {/* La tuile Occupation disparaît quand le club n'a rien ouvert ce jour-là : « 0 % »
            annoncerait une journée ratée là où il n'y avait rien à vendre. */}
        {(!data || occupation != null) && (
          <StatTile compact
            label="Occupation"
            value={data && occupation != null ? occupation : '—'}
            unit="%" icon="grid" tint={NAV_TINTS.quotidien}
            hint={data && data.summary.capacityMinutes
              ? `${formatMinutes(data.summary.soldMinutes ?? 0)} vendues sur ${formatMinutes(data.summary.capacityMinutes)}`
              : undefined}
            trend={trendOccupation}
          />
        )}
        <StatTile compact
          label="Encaissé net"
          value={cash ? fmtAmount(cash.collected).replace(/\s*€$/, '') : '—'}
          unit="€" tone="good" icon="euro" tint={NAV_TINTS.finances}
          hint={cash ? 'toutes ventes · remboursements déduits' : undefined}
          trend={trendEncaisse}
        />
        <StatTile compact
          label="Reste dû"
          value={data ? fmtAmount(data.summary.outstanding).replace(/\s*€$/, '') : '—'}
          unit="€" tone="due" icon="wallet" tint={NAV_TINTS.finances}
          hint={data ? 'à encaisser aujourd’hui' : undefined}
          trend={trendResteDu}
        />
      </div>
      {prepaidCents != null && prepaidCents !== 0 && (
        <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '10px 0 0' }}>
          Prépayé utilisé ce jour : {fmtEuros(prepaidCents)} · sans nouvel encaissement.
        </p>
      )}

      {/* ⚠️ La période est écrite UNE fois sous la rangée, jamais dans les quatre tuiles.
          `StatTile` ne la porte que dans un `title` — invisible au doigt sur un téléphone —
          et « +1 » sans « par rapport à quoi » ne veut rien dire. Une fois, en clair, et les
          quatre pastilles s'y rapportent. */}
      {hasTrend && (
        <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '10px 0 0' }}>
          Les variations sont comparées à {weekday} dernier.
        </p>
      )}

      {clubId && token && (
        <div style={{ marginTop: 20 }}>
          <DashboardTodo clubId={clubId} token={token} isAdmin={isClubAdmin(role)} outstanding={data?.summary.outstanding} />
        </div>
      )}

      {data && <DashboardNextUp reservations={data.reservations} now={new Date()} timezone={club?.timezone} />}

      {clubId && token && (
        <details open={desktop} style={{ marginTop: 24 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600, color: th.textMute, padding: '12px 0' }}>
            Analyse du club
          </summary>
          <ClubFloor clubId={clubId} token={token} isAdmin={isClubAdmin(role)} />
        </details>
      )}
    </div>
  );
}
