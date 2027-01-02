'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { dangerBanner } from '@/lib/theme/theme';
import type { FftRankingState, FftEntryView } from '@/lib/api';
import { fftMonthLabel, fftRankLabel } from '@/lib/tournament/fftRanking';
import { FftRankingBadge } from './FftRankingBadge';
import { CardKicker } from '@/components/profile/CardKicker';

const ERR: Record<string, string> = {
  FFT_CANDIDATE_AMBIGUOUS: 'Deux joueurs portent ce nom dans cette ligue : impossible de choisir sans numéro de licence.',
  FFT_LINK_OWNED_BY_PLAYER: 'Le joueur a confirmé lui-même ce classement : le club ne peut pas le changer.',
  FFT_CANDIDATE_NOT_FOUND: "Cette ligne n'est plus dans le dernier classement.",
  FFT_SEX_REQUIRED: 'Le sexe doit être renseigné.',
};

/**
 * La carte « Classement FFT » — UN composant, deux publics : le joueur (profil) et le club
 * (fiche membre). ⚠️ Le club ne défait jamais un lien que le joueur a posé lui-même, et un
 * homonyme de la même ligue ne se confirme pas (seule la licence les départagera).
 */
export function FftRankingPanel({ audience, load, confirm, reject, setSex, hideConfirmed, listHref }: {
  /** Le titre suit l'écran hôte : kicker des cartes du profil, titre de section côté club. */
  audience: 'self' | 'club';
  load: () => Promise<FftRankingState>;
  confirm: (league: string, nameKey?: string) => Promise<unknown>;
  reject: (league: string, nameKey?: string) => Promise<unknown>;
  /** Le sexe se renseigne ici même : sans lui on ne sait pas quelle liste lire. */
  setSex?: (sex: 'MALE' | 'FEMALE') => Promise<unknown>;
  /** Page d'un tournoi : une fiche déjà confirmée n'a plus rien à demander. */
  hideConfirmed?: boolean;
  /** Porte vers le tableau national. */
  listHref?: string;
}) {
  const { th } = useTheme();
  const [data, setData] = useState<FftRankingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try { setData(await load()); } catch { setData(null); }
  }, [load]);
  useEffect(() => { refresh(); }, [refresh]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); await refresh(); }
    catch (e) { setError(ERR[(e as Error).message] ?? 'Action impossible pour le moment.'); }
    finally { setBusy(false); }
  };

  // Aucun classement importé : une carte qui ne dit rien se lirait comme une panne.
  if (!data || data.state.kind === 'NO_IMPORT') return null;
  const { state, ranking } = data;
  if (hideConfirmed && state.kind === 'LINKED' && state.confirmedBy !== 'AUTO') return null;
  const you = audience === 'self';
  const month = ranking ? fftMonthLabel(ranking.month) : '';
  const of = /^[aeiouéèêh]/i.test(month) ? 'd’' : 'de ';
  const text = { fontFamily: th.fontUI, fontSize: 14, color: th.text, margin: 0 } as const;
  const mute = { ...text, fontSize: 13, color: th.textMute } as const;
  const btn = { fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, borderRadius: 999, padding: '7px 14px', cursor: 'pointer' } as const;
  const primary = { ...btn, background: th.accent, color: th.onAccent, border: 'none' };
  const ghost = { ...btn, background: 'transparent', color: th.textMute, border: `1px solid ${th.textFaint}` };
  const who = (c: FftEntryView) => `${c.lastName} ${c.firstName}, ${c.league}`;

  return (
    <section aria-label="Classement FFT" style={{ ...cardStyle(th), padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
      {you
        ? <CardKicker>Classement FFT</CardKicker>
        : <h3 style={{ ...text, fontSize: 17, fontWeight: 600 }}>Classement FFT</h3>}

      {state.kind === 'SEX_REQUIRED' && (
        <p style={mute}>{you ? 'Renseignez votre sexe pour retrouver votre classement.' : 'Renseignez le sexe du joueur pour retrouver son classement.'}</p>
      )}

      {state.kind === 'SEX_REQUIRED' && setSex && (
        <div style={{ display: 'flex', gap: 10 }}>
          {(['MALE', 'FEMALE'] as const).map((s) => (
            <button key={s} type="button" style={ghost} disabled={busy} onClick={() => act(() => setSex(s))}>{s === 'MALE' ? 'Homme' : 'Femme'}</button>
          ))}
        </div>
      )}

      {state.kind === 'NOT_FOUND' && (
        <p style={mute}>{`Pas trouvé dans le classement FFT ${of}${month}.`}{state.reconfirm ? ' Le classement confirmé ne figure plus dans ce mois.' : ''}</p>
      )}

      {state.kind === 'LINKED' && ranking && (
        <>
          <FftRankingBadge badge={{ ...state.entry, ...ranking }} />
          {state.confirmedBy === 'AUTO' && (
            <p style={mute}>{you ? 'Trouvé automatiquement avec votre nom et la région de votre club.' : 'Trouvé automatiquement avec son nom et la région du club.'}</p>
          )}
          {!you && state.confirmedBy === 'PLAYER'
            ? <p style={mute}>Confirmé par le joueur.</p>
            : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {state.confirmedBy === 'AUTO' && (
                  <button type="button" style={primary} disabled={busy} onClick={() => act(() => confirm(state.entry.league))}
                    aria-label={`C'est moi — ${who(state.entry)}`}>{you ? "C'est moi" : "C'est lui / elle"}</button>
                )}
                <button type="button" style={ghost} disabled={busy} onClick={() => act(() => reject(state.entry.league))}
                  aria-label={`Ce n'est pas moi — ${who(state.entry)}`}>{you ? "Ce n'est pas moi" : "Ce n'est pas lui / elle"}</button>
              </div>
            )}
        </>
      )}

      {state.kind === 'CANDIDATES' && (
        <>
          <p style={mute}>
            {state.reconfirm ? `Le classement confirmé n'a pas été retrouvé tel quel en ${month}. ` : ''}
            {state.near ? 'Personne sous ce nom exact, mais ces fiches s’en approchent. ' : ''}
            {you ? (state.candidates.length > 1 ? 'Laquelle est la vôtre ?' : 'Est-ce vous ?') : 'Est-ce ce joueur ?'}
          </p>
          {state.candidates.map((c) => (
            <div key={`${c.nameKey ?? ''}-${c.league}-${c.rank}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <span style={{ ...text, flex: '1 1 220px' }}>{`${c.lastName} ${c.firstName} · ${c.league} · ${fftRankLabel(c.rank)}`}</span>
              {c.confirmable ? (
                <>
                  <button type="button" style={primary} disabled={busy} onClick={() => act(() => confirm(c.league, c.nameKey))}
                    aria-label={`C'est moi — ${who(c)}`}>{you ? "C'est moi" : "C'est lui / elle"}</button>
                  <button type="button" style={ghost} disabled={busy} onClick={() => act(() => reject(c.league, c.nameKey))}
                    aria-label={`Ce n'est pas moi — ${who(c)}`}>Non</button>
                </>
              ) : (
                <span style={mute}>Même nom dans la même ligue : impossible de vous distinguer sans numéro de licence.</span>
              )}
            </div>
          ))}
        </>
      )}

      {error && <p role="alert" style={{ ...dangerBanner(th), margin: 0 }}>{error}</p>}
      {listHref && (
        <Link href={listHref} style={{ ...text, fontSize: 13.5, fontWeight: 600, color: th.accentInk, textDecoration: 'underline', textUnderlineOffset: 3 }}>
          Voir tout le classement
        </Link>
      )}
    </section>
  );
}
