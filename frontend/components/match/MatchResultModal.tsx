'use client';
import { useState, useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { validSets, winnerFromSets, teamFirstNamesLabel } from '@/lib/match/match';
import { playerLabel } from '@/lib/names';
import { emptyGrid, applyDigit, backspace as gridBackspace, gridToSets, setWinner, keypadValues, applyKey, gridBlocker, type Grid } from '@/lib/match/scoreGrid';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';

/** `pseudo` reste toléré (les payloads API le portent encore) mais n'est JAMAIS affiché
 *  depuis son retrait du site (2026-07-29) — l'identité passe par `playerLabel`. */
interface Player { userId: string; firstName: string; lastName: string; pseudo?: string | null; avatarUrl: string | null; }
interface MatchContext { whenIso: string; tz: string; courtName: string; }
interface Props {
  reservationId: string;
  players: Player[];
  token: string;
  onClose: () => void;
  onSaved: () => void;
  context?: MatchContext;
  initialTeams?: Record<string, 1 | 2>;
  competitive?: boolean; // valeur initiale (privé) OU type déclaré (partie ouverte, verrouillé)
  locked?: boolean;      // true = partie ouverte : type hérité de la résa, non modifiable ici
  /**
   * Mode CORRECTION : l'id du match dont on retouche le score. On corrige les MANCHES
   * SEULEMENT — ni le type de partie, ni la composition des équipes.
   * ⚠️ Ce n'est pas qu'un masquage : `correctScore` (serveur) n'accepte pas non plus ces
   * champs, donc le contournement « je repasse en amicale pour effacer ma défaite » n'est pas
   * représentable. L'écran et le service disent la même chose.
   */
  correctMatchId?: string;
  /** Score en cours, pour pré-remplir la grille en mode correction. */
  initialSets?: [number, number][];
  /**
   * Enregistrement CONFIÉ à l'appelant, en lieu et place des routes joueur.
   * Sert au CLUB, qui corrige un score en litige par `resolveDispute` (il n'est pas joueur du
   * match : la route de correction joueur lui répondrait 403). La saisie, elle, reste la même
   * feuille pour tout le monde — un second rendu du pavé dériverait du premier.
   */
  submitSets?: (sets: [number, number][]) => Promise<void>;
}

const TEAM_COLORS: Record<1 | 2, string> = { 1: ACCENTS.blue, 2: ACCENTS.coral };

function fmtContext(ctx: MatchContext): string {
  const d = new Date(ctx.whenIso);
  const date = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: ctx.tz }).format(d);
  const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: ctx.tz }).format(d).replace(':', 'h');
  return `${date} · ${hour} · ${ctx.courtName}`;
}

export function MatchResultModal({ reservationId, players, token, onClose, onSaved, context, initialTeams, competitive, locked, correctMatchId, initialSets, submitSets }: Props) {
  const { th } = useTheme();
  const correcting = !!correctMatchId || !!submitSets;

  const fullName = (p: Player) => playerLabel(p);

  // Équipes pré-remplies complètes (4 joueurs, 2/2) → on démarre au tableau de score ; sinon affectation.
  const preFilled2v2 = (() => {
    if (!initialTeams) return false;
    const assigned = players.filter((p) => initialTeams[p.userId] === 1 || initialTeams[p.userId] === 2);
    if (assigned.length !== players.length || players.length !== 4) return false;
    return assigned.filter((p) => initialTeams[p.userId] === 1).length === 2
      && assigned.filter((p) => initialTeams[p.userId] === 2).length === 2;
  })();

  const [team, setTeam] = useState<Record<string, 1 | 2 | undefined>>(() => ({ ...(initialTeams ?? {}) }));
  const [competitiveState, setCompetitiveState] = useState(competitive ?? true);
  // ⚠️ En correction on ne repasse JAMAIS par l'affectation des équipes : elles ne sont pas
  // corrigeables ici, et le serveur ne les accepterait pas.
  const [phase, setPhase] = useState<'assign' | 'score'>(correcting || preFilled2v2 ? 'score' : 'assign');
  const [grid, setGrid] = useState<Grid>(() => {
    if (!initialSets?.length) return emptyGrid();
    const g = emptyGrid();
    initialSets.slice(0, 3).forEach(([a, b], i) => { g[i * 2] = a; g[i * 2 + 1] = b; });
    return g;
  });
  const [cursor, setCursor] = useState(0);
  /** La case active peut-elle recevoir un SECOND chiffre (10-30 sur une manche décisive) ? */
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Confirmation avant de clore une partie inachevée : le geste est irréversible côté joueur. */
  const [unfinishing, setUnfinishing] = useState(false);

  const showAssignment = phase === 'assign';

  const t1 = players.filter((p) => team[p.userId] === 1).map((p) => p.userId);
  const t2 = players.filter((p) => team[p.userId] === 2).map((p) => p.userId);
  const compositionOk = t1.length === 2 && t2.length === 2;

  const sets = gridToSets(grid);
  const setsOk = validSets(sets);
  const wins: [number, number] = sets.reduce<[number, number]>(
    (acc, [a, b]) => { if (a > b) acc[0]++; else if (b > a) acc[1]++; return acc; }, [0, 0]);
  const winner = compositionOk && setsOk && wins[0] !== wins[1] ? winnerFromSets(sets) : null;
  const canSave = compositionOk && setsOk && winner != null && !busy;
  const blocker = gridBlocker(grid);

  const assign = (userId: string, t: 1 | 2) =>
    setTeam((prev) => ({ ...prev, [userId]: prev[userId] === t ? undefined : t }));
  const teamFull = (t: 1 | 2, userId: string) => (t === 1 ? t1 : t2).length >= 2 && team[userId] !== t;
  const teamNames = (n: 1 | 2) => players.filter((p) => team[p.userId] === n);

  const pressDigit = (d: number) => {
    const r = applyDigit(grid, cursor, d);
    setGrid(r.grid); setCursor(r.cursor); setPending(false);
  };
  const pressBack = () => {
    const r = gridBackspace(grid, cursor);
    setGrid(r.grid); setCursor(r.cursor); setPending(false);
  };

  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (submitSets) await submitSets(sets);
      else if (correctMatchId) await api.correctMatchScore(correctMatchId, sets, token);
      else await api.recordMatchResult(reservationId, { teams: { 1: t1, 2: t2 }, sets, competitive: competitiveState }, token);
      onSaved();
    } catch {
      setError(correcting ? 'Échec de la correction.' : 'Échec de l’enregistrement.');
    } finally { setBusy(false); }
  };

  // `save` est recréée à chaque rendu : la garder dans une ref évite de réabonner l'écouteur
  // pour rien, et lui donne toujours la dernière version.
  const saveRef = useRef(save);
  saveRef.current = save;

  /**
   * Clavier — n'écrit rien de plus que le pavé, dans la même grille.
   * ⚠️ Jamais pendant l'affectation des équipes (les chiffres y désignent les équipes), ni pendant
   * la confirmation « Match non terminé ».
   * ⚠️ Aucun traitement d'`Échap` : cette feuille n'est pas montée sur `DialogShell` et n'a pas de
   * garde de saisie — fermer sur Échap jetterait un score en cours sans un mot.
   */
  useEffect(() => {
    if (phase !== 'score' || unfinishing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        if (canSave) { e.preventDefault(); void saveRef.current(); }
        return;
      }
      const r = applyKey(grid, cursor, pending, e.key);
      if (!r.handled) return;
      e.preventDefault();
      setGrid(r.grid); setCursor(r.cursor); setPending(r.pending);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, unfinishing, grid, cursor, pending, canSave]);

  const markUnfinished = async () => {
    setBusy(true); setError(null);
    try {
      await api.markMatchUnfinished(reservationId, token);
      onSaved();
    } catch {
      setError('Échec de la clôture.');
      setUnfinishing(false);
    } finally { setBusy(false); }
  };

  return (
    // Dialogue centré, avec défilement intérieur si nécessaire.
    <div role="dialog" aria-modal="true" aria-labelledby="match-result-title" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}>
      <div className="p-4" style={{ background: th.surface, color: th.text, fontFamily: th.fontUI, width: '100%', maxWidth: 448, borderRadius: 22, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="match-result-title" className="text-lg font-semibold">
              {correcting ? 'Corriger le score' : 'Saisir le résultat'}
            </h2>
            {context && <p className="mt-0.5 text-sm" style={{ color: th.textMute }}>{fmtContext(context)}</p>}
          </div>
          {/* ⚠️ En correction, ni la pastille ni le sélecteur Classée/Amicale : le type de
              partie n'est pas corrigeable, et le serveur ne l'accepte pas davantage. */}
          {correcting ? null : locked ? (
            <span style={{
              flexShrink: 0, fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, borderRadius: 99, padding: '5px 10px',
              background: competitiveState ? `${th.accent}22` : 'transparent', color: competitiveState ? th.accentInk : th.textMute,
              border: competitiveState ? 'none' : `1px solid ${th.line}`,
            }}>
              {competitiveState ? 'Classée' : 'Amicale'}
            </span>
          ) : (
            <span style={{ display: 'inline-flex', flexShrink: 0, borderRadius: 99, overflow: 'hidden', border: `1px solid ${th.line}` }}>
              {([['competitive', 'Classée'], ['friendly', 'Amicale']] as const).map(([key, label]) => {
                const active = (key === 'competitive') === competitiveState;
                return (
                  <button key={key} type="button" onClick={() => setCompetitiveState(key === 'competitive')} disabled={busy}
                    style={{
                      cursor: 'pointer', border: 'none', padding: '5px 12px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
                      background: active ? th.accent : 'transparent', color: active ? th.onAccent : th.textMute,
                    }}>
                    {label}
                  </button>
                );
              })}
            </span>
          )}
        </div>

        <p className="mb-3 text-xs" style={{ color: th.textFaint }}>
          {correcting
            ? 'Les autres joueurs devront reconfirmer le score corrigé.'
            : locked
              ? (competitiveState ? 'Classée — le résultat compte pour le niveau.' : 'Amicale — le niveau ne bouge pas.')
              : (competitiveState ? 'Compte pour le niveau.' : 'Le niveau ne bouge pas.')}
        </p>

        {showAssignment ? (
          <>
            <div className="mb-3 flex gap-2">
              {([1, 2] as const).map((n) => {
                const count = (n === 1 ? t1 : t2).length;
                return (
                  <div key={n} className="flex flex-1 items-center gap-2 rounded-lg px-3 py-2" style={{ background: th.surface2 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: TEAM_COLORS[n] }} />
                    <span className="text-xs font-semibold">Équipe {n}</span>
                    <span className="ml-auto text-xs" style={{ color: th.textMute }}>{count}/2</span>
                  </div>
                );
              })}
            </div>

            <div className="mb-4 flex flex-col gap-2">
              {players.map((p) => (
                <div key={p.userId} className="flex items-center gap-3">
                  <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={p.avatarUrl} size={30} color={colorForSeed(p.userId)} />
                  <span className="flex-1 truncate text-sm">{fullName(p)}</span>
                  <span className="inline-flex overflow-hidden rounded-lg" style={{ border: `1px solid ${th.lineStrong}` }}>
                    {([1, 2] as const).map((t) => {
                      const active = team[p.userId] === t;
                      return (
                        <button key={t} type="button" data-testid={`team${t}-${p.userId}`} data-active={active ? 'true' : 'false'} aria-label={`Équipe ${t}`} disabled={teamFull(t, p.userId)}
                          onClick={() => assign(p.userId, t)}
                          className="px-3 py-1 text-sm font-semibold disabled:opacity-40"
                          style={active ? { background: TEAM_COLORS[t], color: inkOn(TEAM_COLORS[t]) } : { background: th.surface2, color: th.textMute }}>
                          {t}
                        </button>
                      );
                    })}
                  </span>
                </div>
              ))}
            </div>

            {!compositionOk && <p className="mb-3 text-xs" style={{ color: th.textMute }}>Affecte 2 joueurs par équipe.</p>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm" style={{ color: th.textMute }}>Annuler</button>
              <button type="button" disabled={!compositionOk} onClick={() => setPhase('score')}
                className="rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40"
                style={{ background: th.accent, color: th.onAccent }}>
                Continuer
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mb-3 flex flex-col gap-2">
              {([1, 2] as const).map((n) => {
                const names = teamFirstNamesLabel(teamNames(n), players);
                return (
                  <div key={n} className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: th.surface2 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: TEAM_COLORS[n], flexShrink: 0 }} />
                    <span className="text-xs font-semibold" style={{ color: th.textMute }}>Éq. {n}</span>
                    <span className="ml-1 truncate text-sm font-medium">{names}</span>
                  </div>
                );
              })}
              {/* ⚠️ Jamais en correction : `correctScore` n'accepte QUE des manches, donc une
                  composition modifiée serait silencieusement ignorée à l'enregistrement — un
                  geste qui ne fait rien est pire qu'un geste absent. Vu à l'écran le
                  2026-08-12, le lien s'affichait bien dans la feuille de correction. */}
              {!correcting && (
                <button type="button" onClick={() => setPhase('assign')} className="self-start text-sm underline" style={{ color: th.textMute }}>
                  Modifier les équipes
                </button>
              )}
            </div>

            <div className="mb-1 flex items-center justify-end gap-2 pr-1">
              {['S1', 'S2', 'S3'].map((s) => (
                <span key={s} style={{ width: 34, textAlign: 'center', fontSize: 9, letterSpacing: '2px', fontWeight: 700, color: th.textFaint }}>{s}</span>
              ))}
            </div>

            {([1, 2] as const).map((n) => (
              <div key={n} className="flex items-center gap-2 py-1">
                <span className="flex-1 truncate text-sm font-semibold">
                  {teamFirstNamesLabel(teamNames(n), players)}
                </span>
                <div className="flex gap-2">
                  {[0, 1, 2].map((s) => {
                    const idx = s * 2 + (n - 1);
                    const val = grid[idx];
                    const w = setWinner(grid, s);
                    const isActive = cursor === idx;
                    const isWinner = w === n;
                    return (
                      <button key={s} type="button" data-testid={`cell-${s}-${n}`} onClick={() => { setCursor(idx); setPending(false); }}
                        style={{
                          width: 34, height: 40, borderRadius: 9, flexShrink: 0, cursor: 'pointer',
                          // 2 chiffres (super tie-break) dans 34 px : la graisse 800 déborde à 16.
                          fontFamily: th.fontUI, fontWeight: 800, fontSize: (val ?? 0) > 9 ? 14 : 16,
                          color: isWinner ? inkOn(th.accent) : th.text,
                          background: isWinner ? th.accent : (val != null ? th.surface2 : 'transparent'),
                          border: isActive ? `2px solid ${th.accent}` : (val != null ? `1.5px solid ${th.line}` : `1.5px dashed ${s === 2 ? th.line : th.lineStrong}`),
                        }}>
                        {val ?? ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* La 3e manche ouvre le pavé au super tie-break (10 points) : sans ces touches, le
                score le plus courant d'un 3e set de padel est insaisissable. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 14, marginBottom: 4 }}>
              {keypadValues(cursor, grid).map((d) => (
                <button key={d} type="button" data-testid={`key-${d}`} onClick={() => pressDigit(d)}
                  // ⚠️ 30 px, pas 34 : le pavé ordinaire compte 10 touches depuis le passage à
                  // 0-9, et à 34 px le ⌫ était renvoyé SEUL sur une deuxième rangée
                  // (10×34 + 44 + 10 gouttières = 444 > 416 px de contenu). Vu à l'écran.
                  style={{ width: 30, height: 38, borderRadius: 9, border: 'none', cursor: 'pointer', background: th.surface2, color: th.text, fontFamily: th.fontUI, fontWeight: 700, fontSize: d > 9 ? 13 : 15 }}>
                  {d}
                </button>
              ))}
              <button type="button" data-testid="key-back" aria-label="Effacer" onClick={pressBack}
                style={{ width: 40, height: 38, borderRadius: 9, border: 'none', cursor: 'pointer', background: th.surface2, color: th.textMute, fontFamily: th.fontUI, fontWeight: 700, fontSize: 15 }}>
                ⌫
              </button>
            </div>

            {/* ⚠️ Aucune FRAPPE n'est plus jamais refusée depuis le pavé 0-9 — mais une GRILLE
                peut rester invalide. C'était le dernier endroit où cette feuille se taisait.
                ⚠️ `minHeight` réservé : sans lui, l'apparition et la disparition de la ligne
                font sauter tout ce qui suit à chaque frappe. */}
            <p className="text-center text-xs" style={{ minHeight: 16, color: th.textMute }}>
              {blocker ?? ''}
            </p>

            {/* ⚠️ Jamais en correction : corriger un score déjà saisi n'est pas le moment de
                déclarer la partie inachevée. Et jamais en action primaire — c'est une sortie,
                pas un geste courant. */}
            {!correcting && (
              <button type="button" disabled={busy} onClick={() => setUnfinishing(true)}
                style={{
                  display: 'block', margin: '10px auto 0', border: 'none', background: 'transparent',
                  color: th.textMute, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                  textDecoration: 'underline', cursor: 'pointer',
                }}>
                Match non terminé
              </button>
            )}

            {unfinishing && (
              <div className="mt-3 rounded-lg p-3" style={{ background: th.surface2 }}>
                <p className="text-sm" style={{ color: th.text }}>
                  Personne n’aura gagné, et le niveau ne bougera pas.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={busy} onClick={markUnfinished}
                    style={{
                      border: 'none', cursor: 'pointer', borderRadius: 99, padding: '7px 14px',
                      background: th.text, color: th.bg, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
                      opacity: busy ? 0.5 : 1,
                    }}>
                    Confirmer
                  </button>
                  <button type="button" onClick={() => setUnfinishing(false)}
                    style={{
                      border: 'none', cursor: 'pointer', borderRadius: 99, padding: '7px 14px',
                      background: th.surface, color: th.text, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
                    }}>
                    Annuler
                  </button>
                </div>
              </div>
            )}

            {error && <p className="mb-2 mt-2 text-sm" style={{ color: ACCENTS.coral }}>{error}</p>}

            <div className="mt-3 flex items-center gap-2">
              <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm" style={{ color: th.textMute }}>Annuler</button>
              <button type="button" disabled={!canSave} onClick={save}
                className="flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
                style={{ background: th.accent, color: th.onAccent }}>
                {winner
                  ? `${correcting ? 'Corriger' : 'Enregistrer'} — Victoire ${teamFirstNamesLabel(teamNames(winner), players)} ${wins[winner - 1]}–${wins[winner === 1 ? 1 : 0]}`
                  : (correcting ? 'Corriger' : 'Enregistrer')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
