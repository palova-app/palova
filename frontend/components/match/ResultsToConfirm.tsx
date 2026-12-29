'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, MatchToConfirm } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { colorForSeed } from '@/lib/theme/playerColors';
import { Avatar } from '@/components/ui/Avatar';
import { Chip } from '@/components/ui/atoms';
import { PlayerLink } from '@/components/player/PlayerLink';
import { MatchResultModal } from '@/components/match/MatchResultModal';
import { teamRows, teamNameParts, scoreSummary } from '@/lib/match/resultsToConfirm';

function TeamNames({ team, allPlayers }: { team: Parameters<typeof teamNameParts>[0]; allPlayers: Parameters<typeof teamNameParts>[1] }) {
  return (
    <span>
      {teamNameParts(team, allPlayers).map((part, i) => (
        <span key={part.userId}>
          {i > 0 && ' & '}
          <PlayerLink userId={part.userId}>{part.label}</PlayerLink>
        </span>
      ))}
    </span>
  );
}

function fmtWhen(iso: string, tz: string): string {
  const date = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
  const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso)).replace(':', 'h');
  return `${date} · ${hour}`;
}

/**
 * Ce qui arrive à l'échéance : sans désaccord le score est validé d'office ; si les deux
 * équipes ont proposé un score, le match est annulé (le club n'arbitre plus, 2026-09-22).
 * ⚠️ Avec l'HEURE : c'est l'instant où le score devient définitif, et la fenêtre ne dure que
 * 24 h. Réduite au jour, l'échéance laissait croire qu'on avait la journée entière.
 */
function fmtDeadline(iso: string, tz: string): string {
  const at = new Date(iso);
  const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: tz }).format(at);
  const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(at).replace(':', 'h');
  return `${date} · ${hour}`;
}

// Prompt personnel « Résultats à confirmer » : miroir de ResultsToRecord pour les matchs PENDING
// où quelqu'un d'autre a saisi le score et où ma confirmation est encore PENDING. « Confirmer »
// valide en 1 tap ; « Autre score » ouvre la feuille de score pour proposer le sien — c'est la
// seule réponse à un désaccord, le club n'arbitre plus. Rendu null si rien
// à confirmer. `clubSlug` restreint au club courant ; `onChanged` rafraîchit le parent.
export function ResultsToConfirm({ token, clubSlug, onChanged }: {
  token: string | null;
  clubSlug?: string;
  onChanged?: () => void;
}) {
  const { th } = useTheme();
  const [rows, setRows] = useState<MatchToConfirm[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  /** Match dont on retouche le score. La feuille s'ouvre en mode « manches seulement ». */
  const [correcting, setCorrecting] = useState<MatchToConfirm | null>(null);

  const reload = useCallback(() => {
    if (!token) { setRows([]); return; }
    api.getMatchesToConfirm(token)
      .then((r) => setRows(clubSlug ? r.filter((m) => m.club.slug === clubSlug) : r))
      .catch(() => setRows([]));
  }, [token, clubSlug]);

  useEffect(() => { reload(); }, [reload]);

  const confirm = async (matchId: string) => {
    if (!token) return;
    setBusy(matchId);
    try { await api.confirmMatch(matchId, token); reload(); onChanged?.(); }
    finally { setBusy(null); }
  };

  if (!token || rows.length === 0) return null;

  const kicker = {
    fontFamily: th.fontUI, fontSize: 10.5, letterSpacing: '2.2px',
    textTransform: 'uppercase' as const, fontWeight: 700, color: th.textMute,
  };

  return (
    <div style={{ padding: '18px 20px 0' }}>
      <div style={{ background: th.surface, borderRadius: 18, boxShadow: th.shadow, overflow: 'hidden' }}>
        <div style={{ padding: '13px 18px 11px' }}>
          <span style={kicker}>
            {rows.length > 1 ? `Résultats à confirmer · ${rows.length}` : 'Résultat à confirmer'}
          </span>
        </div>

        {rows.map((m) => {
          const [team1, team2] = teamRows(m.players);
          const avatars = [...team1, ...team2];
          const metaParts = [scoreSummary(m.sets)];
          if (m.resourceName) metaParts.push(m.resourceName);
          metaParts.push(fmtWhen(m.playedAt, m.club.timezone));
          const due = fmtDeadline(m.confirmDeadline, m.club.timezone);
          metaParts.push(m.disputedAt ? `Sans accord, annulé le ${due}` : `Validé d'office le ${due}`);

          // `results-row-2` = plusieurs boutons → ils descendent sur leur propre ligne en mobile.
          return (
            <div key={m.matchId} className="results-row results-row-2" style={{ padding: '11px 18px', borderTop: `1px solid ${th.line}` }}>
              <span className="results-avatars">
                {avatars.map((p, i) => (
                  <span key={p.userId} style={{
                    marginLeft: i === 0 ? 0 : -7, borderRadius: '50%',
                    border: `2px solid ${th.surface}`, display: 'flex', flexShrink: 0,
                  }}>
                    <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={p.avatarUrl} size={26} color={colorForSeed(p.userId)} />
                  </span>
                ))}
              </span>

              <div className="results-text">
                <div style={{
                  fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, color: th.text, lineHeight: 1.4,
                }}>
                  <TeamNames team={team1} allPlayers={m.players} />
                  <span style={{ color: th.textFaint, fontWeight: 600, fontSize: 11.5, margin: '0 6px' }}>vs</span>
                  <TeamNames team={team2} allPlayers={m.players} />
                </div>
                <div style={{
                  fontFamily: th.fontMono, fontSize: 11, color: th.textMute, marginTop: 2,
                  lineHeight: 1.5,
                }}>
                  {metaParts.join(' · ')}
                </div>
              </div>

              {/* ⚠️ Les pastilles vivent dans LEUR groupe (`results-btns`) : la chip
                  « Amicale » partageait sinon leur rangée et poussait un bouton seul sur une
                  2e ligne. Le rembourrage est en CSS, pas ici — en style inline il
                  gagnerait sur la règle qui les resserre sous 620 px. */}
              <div className="results-actions">
                {m.competitive === false && <Chip tone="line">Amicale</Chip>}
                <div className="results-btns">
                  <button type="button" className="results-btn" disabled={busy === m.matchId} onClick={() => confirm(m.matchId)} style={{
                    border: 'none', cursor: 'pointer', borderRadius: 99,
                    background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
                    opacity: busy === m.matchId ? 0.5 : 1,
                  }}>
                    Confirmer
                  </button>
                  {/* Pas d'accord : on propose son score, l'autre équipe confirme ou répond.
                      L'action primaire reste Confirmer. */}
                  <button type="button" className="results-btn" disabled={busy === m.matchId} onClick={() => setCorrecting(m)} style={{
                    border: 'none', cursor: 'pointer', borderRadius: 99,
                    background: th.surface2, color: th.text, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
                    opacity: busy === m.matchId ? 0.5 : 1,
                  }}>
                    Autre score
                  </button>
                </div>
              </div>

            </div>
          );
        })}
      </div>
      {/* ⚠️ La feuille poste sur `correctMatchId` : `reservationId` ne lui sert pas, et ce
          payload ne le porte pas. */}
      {correcting && (
        <MatchResultModal
          reservationId=""
          correctMatchId={correcting.matchId}
          initialSets={correcting.sets}
          players={correcting.players.map((p) => ({
            userId: p.userId, firstName: p.firstName, lastName: p.lastName, avatarUrl: p.avatarUrl,
          }))}
          initialTeams={Object.fromEntries(correcting.players.map((p) => [p.userId, p.team]))}
          token={token}
          onClose={() => setCorrecting(null)}
          onSaved={() => { setCorrecting(null); reload(); onChanged?.(); }}
        />
      )}
    </div>
  );
}
