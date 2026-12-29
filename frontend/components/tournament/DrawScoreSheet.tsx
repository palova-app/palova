'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { blend } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import type { DrawMatch } from '@/lib/api';
import {
  DEFAULT_SCORE_FORMAT, SCORE_FORMATS, decisiveHint, formatShort, minSets, setColumns, type ScoreFormatKey,
} from '@/lib/tournament/scoreFormat';
import { liveInk, notionInk, notionWash, onTint, signatureMark } from '@/lib/tournament/tournamentTheme';
import { useTournoiTints } from './TournoiPaletteProvider';

export interface ScoreBody {
  sets?: number[][];
  winner: 1 | 2;
  forfeitTeam?: 1 | 2;
}

/** Manches saisies (paires complètes uniquement) → tableau de paires, ou null si invalide. */
function parseGrid(grid: string[], columns: number): number[][] | null {
  const sets: number[][] = [];
  for (let s = 0; s < columns; s++) {
    const a = grid[s * 2].trim();
    const b = grid[s * 2 + 1].trim();
    if (a === '' && b === '') continue;
    if (a === '' || b === '') return null; // manche à moitié saisie
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isInteger(na) || !Number.isInteger(nb) || na < 0 || nb < 0 || na > 99 || nb > 99) return null;
    sets.push([na, nb]);
  }
  return sets.length > 0 ? sets : null;
}

/** Vainqueur déduit des manches : majorité stricte, sinon null (saisie incomplète/ambiguë). */
function deducedWinner(sets: number[][] | null): 1 | 2 | null {
  if (!sets) return null;
  let a = 0;
  let b = 0;
  for (const [x, y] of sets) {
    if (x === y) return null; // manche nulle : pas de vainqueur déductible
    if (x > y) a++;
    else b++;
  }
  if (a === b) return null;
  return a > b ? 1 : 2;
}

/**
 * Pourquoi la saisie ne peut pas partir, en clair — ou null si rien n'est tapé ou si tout
 * va bien. Sans ça, le bouton restait actif sur un score que le serveur refuse (un seul set
 * dans un format à deux) et le J/A lisait « Saisie invalide. » derrière la feuille.
 */
function scoreProblem(grid: string[], columns: string[], min: number): string | null {
  if (grid.every((v) => v.trim() === '')) return null;
  for (let s = 0; s < columns.length; s++) {
    const a = grid[s * 2].trim();
    const b = grid[s * 2 + 1].trim();
    if ((a === '') !== (b === '')) return `${columns[s]} : il manque le score d'une équipe.`;
    if (a !== '' && a === b) return `${columns[s]} : une manche ne peut pas finir à égalité.`;
  }
  const sets = parseGrid(grid, columns.length);
  if (!sets) return 'Scores entre 0 et 99 uniquement.';
  if (sets.length < min) {
    return `Ce format se joue en ${min} sets minimum : saisissez le ${columns[sets.length]}.`;
  }
  if (deducedWinner(sets) === null) {
    const next = columns[sets.length];
    return next ? `Égalité : saisissez le ${next}.` : 'Égalité : aucun vainqueur.';
  }
  return null;
}

/**
 * Le plus haut score PLAUSIBLE d'une colonne — il borne les raccourcis tapables et décide
 * quand la saisie au clavier passe d'elle-même à la case suivante. Ce n'est pas une
 * validation : le serveur reste seul juge, et le champ accepte toujours 0..99.
 * Set à 6 → 7 (7-5, 7-6) ; set à 4 → 5 (jeu décisif à 4-4) ; set de 9 → 9 (9-8 au jeu
 * décisif) ; super tie-break → pas de plafond réel, les raccourcis s'arrêtent à 11.
 */
function columnCeiling(key: ScoreFormatKey, col: number, count: number): { max: number; tieBreak: boolean } {
  const spec = SCORE_FORMATS[key] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
  const tieBreak = spec.gamesPerSet === null || (spec.decisiveHint !== null && spec.maxSets > 1 && col === count - 1);
  if (tieBreak) return { max: 99, tieBreak: true };
  const g = spec.gamesPerSet ?? 6;
  return { max: g >= 9 ? g : g + 1, tieBreak: false };
}

/** Minutes écoulées depuis le lancement, en clair (« 12 min », « 1 h 05 »). */
function elapsedLabel(startedAt: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/**
 * Feuille de saisie d'un score : une carte de score à la manière d'une retransmission.
 *
 * - Une rangée par binôme (tête de série, deux noms), une case par manche du format.
 * - La case gagnante de chaque manche passe en aplat de la signature, et le binôme vainqueur
 *   reçoit son filet dès que le score le désigne : on voit le résultat AVANT de l'enregistrer.
 * - Des raccourcis tapables (0..7 pour un set à 6) remplissent la case active et avancent à la
 *   suivante — au bord du court, sur un téléphone, on ne déploie pas un clavier pour un « 6 ».
 *   Au clavier, un chiffre qui ne peut pas s'allonger (« 6 » dans un set à 6) avance aussi.
 * - Le forfait est derrière un geste de plus, et nomme le binôme : c'était deux boutons nus
 *   « Forfait Éq. 1 / Éq. 2 » enregistrés d'un seul tap, sans dire qui était l'équipe 1.
 * - Entrée enregistre quand le score est complet, Échap ferme.
 *
 * Les champs restent numériques 0..99 (super tie-break 10-8, sets de 9 jeux). En correction,
 * la grille est pré-remplie et « Effacer le score » apparaît.
 */
export function DrawScoreSheet({ match, scoreFormat, onSubmit, onClear, onClose, onStart, onUnstart }: {
  match: DrawMatch;
  scoreFormat: ScoreFormatKey;
  onSubmit: (body: ScoreBody) => void;
  onClear: () => void;
  onClose: () => void;
  onStart?: () => void;
  onUnstart?: () => void;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const isDesktop = useIsDesktop();
  const veil = useOverlayClose(onClose);
  const columns = setColumns(scoreFormat);
  const hint = decisiveHint(scoreFormat);
  const spec = SCORE_FORMATS[scoreFormat] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
  const cellCount = columns.length * 2;
  const initial: string[] = Array.from({ length: cellCount }, (_, i) => {
    const set = match.sets?.[Math.floor(i / 2)];
    return set ? String(set[i % 2]) : '';
  });
  const [grid, setGrid] = useState<string[]>(initial);
  const firstEmpty = initial.findIndex((v) => v === '');
  const [active, setActive] = useState<number>(firstEmpty === -1 ? 0 : firstEmpty);
  const [forfeitOpen, setForfeitOpen] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const sets = parseGrid(grid, columns.length);
  const problem = scoreProblem(grid, columns, minSets(scoreFormat));
  const winner = problem ? null : deducedWinner(sets);
  const isCorrection = match.winner !== null;

  const sig = tints.signature;
  const mark = signatureMark(th.mode, sig);
  const markInk = onTint(mark);
  const sigInk = notionInk(th.mode, sig);

  // Échap ferme ; Entrée enregistre un score complet (depuis n'importe quelle case).
  const submitRef = useRef<() => void>(() => {});
  submitRef.current = () => { if (sets && winner) onSubmit({ sets, winner }); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') submitRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Desktop : le curseur est posé sur la première case vide. Mobile : rien n'est focalisé, pour
  // ne pas déployer le clavier par-dessus les raccourcis.
  useEffect(() => {
    if (isDesktop) refs.current[active]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop]);

  const team = (slot: 1 | 2) => (slot === 1 ? match.teamA : match.teamB);
  const teamName = (slot: 1 | 2) => {
    const t = team(slot);
    return t ? t.players.join(' / ') : '—';
  };

  /** Case suivante dans l'ordre de lecture d'une feuille : Éq. 1 puis Éq. 2, manche par manche. */
  const goTo = (idx: number) => {
    const next = Math.min(idx, cellCount - 1);
    setActive(next);
    if (document.activeElement instanceof HTMLInputElement && refs.current.includes(document.activeElement)) {
      refs.current[next]?.focus();
    }
  };

  const write = (idx: number, value: string) => setGrid((g) => g.map((v, i) => (i === idx ? value : v)));

  const onType = (idx: number, value: string) => {
    write(idx, value);
    const { max } = columnCeiling(scoreFormat, Math.floor(idx / 2), columns.length);
    const n = Number(value);
    const complete = value !== '' && Number.isInteger(n) && (value === '0' || n * 10 > max);
    if (complete && idx < cellCount - 1) {
      setActive(idx + 1);
      refs.current[idx + 1]?.focus();
    }
  };

  const pick = (n: number) => {
    write(active, String(n));
    if (active < cellCount - 1) goTo(active + 1);
  };

  /** Qui gagne CETTE manche (pour peindre sa case), une fois les deux scores saisis. */
  const setWinner = (col: number): 1 | 2 | null => {
    const a = grid[col * 2].trim();
    const b = grid[col * 2 + 1].trim();
    if (a === '' || b === '' || a === b) return null;
    return Number(a) > Number(b) ? 1 : 2;
  };

  const activeCol = Math.floor(active / 2);
  const ceiling = columnCeiling(scoreFormat, activeCol, columns.length);
  const chipMax = ceiling.tieBreak ? 11 : ceiling.max;
  const scoreLine = sets ? sets.map(([a, b]) => `${a}-${b}`).join('  ') : '';
  const setsWon = (slot: 1 | 2) => (sets ?? []).filter(([a, b]) => (slot === 1 ? a > b : b > a)).length;

  const cellSize = isDesktop ? 58 : 52;
  const now = Date.now();

  const pill = (bg: string, color: string): CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, height: 26, padding: '0 10px', borderRadius: 999,
    background: bg, color, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
  });
  const smallBtn: CSSProperties = { height: 40, fontSize: 13, padding: '0 14px' };

  return (
    <div role="dialog" aria-modal="true" aria-label={`Score : ${teamName(1)} contre ${teamName(2)}`}
      style={{
        position: 'fixed', inset: 0, zIndex: 70, display: 'flex',
        alignItems: isDesktop ? 'center' : 'flex-end', justifyContent: 'center',
        background: 'rgba(8,14,24,.45)', backdropFilter: 'blur(3px)', animation: 'sp-fade .2s ease',
      }}
      {...veil}>
      <div onClick={(e) => e.stopPropagation()} style={{
        position: 'relative', overflow: 'hidden', boxSizing: 'border-box',
        background: th.bg, borderRadius: isDesktop ? 22 : '22px 22px 0 0',
        boxShadow: '0 24px 70px rgba(8,14,24,.35)',
        padding: isDesktop ? '22px 24px 22px' : '10px 18px calc(18px + env(safe-area-inset-bottom))',
        width: '100%', maxWidth: isDesktop ? 520 : '100%', maxHeight: '92dvh', overflowY: 'auto',
        display: 'flex', flexDirection: 'column', gap: 16,
        animation: isDesktop ? 'sp-fade .2s ease' : 'sp-sheet-in .3s cubic-bezier(.2,.8,.2,1)',
      }}>
        {/* Le filet de signature en tête : la feuille appartient à l'épreuve. */}
        <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: mark }} />
        {!isDesktop && (
          <div aria-hidden style={{ width: 36, height: 4, borderRadius: 999, background: th.lineStrong, margin: '2px auto 0' }} />
        )}

        {/* En-tête : où l'on est, et le format — c'est lui qui dit combien de cases remplir. */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: sigInk }}>
              {match.label}
            </div>
            <div style={{ fontFamily: th.fontUI, fontSize: 22, fontWeight: 700, letterSpacing: -0.4, color: th.text, marginTop: 2 }}>
              {isCorrection ? 'Corriger le score' : 'Saisie du score'}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" style={{
            width: 36, height: 36, borderRadius: 999, border: 'none', cursor: 'pointer', flexShrink: 0,
            background: th.surface2, color: th.textMute, fontSize: 18, lineHeight: 1,
          }}>✕</button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: -6 }}>
          <span style={pill(notionWash(th.mode, sig, 0.14, th.bg), sigInk)}>{formatShort(scoreFormat)}{spec.noAd ? ' · point décisif' : ''}</span>
          {match.startedAt && !isCorrection && (
            <span style={pill(notionWash(th.mode, tints.live, 0.16, th.bg), liveInk(th.mode))}>
              <span aria-hidden style={{ width: 7, height: 7, borderRadius: 999, background: tints.live }} />
              En cours · {elapsedLabel(match.startedAt, now)}
            </span>
          )}
          {match.courtLabel && (
            <span style={pill(notionWash(th.mode, tints.court, 0.14, th.bg), notionInk(th.mode, tints.court))}>{match.courtLabel}</span>
          )}
        </div>

        {/* La carte de score. */}
        <div style={{ borderRadius: 16, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: '12px 12px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 8 }}>
            <span style={{ flex: 1 }} />
            {columns.map((c, i) => (
              <span key={c} style={{
                width: cellSize, textAlign: 'center', fontFamily: th.fontUI, fontSize: 11, fontWeight: 600,
                color: i === activeCol ? sigInk : th.textFaint, transition: 'color .15s',
              }}>{c}</span>
            ))}
          </div>

          {[1, 2].map((teamNo) => {
            const slot = teamNo as 1 | 2;
            const t = team(slot);
            const won = winner === slot;
            const lost = winner !== null && !won;
            return (
              <div key={teamNo} style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0 8px 10px', position: 'relative',
                borderTop: teamNo === 2 ? `1px solid ${th.line}` : undefined,
              }}>
                <span aria-hidden style={{
                  position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, borderRadius: 3,
                  background: won ? mark : 'transparent', transition: 'background .2s',
                }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                    {t?.seed != null && (
                      <SeedBadge seed={t.seed} size={10.5} />
                    )}
                    {won && (
                      <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, color: sigInk }}>✓ Vainqueur</span>
                    )}
                  </div>
                  {(t ? t.players : ['—']).map((p) => (
                    <div key={p} style={{
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      fontFamily: th.fontUI, fontSize: 14.5, lineHeight: 1.3, fontWeight: won ? 700 : 600, color: lost ? th.textMute : th.text,
                    }}>{p}</div>
                  ))}
                </div>
                {columns.map((c, col) => {
                  const idx = col * 2 + (teamNo - 1);
                  const cellWon = setWinner(col) === slot;
                  const isActive = idx === active;
                  return (
                    <input
                      key={idx}
                      ref={(el) => { refs.current[idx] = el; }}
                      type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2} autoComplete="off" enterKeyHint="done" value={grid[idx]}
                      aria-label={`Éq. ${teamNo} · ${c}`}
                      onFocus={(e) => { setActive(idx); e.currentTarget.select(); }}
                      onChange={(e) => onType(idx, e.target.value.replace(/\D/g, '').slice(0, 2))}
                      style={{
                        width: cellSize, height: cellSize, flexShrink: 0, boxSizing: 'border-box', borderRadius: 12,
                        border: 'none', outline: 'none',
                        background: cellWon ? mark : th.surface2,
                        color: cellWon ? markInk : th.text,
                        boxShadow: isActive
                          ? `0 0 0 2px ${mark}, 0 6px 18px ${blend(mark, th.bg, 0.25)}`
                          : `inset 0 0 0 1px ${th.line}`,
                        fontFamily: th.fontMono, fontSize: 24, fontWeight: 700, textAlign: 'center',
                        fontVariantNumeric: 'tabular-nums', transition: 'background .15s, box-shadow .15s, color .15s',
                      }}
                    />
                  );
                })}
              </div>
            );
          })}

          {/* Raccourcis : la case active se remplit d'un tap et la suivante prend la main. */}
          <div style={{ borderTop: `1px solid ${th.line}`, marginTop: 4, paddingTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, gap: 8 }}>
              <span style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.textMute }}>
                {`Éq. ${(active % 2) + 1} · ${columns[activeCol]}`}
              </span>
              {hint && (
                <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>
                  <span>{columns[columns.length - 1]}</span> <span>{hint}</span>
                </span>
              )}
            </div>
            <div role="group" aria-label="Score rapide" style={{
              display: 'grid', gridTemplateColumns: `repeat(${chipMax + 1 <= 8 ? chipMax + 1 : Math.ceil((chipMax + 1) / 2)}, 1fr)`, gap: 6,
            }}>
              {Array.from({ length: chipMax + 1 }, (_, n) => {
                const on = grid[active] === String(n);
                return (
                  <button key={n} type="button" aria-label={`Mettre ${n}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(n)}
                    style={{
                      height: 40, borderRadius: 10, border: 'none', cursor: 'pointer',
                      background: on ? mark : th.surface2, color: on ? markInk : th.text,
                      boxShadow: on ? 'none' : `inset 0 0 0 1px ${th.line}`,
                      fontFamily: th.fontMono, fontSize: 16, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                    }}>{n}</button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Le verdict, AVANT d'enregistrer : qui gagne, et comment. */}
        {problem ? (
          <div role="status" style={{
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.danger,
            padding: '10px 12px', borderRadius: 12, background: notionWash(th.mode, tints.danger, 0.1, th.bg),
          }}>
            {problem}
          </div>
        ) : winner ? (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12,
            background: notionWash(th.mode, sig, 0.12, th.bg),
          }}>
            <span aria-hidden style={{
              width: 28, height: 28, borderRadius: 999, background: mark, color: markInk, flexShrink: 0,
              display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 700,
            }}>✓</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{
                fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>Victoire de {teamName(winner)}</div>
              <div style={{ fontFamily: th.fontMono, fontSize: 12.5, fontWeight: 600, color: sigInk, fontVariantNumeric: 'tabular-nums' }}>
                {sets && sets.length > 1 ? `${setsWon(winner)} sets à ${setsWon(winner === 1 ? 2 : 1)} · ` : ''}{scoreLine}
              </div>
            </div>
          </div>
        ) : null}

        <Btn variant="primary" full disabled={winner === null}
          onClick={() => { if (sets && winner) onSubmit({ sets, winner }); }}>
          Enregistrer le score
        </Btn>

        {/* Gestes secondaires : lancement, effacement, forfait (un geste de plus, et nommé). */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {onStart && <Btn variant="surface" onClick={onStart} style={smallBtn}>Lancer le match</Btn>}
          {onUnstart && <Btn variant="surface" onClick={onUnstart} style={smallBtn}>Annuler le lancement</Btn>}
          {isCorrection && <Btn variant="surface" onClick={onClear} style={smallBtn}>Effacer le score</Btn>}
          <Btn variant="surface" onClick={() => setForfeitOpen((o) => !o)}
            style={{ ...smallBtn, color: notionInk(th.mode, tints.danger) }}>
            Forfait / abandon…
          </Btn>
        </div>

        {forfeitOpen && (
          <div style={{
            borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 8,
            background: notionWash(th.mode, tints.danger, 0.08, th.bg),
            boxShadow: `inset 0 0 0 1px ${notionWash(th.mode, tints.danger, 0.3, th.bg)}`,
          }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
              Quel binôme déclare forfait ? L&apos;autre est qualifié sans score.
            </div>
            {([1, 2] as const).map((slot) => (
              <button key={slot} type="button" aria-label={`Forfait Éq. ${slot}`}
                onClick={() => onSubmit({ winner: slot === 1 ? 2 : 1, forfeitTeam: slot })}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer',
                  padding: '10px 12px', borderRadius: 10, border: 'none', background: th.bg,
                  boxShadow: `inset 0 0 0 1px ${th.line}`, color: th.text, fontFamily: th.fontUI,
                }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: notionInk(th.mode, tints.danger), flexShrink: 0 }}>Éq. {slot}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {teamName(slot)}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: th.textMute, flexShrink: 0 }}>déclare forfait</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
