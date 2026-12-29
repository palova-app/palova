'use client';
import type { CSSProperties, ReactNode } from 'react';
import { deadlineCountdown } from '@/lib/tournament/tournament';
import type { contactLinks } from '@/lib/tournament/refereeContact';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, blend, contrastRatio, inkOn, shade } from '@/lib/theme/theme';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { activityVariables } from '@/lib/theme/activityTheme';
import { LIVE, tournoiPaper } from '@/lib/tournament/tournamentTheme';
import { CardStripe } from '@/components/ui/atoms';
import { Icon, IconName } from '@/components/ui/Icon';

export interface ActivityFact { icon: IconName; label: string; value: string }
export interface ActivityHost {
  icon: IconName;
  label: string;
  name: string;
  links: ReturnType<typeof contactLinks>;
  /** Passé seulement quand la messagerie est ouverte ET que la page autorise le contact. */
  onContact?: () => void;
}

function countdownLabel(text: string): string {
  return text.startsWith('J-') ? `Clôture ${text}` : text.replace(/^Plus que\b/, 'Clôture dans');
}

/**
 * **L'en-tête de la fiche publique d'une activité** — tournoi (`TournamentHero`) et event
 * (`EventHero`) le montent tous les deux, sur la coquille `PlayerPage`.
 *
 * ⚠️ UN seul dessin pour toutes les activités (décision d'Emil du 2026-09-30 : « reprendre le
 * graphisme de la page du tournoi pour toutes les autres activités »). Seules changent la
 * COULEUR — celle du type d'activité dans l'agenda (`agendaKindMeta`), chaque type garde la
 * sienne — et le liseré du haut, que seul le tournoi porte (`stripe`).
 * ⚠️ Styles portés par les classes `tp-*` de `PlayerPage` : hors de cette coquille, le bloc
 * perd sa mise en page.
 */
export function ActivityHero({
  accent, stripe = false, pills, strongIcon, live, deadline, now, title, clubName, startTime, timezone,
  counter, places, ratio, facts, host, testId, dateAction,
}: {
  accent: string;
  stripe?: boolean;
  pills: { label: string; strong?: boolean }[];
  strongIcon: IconName;
  live?: string | null;
  deadline: string;
  now: Date | null;
  title: string;
  clubName: string;
  startTime: string;
  timezone: string;
  counter: string;
  places: { text: string; urgent: boolean } | null;
  ratio: number | null;
  facts: ActivityFact[];
  host?: ActivityHost | null;
  testId?: string;
  dateAction?: ReactNode;
}) {
  const { th } = useTheme();
  const paper = tournoiPaper(th.mode);
  const night = th.mode === 'floodlit';
  const countdown = now ? deadlineCountdown(deadline, now) : null;
  const heroBg = th.bgElev;
  // La couleur sert aussi d'ENCRE (date, liens) : foncée seulement quand, brute, elle ne se
  // lirait pas — le vert des events fait 2,7:1 sur fond clair, le bleu du tournoi passe tel quel.
  const accentInk = contrastRatio(accent, heroBg) >= 4.5 ? accent : shade(accent, night ? 1 : 0.58);
  const startDateLabel = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: timezone,
  }).format(new Date(startTime));

  const chip: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8,
    fontFamily: th.fontUI, fontSize: 12, fontWeight: 650, lineHeight: 1.4,
  };

  return (
    <header className="tp-hero" data-testid={testId} style={{
      ...activityVariables(th, accent),
      color: paper.ink,
      background: `var(--tp-hero-surface, ${heroBg})`,
    }}>
      {stripe && <CardStripe color={accent} />}
      <div className="tp-hero-main" style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
        <ActivityDate startTime={startTime} timezone={timezone} accent={accent} />
        <div className="tp-hero-copy" style={{ minWidth: 0, flex: 1 }}>
          <div className="tp-badges">
            {pills.map((p) => (
              <span key={p.label} style={{
                ...chip,
                background: p.strong ? accent : blend(accent, th.bg, night ? 0.12 : 0.04),
                color: p.strong ? inkOn(accent) : paper.ink,
                boxShadow: p.strong ? 'none' : `inset 0 0 0 1px ${th.line}`,
              }}>
                {p.strong && <Icon name={strongIcon} size={13} color={inkOn(accent)} />}
                {p.label}
              </span>
            ))}
            {live ? (
              <>
                <span style={{ ...chip, background: LIVE, color: inkOn(LIVE), fontWeight: 700 }}>
                  <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: inkOn(LIVE) }} />
                  En direct
                </span>
                <span style={{ fontSize: 13, fontWeight: 600, color: paper.ink }}>{live}</span>
              </>
            ) : countdown && (
              <span style={{
                ...chip, background: countdown.urgent ? ACCENTS.coral : paper.veil,
                color: countdown.urgent ? inkOn(ACCENTS.coral) : paper.ink,
                boxShadow: countdown.urgent ? 'none' : `inset 0 0 0 1px ${th.line}`,
              }}>
                <Icon name="clock" size={13} color={countdown.urgent ? inkOn(ACCENTS.coral) : paper.ink} />
                {countdownLabel(countdown.text)}
              </span>
            )}
          </div>
          <h1 className="tp-title" style={{ color: paper.ink }}>{title}</h1>
          <div className="tp-location-row">
            <p className="tp-location">
              <Icon name="pin" size={16} />{clubName}
            </p>
            <time className="tp-date" dateTime={startTime} style={{ color: accentInk }}>
              <Icon name="calendar" size={16} />{startDateLabel}
            </time>
            {dateAction}
          </div>
          <div className="tp-capacity">
            <div className="tp-capacity-label">
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 650 }}>{counter}</span>
              {places && <span style={{ color: places.urgent ? th.danger : paper.ink }}>{places.text}</span>}
            </div>
            {ratio != null && (
              <div style={{ height: 5, borderRadius: 999, background: blend(accent, th.bg, night ? 0.35 : 0.18), overflow: 'hidden' }}>
                <div data-testid="hero-fill" className="tp-fill" style={{
                  height: '100%', borderRadius: 999, background: accent,
                  width: now ? `${Math.round(ratio * 100)}%` : 0,
                }} />
              </div>
            )}
          </div>
        </div>
      </div>

      <dl className="tp-facts">
        {facts.map((f) => (
          <div key={f.label} className="tp-fact">
            <dt style={{ color: paper.inkMuted }}>
              <span className="tp-fact-icon" aria-hidden="true"><Icon name={f.icon} size={15} /></span>{f.label}
            </dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      {host && (
        <dl className="tp-referee">
          <dt style={{ color: paper.inkMuted }}><span className="tp-fact-icon" aria-hidden="true"><Icon name={host.icon} size={15} /></span>{host.label}</dt>
          <dd>
            <span>{host.name}</span>
            {host.links.map((l) => (
              <a key={l.href} href={l.href} style={{ color: accentInk, whiteSpace: l.nowrap ? 'nowrap' : undefined }}>{l.label}</a>
            ))}
            {host.onContact && (
              <button type="button" onClick={host.onContact} style={{
                border: `1px solid ${paper.rule}`, cursor: 'pointer', borderRadius: 8, padding: '7px 12px',
                background: paper.veil, fontFamily: th.fontUI, fontSize: 13, fontWeight: 650, color: paper.ink,
              }}>Contacter</button>
            )}
          </dd>
        </dl>
      )}
    </header>
  );
}
