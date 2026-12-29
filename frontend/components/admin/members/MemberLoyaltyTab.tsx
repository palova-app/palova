'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, tintInk } from '@/lib/theme/theme';
import { MemberHistory } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ScoreDial, FactorBar, WeekStrip, ChartNote } from '@/components/admin/stats/MiniCharts';
import { DetailPanel as Panel } from '@/components/admin/members/memberCardUi';
import {
  engagement, weeklyRhythm, visitRhythm, comparePeriods, milestones,
  type EngagementBand,
} from '@/lib/admin/memberInsights';
import { tenureLabel, lastVisitLabel, cancellationLabel } from '@/lib/admin/memberStats';

/**
 * Onglet « Fidélité » de la fiche membre : VA-T-IL RESTER, et que faire.
 *
 * Il tenait en quatre chiffres et une phrase. Il porte maintenant une note d'engagement — et
 * surtout ce qui la compose, un conseil écrit en toutes lettres, la régularité semaine par
 * semaine, le rythme de visite et les jalons.
 *
 * ⚠️ **La note n'apparaît JAMAIS seule** : ses quatre facteurs sont rendus à côté d'elle avec
 * leur valeur en clair. Un score opaque dans un back-office est un score qu'on n'ose pas
 * utiliser — et qu'on soupçonne dès qu'il déplaît.
 * ⚠️ **La bande (« pilier », « en sommeil »…) ne se déduit pas de la note** : cf. `engagement()`.
 */

const BAND_TINT: Record<EngagementBand, string> = {
  pilier: ACCENTS.emerald,
  solide: ACCENTS.blue,
  nouveau: ACCENTS.cyan,
  endormi: ACCENTS.apricot,
  risque: ACCENTS.coral,
};

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

export function MemberLoyaltyTab({ data, now }: { data: MemberHistory; now: Date }) {
  const { th } = useTheme();
  const { loyalty, counts, member } = data;

  const score = engagement({
    playsPerMonth: loyalty.playsPerMonth,
    tenureDays: loyalty.tenureDays,
    daysSinceLastVisit: loyalty.daysSinceLastVisit,
    cancellationRate: loyalty.cancellationRate,
    hasSubscription: data.subscription != null,
    hasPackage: member.hasActivePackage,
    upcoming: counts.upcoming,
  });
  const tint = BAND_TINT[score.band];
  const rhythm = weeklyRhythm(data.reservations, now, 14);
  const visits = visitRhythm(data.reservations, now);
  // ⚠️ Le RETARD se calcule sur le compteur du SERVEUR (`loyalty.daysSinceLastVisit`), pas sur
  // celui du module : le serveur compte depuis l'instant de la dernière partie, le module
  // depuis le JOUR calendaire — un jour d'écart, et la tuile « Dernière visite » (12 j)
  // contredisait « 11 j de retard sur un rythme de 2 j » posée à 30 px d'elle.
  const overdueDays = visits.typicalGapDays != null && loyalty.daysSinceLastVisit != null
    && loyalty.daysSinceLastVisit > visits.typicalGapDays
    ? loyalty.daysSinceLastVisit - visits.typicalGapDays
    : null;
  const trend = comparePeriods(data.reservations, now, 90);
  const steps = milestones(counts.confirmed, loyalty.tenureDays, now, member.since);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Panel title="Où il en est" tint={tint}>
        <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <ScoreDial score={score.score} color={tint} caption={score.label} />
          <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 14, lineHeight: 1.55, color: th.text }}>
              {score.advice}
            </p>
            {/* ⚠️ Jauges BORNÉES (même règle que les barres sets/jeux du bilan joueur) :
                laissées libres, elles traversaient 740 px de carte et rejetaient leur valeur
                si loin du libellé qu'on ne lisait plus la ligne d'un coup d'œil. */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11, maxWidth: 460 }}>
              {score.factors.map((f) => (
                <FactorBar key={f.key} label={f.label} pct={f.pct} detail={f.detail} color={tint} />
              ))}
            </div>
            <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, lineHeight: 1.45 }}>
              Note calculée sur ces quatre facteurs : fraîcheur 35 %, assiduité 30 %, ancrage 20 %,
              fiabilité 15 %. Elle n’est pas un jugement — c’est un ordre de relance.
            </span>
          </div>
        </div>
      </Panel>

      <TileRow>
        <StatTile
          label="Ancienneté" value={tenureLabel(loyalty.tenureDays)} icon="flag" tone="accent"
          hint={<>membre depuis le {fmtDate(member.since)}</>}
        />
        {/* La valeur reste un CHIFFRE (« 12 j ») : « Vu il y a 12 j » en 30 px se replie sur
            deux lignes dans une tuile de téléphone. La phrase complète vit dans l'indice. */}
        <StatTile
          label="Dernière visite"
          value={loyalty.daysSinceLastVisit != null ? `${Math.max(0, loyalty.daysSinceLastVisit)} j` : 'Jamais'}
          icon="clock" tint={ACCENTS.apricot}
          tone={loyalty.atRisk ? 'danger' : 'neutral'}
          hint={loyalty.lastVisitAt
            ? <>{lastVisitLabel(loyalty.daysSinceLastVisit)} · {fmtDate(loyalty.lastVisitAt)}</>
            : 'aucune partie jouée'}
        />
        <StatTile
          label="Fréquence" value={loyalty.playsPerMonth} unit="/ mois" icon="repeat" tint={ACCENTS.cyan}
          hint={<>{visits.visits} jour{visits.visits > 1 ? 's' : ''} de jeu au total</>}
          trend={trend.plays.deltaPct != null ? {
            value: `${Math.abs(trend.plays.deltaPct)} %`, up: trend.plays.deltaPct >= 0, since: 'vs 90 j précédents',
          } : undefined}
        />
        <StatTile
          label="Son rythme" value={visits.typicalGapDays != null ? `${visits.typicalGapDays} j` : '—'} icon="calendar"
          tint={ACCENTS.violet}
          hint={visits.typicalGapDays != null
            ? <>entre deux venues, d’habitude{overdueDays != null ? <> · <strong style={{ color: th.danger }}>{overdueDays} j de retard</strong></> : null}</>
            : 'pas encore de rythme mesurable'}
        />
        <StatTile
          label="Taux d’annulation" value={cancellationLabel(loyalty.cancellationRate)} icon="x" tint={ACCENTS.coral}
          tone={loyalty.cancellationRate > 0.3 ? 'danger' : 'neutral'}
          hint={<>{counts.cancelled} sur {counts.confirmed + counts.cancelled} réservations</>}
        />
      </TileRow>

      <Panel
        title="Sa régularité"
        tint={ACCENTS.violet}
        action={(
          <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
            {rhythm.activeWeeks} semaine{rhythm.activeWeeks > 1 ? 's' : ''} jouée{rhythm.activeWeeks > 1 ? 's' : ''} sur {rhythm.cells.length}
          </span>
        )}
      >
        <WeekStrip cells={rhythm.cells} label={`${rhythm.cells.length} dernières semaines`} />
        <div style={{ marginTop: 14, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Fact
            icon="bolt"
            label={rhythm.currentStreak > 0
              ? `${rhythm.currentStreak} semaine${rhythm.currentStreak > 1 ? 's' : ''} d’affilée`
              : 'Série interrompue'}
            tint={rhythm.currentStreak > 0 ? ACCENTS.emerald : ACCENTS.coral}
          />
          <Fact icon="trophy" label={`Record : ${rhythm.bestStreak} d’affilée`} tint={ACCENTS.violet} />
          <Fact
            icon="chart"
            label={`${trend.plays.current} sortie${trend.plays.current > 1 ? 's' : ''} sur 90 j` +
              (trend.plays.previous > 0 ? ` · ${trend.plays.previous} aux 90 j d’avant` : '')}
            tint={ACCENTS.blue}
          />
        </div>
      </Panel>

      <div className="mb-split">
        <Panel title="Son histoire au club" tint={ACCENTS.blue}>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 0 }}>
            <TimelineRow icon="user" title="Inscrit au club" detail={fmtDate(member.since)} tint={ACCENTS.blue} />
            {loyalty.firstVisitAt && (
              <TimelineRow icon="ball" title="Première partie" detail={fmtDate(loyalty.firstVisitAt)} tint={ACCENTS.cyan} />
            )}
            {data.subscription && (
              <TimelineRow
                icon="ticket" title={`Abonné · ${data.subscription.planName}`}
                detail={`jusqu’au ${fmtDate(data.subscription.expiresAt)}`} tint={ACCENTS.violet}
              />
            )}
            {loyalty.lastVisitAt && (
              <TimelineRow
                icon="clock" title="Dernière partie" detail={fmtDate(loyalty.lastVisitAt)}
                tint={loyalty.atRisk ? ACCENTS.coral : ACCENTS.emerald} last
              />
            )}
          </ol>
          {!loyalty.firstVisitAt && (
            <div style={{ marginTop: 14 }}>
              <ChartNote tone="warn">
                <span aria-hidden>⚠</span>
                <span>Aucune partie confirmée depuis son inscription.</span>
              </ChartNote>
            </div>
          )}
        </Panel>

        <Panel title="Jalons" tint={ACCENTS.apricot}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {steps.map((s) => (
              <li key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span aria-hidden style={{
                  width: 26, height: 26, borderRadius: 9, flexShrink: 0,
                  background: s.done ? ACCENTS.emerald : th.surface2,
                  boxShadow: s.done ? 'none' : `inset 0 0 0 1px ${th.line}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name={s.done ? 'check' : 'clock'} size={14} color={s.done ? '#fff' : th.textFaint} />
                </span>
                <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: s.done ? th.text : th.textMute }}>
                  {s.label}
                </span>
                <span style={{ marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>{s.hint}</span>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: 14, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
            De quoi ouvrir une conversation au comptoir — « c’était votre {counts.confirmed}ᵉ » —, pas un
            système de points.
          </div>
        </Panel>
      </div>
    </div>
  );
}

/** Pastille de fait : glyphe teinté + phrase. Le sens est dans le texte, jamais dans la seule couleur. */
function Fact({ icon, label, tint }: { icon: 'bolt' | 'trophy' | 'chart'; label: string; tint: string }) {
  const { th } = useTheme();
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 7, borderRadius: 999,
      padding: '6px 13px', background: `${tint}1c`, boxShadow: `inset 0 0 0 1px ${tint}33`,
      fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text,
    }}>
      <Icon name={icon} size={14} color={tintInk(th.mode, tint)} />
      {label}
    </span>
  );
}

/** Ligne de frise : pastille + filet vertical, pour que les dates se lisent comme une suite. */
function TimelineRow({
  icon, title, detail, tint, last,
}: { icon: 'user' | 'ball' | 'ticket' | 'clock'; title: string; detail: string; tint: string; last?: boolean }) {
  const { th } = useTheme();
  return (
    <li style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
      <span aria-hidden style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
        <span style={{
          width: 28, height: 28, borderRadius: 10, background: `${tint}24`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon name={icon} size={15} color={tintInk(th.mode, tint)} />
        </span>
        {!last && <span style={{ flex: 1, width: 2, background: th.line, minHeight: 14 }} />}
      </span>
      <span style={{ paddingBottom: last ? 0 : 14, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text }}>{title}</span>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>{detail}</span>
      </span>
    </li>
  );
}
