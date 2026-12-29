'use client';
import { activityTint } from '@/lib/theme/activityTheme';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { MemberHistory } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { DayHourHeatmap } from '@/components/admin/stats/DayHourHeatmap';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ColumnChart, ChartLegend, Sparkline, SplitBar, RankBars, ChartNote } from '@/components/admin/stats/MiniCharts';
import {
  activityByMonth, playedWith, organizerShare, averageDurationMin, hourBands, peakSlot,
  weeklyRhythm, comparePeriods, durationLabel, hourLabel,
} from '@/lib/admin/memberInsights';
import {
  cancellationLabel, weekdayLabel, RESERVATION_TYPE_LABELS,
  type ReservationType, type ReservationFilterState,
} from '@/lib/admin/memberStats';
import { MemberReservationsTable } from '@/components/admin/members/MemberReservationsTable';
import { DetailPanel as Panel } from '@/components/admin/members/memberCardUi';

/**
 * Onglet « Activité » de la fiche membre : COMMENT il joue.
 *
 * ⚠️ **Aucun montant ici.** L'argent a son onglet ; les mêmes euros écrits dans deux onglets
 * finiraient par diverger de cadrage (l'un hors annulées, l'autre non) et par se contredire à
 * l'écran. Ici on compte des sorties, des créneaux, des partenaires.
 * ⚠️ Tout est dérivé de l'historique DÉJÀ servi (`lib/admin/memberInsights`) : pas un appel de plus,
 * et jamais un total refait par-dessus celui du serveur (`counts`, `loyalty`).
 */


export function MemberActivityTab({
  data, now, filter, onFilter,
}: {
  data: MemberHistory;
  now: Date;
  filter: ReservationFilterState;
  onFilter: (next: ReservationFilterState) => void;
}) {
  const { th } = useTheme();
  const TYPE_TINTS: Record<string, string> = {
    COURT: ACCENTS.blue, COACHING: activityTint('lesson', th.mode, th.text),
    TOURNAMENT: activityTint('tournament', th.mode, th.text), EVENT: activityTint('event', th.mode, th.text),
  };
  const { counts, loyalty, favorites, reservations, heatmap } = data;

  const months = activityByMonth(reservations, now, 12);
  const partners = playedWith(reservations, data.member.userId, 6);
  const role = organizerShare(reservations);
  const avgDuration = averageDurationMin(reservations);
  const bands = hourBands(heatmap);
  const peak = peakSlot(heatmap);
  const rhythm = weeklyRhythm(reservations, now, 14);
  const trend = comparePeriods(reservations, now, 90);

  // Taux d'honneur : ce qu'il joue de ce qu'il réserve. Le complément exact du taux
  // d'annulation servi (`loyalty.cancellationRate`) — on ne recompte rien, on l'écrit dans
  // le sens qui intéresse le comptoir.
  const honored = Math.round((1 - loyalty.cancellationRate) * 100);

  const byType = (['COURT', 'COACHING', 'TOURNAMENT', 'EVENT'] as ReservationType[])
    .map((t) => ({
      key: t, label: RESERVATION_TYPE_LABELS[t], color: TYPE_TINTS[t],
      value: reservations.filter((r) => r.type === t && r.status !== 'CANCELLED').length,
    }))
    .filter((s) => s.value > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TileRow>
        <StatTile
          label="Réservations" value={counts.total} icon="calendar" tone="accent"
          hint={<>{counts.confirmed} confirmée{counts.confirmed > 1 ? 's' : ''} · {counts.upcoming} à venir</>}
          chart={months.length > 2 ? (
            <Sparkline values={months.map((m) => m.confirmed)} label={`Réservations par mois sur ${months.length} mois`} />
          ) : undefined}
        />
        <StatTile
          label="Rythme" value={loyalty.playsPerMonth} unit="/ mois" icon="repeat" tint={ACCENTS.cyan}
          hint={<>{trend.plays.current} sortie{trend.plays.current > 1 ? 's' : ''} sur 90 jours</>}
          trend={trend.plays.deltaPct != null ? {
            value: `${Math.abs(trend.plays.deltaPct)} %`, up: trend.plays.deltaPct >= 0, since: 'vs 90 j précédents',
          } : undefined}
        />
        <StatTile
          label="Régularité" value={rhythm.activeWeeks} unit={`/ ${rhythm.cells.length} sem.`} icon="grid" tint={ACCENTS.violet}
          hint={rhythm.currentStreak > 0
            ? <>{rhythm.currentStreak} semaine{rhythm.currentStreak > 1 ? 's' : ''} d’affilée · record {rhythm.bestStreak}</>
            : <>Aucune série en cours</>}
        />
        <StatTile
          label="Honorées" value={`${honored} %`} icon="check" tint={ACCENTS.emerald}
          tone={honored < 70 ? 'danger' : 'neutral'}
          hint={<>{counts.cancelled} annulée{counts.cancelled > 1 ? 's' : ''}{counts.lateCancelled > 0 ? ` dont ${counts.lateCancelled} tardive${counts.lateCancelled > 1 ? 's' : ''}` : ''}</>}
        />
        <StatTile
          label="Annulations tardives" value={counts.lateCancelled} icon="clock" tint={ACCENTS.coral}
          tone={counts.lateCancelled > 0 ? 'danger' : 'neutral'}
          hint={<>{cancellationLabel(loyalty.cancellationRate)} du total · hors délai d’annulation</>}
        />
        <StatTile
          label="Absences estimées" value={counts.noShow} icon="eyeOff" tint={ACCENTS.apricot}
          hint="créneau passé, facturable, jamais réglé"
        />
        {/* ⚠️ L'indice vaut EXACTEMENT « aucun » quand rien n'a été facturé : c'est ce que la
            suite de tests cible, et surtout c'est la seule forme qui ne laisse pas croire à
            une récidive en lisant vite. */}
        <StatTile
          label="No-show facturés" value={counts.noShowCharged} icon="bolt" tint={ACCENTS.coral}
          tone={counts.noShowCharged > 0 ? 'danger' : 'neutral'}
          hint={data.noShowChargedLastAt
            ? `dernier le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(data.noShowChargedLastAt))}`
            : 'aucun'}
        />
      </TileRow>

      {/* ⚠️ Le repère du graphe porte le MÊME chiffre que la tuile « Rythme » (celui du serveur,
          calculé sur ses mois actifs) : une deuxième moyenne, prise sur les seules colonnes
          affichées, se lirait comme une contradiction à 200 px d'écart. Une notion, un chiffre. */}
      <Panel title="Rythme mois par mois" tint={ACCENTS.blue}>
        <ColumnChart
          data={months.map((m) => ({
            key: m.key, label: m.label,
            title: `${m.label} : ${m.confirmed} confirmée${m.confirmed > 1 ? 's' : ''}${m.cancelled > 0 ? `, ${m.cancelled} annulée${m.cancelled > 1 ? 's' : ''}` : ''}`,
            parts: [
              { key: 'confirmed', value: m.confirmed, color: th.accent, label: 'Confirmées' },
              { key: 'cancelled', value: m.cancelled, color: ACCENTS.coral, label: 'Annulées' },
            ],
          }))}
          formatValue={(v) => `${v}`}
          average={loyalty.playsPerMonth > 0 ? loyalty.playsPerMonth : null}
          averageLabel={`moy. ${loyalty.playsPerMonth}/mois`}
          emptyLabel="Aucune réservation sur la période."
        />
        <ChartLegend items={[
          { key: 'c', label: 'Confirmées', color: th.accent },
          { key: 'x', label: 'Annulées', color: ACCENTS.coral },
        ]} />
      </Panel>

      <div className="mb-split">
        <Panel title="Habitudes de jeu" tint={ACCENTS.cyan}>
          <DayHourHeatmap matrix={heatmap} />
          <div style={{ marginTop: 16 }}>
            <SplitBar
              slices={bands.map((b) => ({
                key: b.key, label: b.label, value: b.count,
                color: b.key === 'matin' ? ACCENTS.cyan : b.key === 'apresmidi' ? ACCENTS.apricot : ACCENTS.blue,
                display: `${b.count}`,
              }))}
              emptyLabel="Pas encore d’habitude repérable."
            />
          </div>
          {peak && (
            <div style={{ marginTop: 14 }}>
              <ChartNote>
                <span aria-hidden>🎯</span>
                <span>
                  Son créneau, c’est <strong>{weekdayLabel(peak.weekday)} {hourLabel(peak.hour)}</strong>
                  {peak.count > 1 ? <> — {peak.count} fois</> : null}
                  {favorites.resource ? <>, le plus souvent sur <strong>{favorites.resource.name}</strong></> : null}
                  {avgDuration != null ? <>, pour <strong>{durationLabel(avgDuration)}</strong> de jeu</> : null}.
                </span>
              </ChartNote>
            </div>
          )}
        </Panel>

        <Panel title="Avec qui il joue" tint={ACCENTS.violet}>
          <RankBars
            color={ACCENTS.violet}
            rows={partners.map((p) => ({
              key: p.userId, label: `${p.firstName} ${p.lastName}`, value: p.played,
              display: `${p.played}`,
              note: `dernière fois le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(p.lastAt))}`,
              avatar: <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={null} size={30} color={colorForSeed(p.userId)} />,
            }))}
            emptyLabel="Il n’a encore joué avec personne d’enregistré au club."
          />
          {partners.length > 0 && (
            <div style={{ marginTop: 14, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
              Compté sur les réservations partagées au club — pas sur les scores saisis.
              {role.pct != null && (
                <> Il <strong style={{ color: th.text }}>{role.pct >= 60 ? 'organise' : role.pct <= 40 ? 'rejoint' : 'organise et rejoint'}</strong> : {role.organized} réservation{role.organized > 1 ? 's' : ''} à son initiative, {role.joined} en invité.</>
              )}
            </div>
          )}
        </Panel>
      </div>

      {byType.length > 1 && (
        <Panel title="Ce qu’il réserve" tint={ACCENTS.apricot}>
          <SplitBar slices={byType} />
        </Panel>
      )}

      <Panel title="Historique des réservations" tint={ACCENTS.blue}>
        <MemberReservationsTable data={data} filter={filter} onFilter={onFilter} />
      </Panel>
    </div>
  );
}
