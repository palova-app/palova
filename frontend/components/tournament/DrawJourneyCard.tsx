'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, cardShadow } from '@/lib/theme/theme';
import { LiveDot } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import type { PublicDrawMatch } from '@/lib/api';
import { journeyFor, listTeams, type JourneyStep } from '@/lib/tournament/drawJourney';
import { formatElapsed, liveMinutes } from '@/lib/tournament/tournamentDraw';

/** Repli insensible aux accents (même principe que registrationMatches). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * « Où j'en suis » pour une paire : son parcours tour par tour, son prochain adversaire
 * (résolu ou « le vainqueur de X vs Y »), et la bande de places encore en jeu. Tout est
 * dérivé du payload public — aucune route dédiée.
 */
export function DrawJourneyCard({ matches, focusTeam, onFocusTeam }: {
  matches: PublicDrawMatch[];
  /**
   * Paire surlignée, pilotée par le parent (même repli contrôlé/non-contrôlé que
   * `highlightTeam` dans DrawRounds) : un tap direct dans le tableau doit aussi mettre
   * à jour la sélection affichée ici, pas seulement l'inverse.
   */
  focusTeam?: string | null;
  /** Remonte la paire choisie pour surligner son parcours dans le tableau. */
  onFocusTeam?: (key: string | null) => void;
}) {
  const { th } = useTheme();
  const [query, setQuery] = useState('');
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const selected = focusTeam !== undefined ? focusTeam : localSelected;
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const h = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(h);
  }, []);

  const teams = useMemo(() => listTeams(matches), [matches]);
  const suggestions = useMemo(() => {
    const q = fold(query.trim());
    if (q.length < 2) return [];
    return teams.filter((t) => fold(t.key).includes(q)).slice(0, 6);
  }, [teams, query]);

  const team = teams.find((t) => t.key === selected) ?? null;
  const steps = useMemo(() => (selected ? journeyFor(selected, matches) : []), [selected, matches]);

  const choose = (key: string | null) => {
    setLocalSelected(key);
    setQuery('');
    onFocusTeam?.(key);
  };

  const kicker: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 600, letterSpacing: 0,
    color: th.textMute,
  };

  return (
    <section style={{
      background: th.surface, borderRadius: 18, padding: '16px 18px',
      boxShadow: `${cardShadow('0 6px 18px rgba(24,21,16,0.07)')}, inset 0 0 0 1px ${th.line}`,
    }}>
      <div style={kicker}>Suivre une paire</div>

      <div style={{ position: 'relative', marginTop: 10 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, height: 46,
          background: th.surface2, borderRadius: 12, padding: '0 12px',
        }}>
          <Icon name="search" size={17} color={th.textMute} />
          <input
            value={query} onChange={(e) => setQuery(e.target.value)}
            aria-label="Chercher un joueur" placeholder="Chercher un joueur"
            style={{
              flex: 1, border: 'none', background: 'transparent', outline: 'none',
              fontFamily: th.fontUI, fontSize: 15, color: th.text,
            }}
          />
          {selected && (
            <button type="button" onClick={() => choose(null)} aria-label="Effacer la sélection"
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}>
              <Icon name="x" size={16} color={th.textMute} />
            </button>
          )}
        </div>

        {suggestions.length > 0 && (
          <ul style={{
            position: 'absolute', top: 50, left: 0, right: 0, zIndex: 5, listStyle: 'none',
            margin: 0, padding: 6, background: th.surface, borderRadius: 12,
            boxShadow: `0 12px 28px rgba(24,21,16,0.14), inset 0 0 0 1px ${th.line}`,
          }}>
            {suggestions.map((t) => (
              <li key={t.key}>
                <button type="button" onClick={() => choose(t.key)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 9, width: '100%', textAlign: 'left',
                    border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 9,
                    padding: '9px 10px', fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text,
                    WebkitTapHighlightColor: 'transparent',
                  }}>
                  {t.seed != null && (
                    <SeedBadge seed={t.seed} />
                  )}
                  {t.key}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {team && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 700, color: th.text }}>
              {team.players.join(' / ')}
            </h3>
            {team.seed != null && (
              <SeedBadge seed={team.seed} size={12} style={{ padding: '3px 8px', borderRadius: 6 }} />
            )}
          </div>

          <div style={{ ...kicker, marginTop: 14 }}>Parcours</div>
          <ol style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
            {steps.map((s, i) => (
              <JourneyRow key={s.matchId} step={s} last={i === steps.length - 1} now={now ?? new Date(0)} />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function JourneyRow({ step, last, now }: { step: JourneyStep; last: boolean; now: Date }) {
  const { th } = useTheme();
  const dotColor = step.state === 'DONE'
    ? (step.won ? ACCENTS.emerald : th.textFaint)
    : step.state === 'LIVE' ? ACCENTS.emerald : th.line;

  return (
    <li style={{ display: 'flex', gap: 12, minHeight: 54 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 4 }}>
        <span style={{
          width: 13, height: 13, borderRadius: '50%',
          background: step.state === 'DONE' ? dotColor : 'transparent',
          boxShadow: `inset 0 0 0 2.5px ${dotColor}`,
        }} />
        {!last && <span style={{ flex: 1, width: 2, background: th.line, marginTop: 3 }} />}
      </div>

      <div style={{ flex: 1, minWidth: 0, paddingBottom: 14 }}>
        <div style={{
          fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 600, letterSpacing: 0,
          color: th.textFaint,
        }}>{step.label}</div>

        {step.state === 'DONE' && step.opponent && (
          <div style={{ fontFamily: th.fontUI, fontSize: 14.5, color: th.text, marginTop: 3 }}>
            <span style={{ fontWeight: 700, color: step.won ? ACCENTS.emerald : th.textMute }}>
              {step.won ? 'déf.' : 'battu par'}
            </span>{' '}
            <span style={{ fontWeight: 600 }}>{step.opponent.players.join(' / ')}</span>
            {step.score && (
              <span style={{ marginLeft: 8, fontFamily: th.fontMono, fontWeight: 700, color: th.textMute }}>
                {step.score}
              </span>
            )}
            {step.forfeit && (
              <span style={{ marginLeft: 8, fontSize: 12.5, fontWeight: 700, color: ACCENTS.coral }}>Forfait</span>
            )}
          </div>
        )}

        {step.state !== 'DONE' && (
          <div style={{
            marginTop: 6, background: th.surface2, borderRadius: 12, padding: '10px 12px',
          }}>
            <div style={{
              fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 600, letterSpacing: 0,
              color: th.textFaint,
            }}>
              {step.state === 'LIVE' ? 'En cours' : 'Prochain adversaire'}
            </div>
            <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text, marginTop: 4 }}>
              {step.opponent
                ? step.opponent.players.join(' / ')
                : step.pendingFrom
                  ? <>le vainqueur de <strong>{step.pendingFrom.teams.map((p) => p.join(' / ')).join(' vs ')}</strong></>
                  : 'À déterminer'}
            </div>
            {step.state === 'LIVE' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 6 }}>
                <LiveDot size={8} />
                <span style={{ fontFamily: th.fontMono, fontSize: 12.5, fontWeight: 700, color: ACCENTS.emerald }}>
                  {formatElapsed(liveMinutes(step.startedAt, now))}
                </span>
                {step.courtLabel && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute }}>
                    · {step.courtLabel}
                  </span>
                )}
              </div>
            )}
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 6 }}>
              Joue les places {step.bracketFrom} à {step.bracketTo}.
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
