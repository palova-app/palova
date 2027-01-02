'use client';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { DeclaredRank, MyPadel, RatingPoint } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { Btn, Field } from '@/components/ui/atoms';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { fftDateLabel, fftMonthLabel, fftRankLabel } from '@/lib/tournament/fftRanking';
import { goalSentence, mergeRanks, monthsBetween, parseRank } from '@/lib/tournament/declaredRank';
import { SeasonLanes } from './SeasonLanes';

const MESSAGES: Record<string, string> = {
  RANK_MONTH_UNAVAILABLE: 'Ce mois ne peut pas être saisi.',
  RANK_SHARING_NOT_ALLOWED: 'Votre rang ne peut pas être montré aux autres joueurs.',
  VALIDATION_ERROR: 'Ce rang n’est pas valable.',
};
const JUMP = 'RANK_JUMP_UNCONFIRMED';

/** Ma saison FFT : la saisie du mois, les courbes, l'objectif et qui peut voir mon rang. Une fois
 *  le rang du mois connu, la saisie se replie : la page montre d'abord où j'en suis.
 *  ⚠️ `official` (ma fiche trouvée dans un classement chargé) : plus rien à recopier. */
export function MyPadelPanel({ token, data, onData: setData, official = null }: {
  token: string; data: MyPadel; onData: (d: MyPadel) => void; official?: DeclaredRank[] | null;
}) {
  const { th } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(data.current.month);
  const [rank, setRank] = useState('');
  const [goal, setGoal] = useState(data.goal ? String(data.goal) : '');
  const [points, setPoints] = useState<RatingPoint[]>([]);
  /** Saisie rouverte à la main, quand le rang du mois est déjà connu. */
  const [adding, setAdding] = useState(false);
  const [editGoal, setEditGoal] = useState(false);
  /** Le serveur trouve l'écart énorme : le joueur confirme CETTE saisie, pas la suivante. */
  const [jump, setJump] = useState<{ month: string; rank: number } | null>(null);

  useEffect(() => {
    let live = true;
    // La courbe du niveau est un plus : sans elle, la page reste entière.
    api.getRatingHistory(token).then((p) => { if (live) setPoints(p); }).catch(() => {});
    return () => { live = false; };
  }, [token]);

  const run = async (call: () => Promise<MyPadel>, onJump?: () => void): Promise<boolean> => {
    setBusy(true); setError(null); setJump(null);
    try { setData(await call()); return true; } catch (e) {
      const code = (e as Error).message;
      if (code === JUMP && onJump) onJump(); else setError(MESSAGES[code] ?? code);
      return false;
    } finally { setBusy(false); }
  };

  const text = { fontFamily: th.fontUI, fontSize: 15, color: th.text, margin: 0, lineHeight: 1.5 } as const;
  const mute = { ...text, fontSize: 13.5, color: th.textMute } as const;
  const title = { ...text, fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 600, letterSpacing: -0.3, lineHeight: 1.3 } as const;
  const plain = { border: 'none', background: 'transparent', cursor: 'pointer', padding: '10px 0', fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.accentInk } as const;

  const ranks = mergeRanks(data.ranks, official ?? []);
  const first = ranks[0] ?? null;
  const last = ranks[ranks.length - 1] ?? null;
  // Sans aucun rang, un objectif ou un partage ne porterait sur rien.
  const settings = ranks.length > 0 || data.goal !== null;
  const upToDate = last?.month === data.current.month;
  const entering = !official && (!upToDate || adding);
  // Le chemin déjà fait depuis le premier rang saisi, tant que l'objectif est devant.
  const way = data.goal !== null && first && last && first.rank > data.goal
    ? Math.max(0, Math.min(1, (first.rank - last.rank) / (first.rank - data.goal))) : null;

  const save = async (m: string, r: number, confirmed: boolean) => {
    if (await run(() => api.saveMyRank({ month: m, rank: r, confirmed }, token), () => setJump({ month: m, rank: r }))) {
      setRank(''); setMonth(data.current.month); setAdding(false);
    }
  };
  const submitRank = (e: FormEvent) => {
    e.preventDefault();
    const r = parseRank(rank);
    if (r === null) { setJump(null); setError('Écrivez votre rang en chiffres, par exemple 7982.'); return; }
    save(month, r, false);
  };
  const submitGoal = async (e: FormEvent) => {
    e.preventDefault();
    const g = goal.trim() ? parseRank(goal) : null;
    if (goal.trim() && g === null) { setError('Écrivez votre objectif en chiffres, par exemple 5000.'); return; }
    if (await run(() => api.saveMyPadelSettings({ goal: g }, token))) setEditGoal(false);
  };
  const panel = { ...cardStyle(th), padding: 22, boxSizing: 'border-box', minWidth: 0 } as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <style>{`
        .mp-cols { display: grid; gap: 18px; align-items: start; }
        @media (min-width: 820px) { .mp-cols { grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); } }
        .mp-rank:focus-within { box-shadow: inset 0 0 0 2px ${th.accent} !important; }
        .mp-month:focus-visible { outline: 2px solid ${th.accent}; outline-offset: 2px; }
      `}</style>
      {error && <div role="alert" style={dangerBanner(th)}>{error}</div>}

      <div className={settings ? 'mp-cols' : undefined}>
        <section style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 18 }} aria-label="Ma saison">
          {entering && (
            <form onSubmit={submitRank} style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: ranks.length || points.length ? 20 : 0, borderBottom: ranks.length || points.length ? `1px solid ${th.line}` : 'none' }}>
              <h2 style={title}>
                Votre rang en{' '}
                <select className="mp-month" aria-label="Classement de" value={month} onChange={(e) => { setMonth(e.target.value); setJump(null); }}
                  style={{ font: 'inherit', letterSpacing: 'inherit', color: th.accentInk, background: th.surface, border: 'none', borderRadius: 6, padding: '4px 0', cursor: 'pointer', maxWidth: '100%' }}>
                  {monthsBetween(data.oldestMonth, data.current.month).map((m) => <option key={m} value={m}>{fftMonthLabel(m)}</option>)}
                </select>
              </h2>
              <div style={{ display: 'flex', gap: 10 }}>
                <span className="mp-rank" style={{ flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'center', height: 64, padding: '0 18px', borderRadius: 12, background: th.surface2, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
                  <input aria-label="Votre rang" value={rank} onChange={(e) => { setRank(e.target.value); setJump(null); }} placeholder="7982" inputMode="numeric" autoComplete="off"
                    style={{ width: '100%', minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: th.text, fontFamily: th.fontDisplay, fontSize: 30, fontWeight: 700, letterSpacing: -0.8, fontVariantNumeric: 'tabular-nums' }} />
                </span>
                <Btn type="submit" disabled={busy} style={{ height: 64, flexShrink: 0 }}>Enregistrer</Btn>
              </div>
              <p style={mute}>Recopiez le rang affiché sur votre fiche Ten’Up.</p>
            </form>
          )}
          {jump && (
            <div role="alert" style={{ background: th.surface2, borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={text}>{fftRankLabel(jump.rank)} est très loin de vos autres rangs. C’est bien le bon ?</p>
              <div style={{ display: 'flex', gap: 10 }}>
                <Btn onClick={() => save(jump.month, jump.rank, true)} disabled={busy}>Oui, enregistrer</Btn>
                <Btn variant="surface" onClick={() => setJump(null)}>Corriger</Btn>
              </div>
            </div>
          )}

          {/* Rien à tracer : la saisie suffit, pas deux pistes vides. */}
          {(ranks.length > 0 || points.length > 0) && <SeasonLanes ranks={ranks} points={points} />}

          {!official && data.ranks.length > 0 && (
            <div style={{ borderTop: `1px solid ${th.line}`, paddingTop: 10 }}>
              {upToDate && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 16 }}>
                  <p style={mute}>{`Prochain classement ${data.next.official ? 'le' : 'vers le'} ${fftDateLabel(data.next.date).replace(/\.$/, '')}.`}</p>
                  {!adding && <button type="button" style={plain} onClick={() => setAdding(true)}>Ajouter un autre mois</button>}
                </div>
              )}
              <details>
                <summary style={{ ...plain, color: th.text }}>Tous mes rangs ({data.ranks.length})</summary>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {[...data.ranks].reverse().map((r) => (
                    <li key={r.month} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0', borderTop: `1px solid ${th.line}` }}>
                      <span style={{ ...text, flex: 1 }}>{fftMonthLabel(r.month)}</span>
                      <span style={{ ...text, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fftRankLabel(r.rank)}</span>
                      <button type="button" disabled={busy} onClick={() => run(() => api.deleteMyRank(r.month, token))}
                        aria-label={`Supprimer le rang de ${fftMonthLabel(r.month)}`}
                        style={{ ...plain, padding: 10, fontSize: 13, fontWeight: 400, color: th.textMute, textDecoration: 'underline' }}>
                        Supprimer
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
        </section>

        {settings && <section style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 14 }} aria-label="Mon objectif et mes réglages">
          <h2 style={title}>Mon objectif</h2>
          {data.goal !== null && !editGoal ? (
            <div>
              <p style={{ ...text, fontFamily: th.fontDisplay, fontSize: 30, fontWeight: 700, letterSpacing: -0.8, lineHeight: 1.1 }}>{fftRankLabel(data.goal)}</p>
              {way !== null && (
                <div aria-hidden="true" style={{ height: 8, borderRadius: 4, background: th.surface2, margin: '12px 0 8px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(2, way * 100)}%`, height: '100%', borderRadius: 4, background: th.accent }} />
                </div>
              )}
              <p style={mute}>{goalSentence(last?.rank ?? null, data.goal)}</p>
              <button type="button" style={plain} onClick={() => setEditGoal(true)}>Changer d’objectif</button>
            </div>
          ) : (
            <form onSubmit={submitGoal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field label="Rang visé" value={goal} onChange={setGoal} placeholder="Ex. 5000" />
              <Btn type="submit" variant="surface" disabled={busy}>Enregistrer l’objectif</Btn>
            </form>
          )}
          <div style={{ borderTop: `1px solid ${th.line}`, paddingTop: 16 }}>
            <SwitchRow checked={data.shared} disabled={busy || data.sharing !== 'ALLOWED'} onChange={(shared) => run(() => api.saveMyPadelSettings({ shared }, token))}
              title="Montrer mon rang à mes amis et à mes clubs"
              description={data.sharing === 'MINOR' ? 'Vous avez moins de 18 ans : votre rang reste privé.'
                : data.sharing === 'BIRTHDATE_REQUIRED' ? 'Ajoutez d’abord votre date de naissance : le rang des mineurs reste privé.'
                  : 'Désactivé, vous êtes seul à le voir. Il porte toujours la mention « déclaré par le joueur ».'} />
            {data.sharing === 'BIRTHDATE_REQUIRED' && <Link href="/me/profile" style={{ ...plain, display: 'inline-block', textDecoration: 'none' }}>Compléter mon profil</Link>}
          </div>
        </section>}
      </div>
    </div>
  );
}
