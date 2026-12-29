'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { Icon } from '@/components/ui/Icon';
import { Btn } from '@/components/ui/atoms';
import { liveInk, tournoiPaper } from '@/lib/tournament/tournamentTheme';
import type { DrawMatch, DrawTeamRef } from '@/lib/api';

/** Cadence de la lecture automatique — le temps de lire un nom à voix haute. */
const AUTO_MS = 2600;

/** Une place du tour 1 : ce qu'elle porte, et si elle se tire ou se pose. */
interface Cell {
  key: string;
  matchLabel: string;
  matchPosition: number;
  slot: 1 | 2;
  team: DrawTeamRef | null;
  bye: boolean;
}

/**
 * **Le tirage au sort, devant la salle.**
 *
 * ⚠️ **C'est une RÉVÉLATION, pas un tirage.** Le tableau est déjà tiré et enregistré quand cet
 * écran s'ouvre ; il ne fait que le dévoiler place par place. Tirer ici produirait un second
 * résultat, et l'écran raconterait à la salle autre chose que ce que porte le tournoi — le
 * pire défaut possible pour une cérémonie dont l'objet est justement d'être la preuve.
 *
 * ⚠️ **Les têtes de série sont là dès le début.** Elles ne se tirent pas : la règle les place à
 * leur rang, et c'est le cadre qu'on affiche au mur avant de commencer. Seules les paires
 * réellement tirées au sort se dévoilent une par une — c'est le déroulé d'un vrai tirage, et
 * ça évite de faire mine de tirer ce qui était décidé d'avance.
 *
 * ⚠️ **Les exempts sont visibles d'emblée** eux aussi : leur position est structurelle, pas
 * tirée.
 */
export function DrawCeremony({ matches, seedCount, tournamentName, onClose }: {
  matches: DrawMatch[];
  /** Combien de paires sont protégées — elles sont posées, pas tirées. */
  seedCount: number;
  tournamentName: string;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const paper = tournoiPaper(th.mode);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [revealed, setRevealed] = useState(0);
  const [auto, setAuto] = useState(false);

  const cells: Cell[] = useMemo(
    () => matches
      .filter((m) => m.round === 1)
      .sort((a, b) => a.position - b.position)
      .flatMap((m) => ([1, 2] as const).map((slot) => ({
        key: `${m.id}:${slot}`,
        matchLabel: m.label,
        matchPosition: m.position,
        slot,
        team: slot === 1 ? m.teamA : m.teamB,
        bye: slot === 1 ? m.teamABye : m.teamBBye,
      }))),
    [matches],
  );

  /** Ce qui se tire : les paires non protégées, dans l'ordre des places du tableau. */
  const drawn = useMemo(
    () => cells.filter((c) => c.team != null && (c.team.seed ?? 0) > seedCount),
    [cells, seedCount],
  );
  const done = revealed >= drawn.length;

  const next = useCallback(() => setRevealed((r) => Math.min(r + 1, drawn.length)), [drawn.length]);

  // Lecture automatique : elle s'arrête TOUTE SEULE à la dernière paire, sinon le bouton
  // « pause » resterait allumé sur un écran qui ne bouge plus.
  useEffect(() => {
    if (!auto || done) { if (done) setAuto(false); return; }
    const h = setTimeout(next, AUTO_MS);
    return () => clearTimeout(h);
  }, [auto, done, revealed, next]);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // Échap ferme, Espace et → avancent : une cérémonie se pilote au clavier, depuis le fond
  // de la salle, avec une télécommande qui envoie ces touches.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) { onClose(); return; }
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, onClose]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void rootRef.current?.requestFullscreen?.();
  };

  /** L'index de révélation d'une place, ou -1 si elle n'est pas tirée (TS, exempt, vide). */
  const drawIndex = (c: Cell) => drawn.findIndex((d) => d.key === c.key);

  const byMatch = useMemo(() => {
    const out = new Map<number, Cell[]>();
    for (const c of cells) {
      if (!out.has(c.matchPosition)) out.set(c.matchPosition, []);
      out.get(c.matchPosition)!.push(c);
    }
    return [...out.entries()].sort(([a], [b]) => a - b);
  }, [cells]);

  return (
    <div ref={rootRef} style={{
      position: 'fixed', inset: 0, zIndex: 200, background: th.bg,
      display: 'flex', flexDirection: 'column', overflow: 'auto',
    }}>
      <style>{`
        .tcm-in { animation: tcm-pop .45s cubic-bezier(.34,1.56,.64,1) both; }
        @keyframes tcm-pop { 0% { opacity: 0; transform: scale(.88); } 100% { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) { .tcm-in { animation: none; } }
      `}</style>

      {/* ⚠️ **Le papier de la SECTION, pas la brume de l'agenda.** Cet en-tête portait
          `HERO_GRADIENT` — l'écran de tirage était donc le seul de la section à ne pas
          ressembler à la fiche tournoi ni à l'écran de salle, et il est justement celui qu'on
          projette devant la salle. Deux dégradés à tenir d'accord en valaient un. */}
      <header style={{ background: paper.background, color: paper.ink, padding: '16px 24px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0,
              color: paper.inkMuted,
            }}>Tirage au sort</div>
            <h1 style={{ margin: '2px 0 0', fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 30, letterSpacing: -0.4 }}>
              {tournamentName}
            </h1>
          </div>
          <span style={{ marginLeft: 'auto', fontFamily: th.fontMono, fontSize: 20, fontWeight: 700, color: paper.ink }}>
            {revealed} / {drawn.length}
          </span>
          <button type="button" onClick={toggleFullscreen} aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}
            style={chrome(th.fontUI, paper.veil)}>
            <Icon name={fullscreen ? 'x' : 'grid'} size={18} color={paper.ink} />
          </button>
          <button type="button" onClick={onClose} aria-label="Fermer le tirage" style={chrome(th.fontUI, paper.veil)}>
            <Icon name="x" size={19} color={paper.ink} />
          </button>
        </div>
      </header>

      <main style={{ flex: 1, padding: '22px 24px 26px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(420px, 100%), 1fr))', gap: 14 }}>
          {byMatch.map(([position, slots]) => (
            <div key={position} style={{
              background: th.surface, borderRadius: 16, padding: '14px 16px',
              boxShadow: `inset 0 0 0 1px ${th.line}`,
            }}>
              <div style={{
                fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, letterSpacing: 0,
                color: th.textFaint, marginBottom: 10,
              }}>{slots[0].matchLabel} · M{position}</div>
              {slots.map((c) => {
                const idx = drawIndex(c);
                const isDrawn = idx >= 0;
                const shown = !isDrawn || idx < revealed;
                const justShown = isDrawn && idx === revealed - 1;
                return (
                  <SlotLine key={c.key} cell={c} shown={shown} justShown={justShown} seedCount={seedCount} />
                );
              })}
            </div>
          ))}
        </div>
      </main>

      <footer style={{
        position: 'sticky', bottom: 0, background: th.bg, borderTop: `1px solid ${th.line}`,
        padding: '12px 24px calc(12px + env(safe-area-inset-bottom))',
        display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center',
      }}>
        <Btn variant="primary" onClick={next} disabled={done} style={{ height: 46, fontSize: 15 }}>
          {done ? 'Tirage terminé' : 'Paire suivante'}
        </Btn>
        <Btn variant="surface" onClick={() => setAuto((a) => !a)} disabled={done} style={{ height: 46, fontSize: 14.5 }}>
          {auto ? 'Mettre en pause' : 'Lecture automatique'}
        </Btn>
        <Btn variant="surface" onClick={() => { setAuto(false); setRevealed(drawn.length); }} disabled={done}
          style={{ height: 46, fontSize: 14.5 }}>
          Tout révéler
        </Btn>
        <Btn variant="surface" onClick={() => { setAuto(false); setRevealed(0); }} style={{ height: 46, fontSize: 14.5 }}>
          Recommencer
        </Btn>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginLeft: 'auto' }}>
          Espace ou → pour avancer
        </span>
      </footer>
    </div>
  );
}

/** Une place : un nom révélé, une tête de série posée, un exempt, ou l'attente. */
function SlotLine({ cell, shown, justShown, seedCount }: {
  cell: Cell; shown: boolean; justShown: boolean; seedCount: number;
}) {
  const { th } = useTheme();
  const seeded = cell.team != null && (cell.team.seed ?? 0) <= seedCount;

  if (cell.bye || !cell.team) {
    return (
      <div style={{
        fontFamily: th.fontUI, fontSize: 19, fontStyle: 'italic',
        color: th.textFaint, padding: '7px 2px',
      }}>Exempt</div>
    );
  }

  if (!shown) {
    return (
      <div style={{
        fontFamily: th.fontUI, fontSize: 19, fontWeight: 600, color: th.textFaint,
        padding: '7px 2px', letterSpacing: 4,
      }} aria-label="Paire à tirer">• • •</div>
    );
  }

  return (
    <div className={justShown ? 'tcm-in' : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 2px' }}>
      {cell.team.seed != null && (
        // ⚠️ La signature de l'épreuve, pas l'accent du CLUB : une tête de série appartient à
        // l'ÉPREUVE. L'accent reste la couleur des gestes. Pleine = protégée, lavis = tirée.
        <SeedBadge seed={cell.team.seed} strong={seeded} size={12} style={{ padding: '2px 7px', borderRadius: 6 }} />
      )}
      <span style={{
        fontFamily: th.fontUI, fontSize: 21, fontWeight: 700,
        // ⚠️ `liveInk`, jamais `ACCENTS.emerald` brut : le vert vif ne fait que 2,5:1 sur blanc,
        // et le nom qu'on vient de tirer serait le texte le moins lisible de l'écran.
        color: justShown ? liveInk(th.mode) : th.text,
      }}>{cell.team.players.join(' / ')}</span>
    </div>
  );
}

/** ⚠️ Le lavis vient du papier : un blanc à 55 % posé sur le papier de nuit fait deux pavés laiteux. */
const chrome = (fontUI: string, veil: string) => ({
  border: 'none', background: veil, borderRadius: 10,
  width: 40, height: 40, cursor: 'pointer', fontFamily: fontUI,
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
});
