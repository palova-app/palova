'use client';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { PublicDrawMatch, PublicDrawTeam, PublicTournamentDraw } from '@/lib/api';
import { teamLabel } from '@/components/tournament/DrawMatchCard';
import { existingMatches, groupByRound, isLive, matchNumber, slotSourceLabel } from '@/lib/tournament/tournamentDraw';
import { PODIUM_TINTS } from '@/lib/tournament/tournamentTheme';
import { inkOn, shade } from '@/lib/theme/theme';
import { callQueue, courtName, destination, drawStats, nextOnCourt, pairShort, pairsWall, slotCandidates, type Upset } from '@/lib/tournament/tvScenes';
import { digits, display, glass, label, useTvLook, type TvLook } from './tvLook';

/**
 * **Les scènes de l'écran de salle — langage « verre et lumière » (`tvLook.ts`).**
 *
 * Une scène = UNE idée, UN point focal, lisible à huit mètres. Les matchs sont dessinés ici par
 * `TvMatch` et plus par `DrawMatchCard` : celui-ci sert aussi la feuille du site, et la télé a
 * désormais son propre registre (verre, typo d'affiche, pavés de score). ⚠️ `TvMatch` ne JUGE
 * rien : l'état d'un match vient de `isLive`/`winner`, les places vides de `slotSourceLabel`
 * et `slotCandidates` — les mêmes juges que le site.
 *
 * ⚠️ Les animations sont en `<style>` local (`TvStyles`), jamais dans `globals.css` : Turbopack
 * ne reprend pas toujours une `@keyframes` globale sans redémarrer le serveur. Elles vivent sous
 * `prefers-reduced-motion: no-preference` : sans mouvement, le contenu est le même, immobile.
 */

export function TvStyles() {
  return (
    <style>{`
      @media (prefers-reduced-motion: no-preference) {
        .tv-enter { animation: tv-enter .8s cubic-bezier(.16,1,.3,1) both; }
        .tv-rise { animation: tv-rise .9s cubic-bezier(.16,1,.3,1) both; }
        .tv-pop { animation: tv-pop .7s cubic-bezier(.34,1.56,.64,1) both; }
        .tv-grow { transform-origin: bottom; animation: tv-grow 1.1s cubic-bezier(.16,1,.3,1) both; }
        .tv-word { display: inline-block; animation: tv-word .9s cubic-bezier(.16,1,.3,1) both; }
        .tv-sweep { position: relative; overflow: hidden; padding-bottom: .08em; }
        .tv-sweep::after { content: ''; position: absolute; inset: -10% -5%; background: linear-gradient(100deg, transparent 35%, rgba(255,255,255,.65) 50%, transparent 65%); transform: translateX(-120%); animation: tv-sweep 2.6s ease-out .9s both; pointer-events: none; mix-blend-mode: overlay; }
        .tv-confetti { animation: tv-fall var(--d) linear var(--delay) infinite; }
        .tv-pulse { animation: tv-pulse 1.8s ease-in-out infinite; }
        .tv-drain { animation: tv-drain var(--dur) linear both; }
        .tv-drift-a { animation: tv-drift-a 38s ease-in-out infinite alternate; }
        .tv-drift-b { animation: tv-drift-b 46s ease-in-out infinite alternate; }
        .tv-drift-c { animation: tv-drift-c 54s ease-in-out infinite alternate; }
        .tv-ticker[data-run="true"] { animation: tv-ticker var(--dur) linear infinite; }
      }
      @keyframes tv-enter { from { opacity: 0; transform: translateY(24px); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
      @keyframes tv-rise { from { opacity: 0; transform: translateY(70px) scale(.97); } to { opacity: 1; transform: none; } }
      @keyframes tv-pop { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
      @keyframes tv-grow { from { transform: scaleY(0); } to { transform: none; } }
      @keyframes tv-word { from { opacity: 0; transform: translateY(0.6em) rotate(2deg); filter: blur(8px); } to { opacity: 1; transform: none; filter: none; } }
      @keyframes tv-sweep { to { transform: translateX(120%); } }
      @keyframes tv-fall { from { transform: translateY(-10vh) rotate(0); } to { transform: translateY(115vh) rotate(760deg); } }
      @keyframes tv-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(23,165,103,.55); } 60% { box-shadow: 0 0 0 12px rgba(23,165,103,0); } }
      @keyframes tv-drain { from { width: 100%; } to { width: 0%; } }
      @keyframes tv-drift-a { from { transform: translate(0,0) scale(1); } to { transform: translate(12vw, 8vh) scale(1.15); } }
      @keyframes tv-drift-b { from { transform: translate(0,0) scale(1.1); } to { transform: translate(-10vw, -6vh) scale(.95); } }
      @keyframes tv-drift-c { from { transform: translate(0,0); } to { transform: translate(-6vw, 10vh); } }
      @keyframes tv-ticker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    `}</style>
  );
}

/**
 * **Le fond de lumière** — trois halos qui dérivent très lentement sur un bleu de base, et un grain
 * léger. C'est ce fond, plus que n'importe quel ornement, qui fait qu'une télé paraît vivante
 * quand rien ne se passe. ⚠️ Les halos sont des dégradés de la SIGNATURE et de blanc : aucune
 * couleur étrangère.
 */
export function TvBackdrop({ l }: { l: TvLook }) {
  const blob = (color: string, size: string, pos: CSSProperties, cls: string, opacity: number): ReactNode => (
    <div aria-hidden className={cls} style={{
      position: 'absolute', width: size, height: size, borderRadius: '50%',
      background: `radial-gradient(circle, ${color} 0%, transparent 65%)`, opacity, ...pos,
    }} />
  );
  const grain = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='.55'/></svg>\")";
  return (
    <div aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: l.base, zIndex: 0 }}>
      {blob(l.accent, '70vw', { left: '-18vw', top: '-30vw' }, 'tv-drift-a', l.night ? 0.5 : 0.28)}
      {blob(l.night ? '#1d4f86' : '#ffffff', '60vw', { right: '-15vw', top: '5vh' }, 'tv-drift-b', l.night ? 0.55 : 0.95)}
      {blob(l.accent, '55vw', { right: '5vw', bottom: '-35vw' }, 'tv-drift-c', l.night ? 0.35 : 0.2)}
      <div style={{ position: 'absolute', inset: 0, backgroundImage: grain, opacity: l.night ? 0.07 : 0.05, mixBlendMode: 'overlay' }} />
    </div>
  );
}

const stagger = (i: number, step = 70): CSSProperties => ({ animationDelay: `${Math.min(i * step, 1000)}ms` });

/** Un chiffre qui MONTE jusqu'à sa valeur. Sans rAF (jsdom) ou sous animations réduites, posé d'emblée. */
function useCountUp(target: number, ms = 1500): number {
  const [v, setV] = useState(target);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - k, 4))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    setV(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/** Chrono d'un match en cours, à la seconde : « 23:14 », « 1:05:02 ». */
export function liveClock(startedAt: string | null, now: Date): string {
  if (!startedAt) return '0:00';
  const s = Math.max(0, Math.floor((now.getTime() - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Une tête de série : petit carré plein de l'accent. Rien (mais la place) sans rang. */
function Seed({ l, seed, size = 34 }: { l: TvLook; seed: number | null; size?: number }) {
  if (seed == null) return <span aria-hidden style={{ width: size, flexShrink: 0 }} />;
  return (
    <span title={`Tête de série ${seed}`} style={{
      width: size, height: size, borderRadius: size * 0.3, flexShrink: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: l.accent, ...digits(l, size * 0.5, 700), color: l.onAccent,
    } as CSSProperties}>{seed}</span>
  );
}

/** La pastille « en direct » : le seul vert de l'écran. */
export function LivePill({ l, text = 'En direct', size = 16 }: { l: TvLook; text?: string; size?: number }) {
  return (
    <span className="tv-pulse" style={{
      display: 'inline-flex', alignItems: 'center', gap: 8, padding: `${size * 0.35}px ${size * 0.8}px`,
      borderRadius: 999, background: l.live, color: l.onLive,
      fontFamily: l.font, fontSize: size, fontWeight: 700, letterSpacing: 0.2, flexShrink: 0,
    }}>
      <span style={{ width: size * 0.45, height: size * 0.45, borderRadius: '50%', background: l.onLive }} />
      {text}
    </span>
  );
}

// ───────────────────────────────────────────────────────────── UN MATCH

/**
 * Une ligne d'équipe. La place encore vide NOMME ses deux candidats quand l'amont direct les
 * connaît (« Vainqueur M9 — Moreau / Michel ou Roux / Morel »), sinon sa seule provenance.
 */
function TeamLine({ l, m, slot, all, size }: { l: TvLook; m: PublicDrawMatch; slot: 1 | 2; all: PublicDrawMatch[]; size: number }) {
  const t = slot === 1 ? m.teamA : m.teamB;
  const decided = m.winner != null;
  const won = m.winner === slot;
  const scores = (m.sets ?? []).map((s) => (slot === 1 ? s[0] : s[1]));
  const cand = t ? null : slotCandidates(m, slot, all);
  const source = t ? '' : slotSourceLabel(m, slot, all) || 'À déterminer';
  const pav = Math.round(size * 1.35);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: pav + 10, padding: '5px 0' }}>
      <Seed l={l} seed={t?.seed ?? null} size={Math.round(size * 0.85)} />
      <div style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {t ? (
          <span style={{ ...display(l, size, decided && !won ? 600 : 700), color: decided && !won ? l.mute : l.ink }}>
            {teamLabel(t)}
          </span>
        ) : (
          <>
            <span style={{ ...label(l, size * 0.55, 600), color: l.faint, marginRight: 12 }}>{source}</span>
            {cand && (
              <span style={{ ...display(l, size * 0.8, 600), color: l.mute }}>
                {pairShort(cand[0])}<span style={{ color: l.faint, fontWeight: 500, margin: '0 10px' }}>ou</span>{pairShort(cand[1])}
              </span>
            )}
          </>
        )}
        {m.forfeitTeam === slot && <span style={{ ...label(l, size * 0.6, 600), marginLeft: 12 }}>forfait</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
        {scores.map((v, i) => {
          const setWon = (m.sets?.[i]?.[slot - 1] ?? 0) > (m.sets?.[i]?.[2 - slot] ?? 0);
          return (
            <span key={i} style={{
              width: pav, height: pav, borderRadius: pav * 0.26,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: setWon ? l.accent : l.chip,
              ...digits(l, size * 0.9, 700), ...(setWon ? { color: l.onAccent } : { color: l.mute }),
            }}>{v}</span>
          );
        })}
      </div>
    </div>
  );
}

/**
 * **Un match sur la télé.** Verre, deux lignes, un en-tête discret. `head` remplace l'en-tête
 * (le terrain en grand, sur la scène « En ce moment »).
 */
export function TvMatch({ l, m, all, now, size = 34, head, style }: {
  l: TvLook; m: PublicDrawMatch; all: PublicDrawMatch[]; now: Date; size?: number; head?: ReactNode; style?: CSSProperties;
}) {
  const live = isLive(m);
  const isFinal = m.winnerRank === 1;
  return (
    <div style={{
      ...glass(l, 26), padding: '20px 26px 16px',
      ...(live ? { boxShadow: `inset 0 0 0 2px ${l.live}, ${l.glassShadow}` } : null),
      ...(isFinal ? { boxShadow: `inset 0 0 0 2px ${PODIUM_TINTS[0]}, ${l.glassShadow}` } : null),
      ...style,
    }}>
      {head ?? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <span style={{ ...label(l, 16, 700), color: l.faint }}>M{matchNumber(m, all)}</span>
          <span style={{ ...label(l, 17, 600), color: isFinal ? shade(PODIUM_TINTS[0], l.night ? 1.25 : 0.8) : l.mute }}>{m.label}</span>
          {live && (
            <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 12 }}>
              {m.courtLabel && <span style={{ ...label(l, 17, 700), color: l.ink }}>{courtName(m.courtLabel)}</span>}
              <span style={{ ...digits(l, 18, 600), color: l.mute }}>{liveClock(m.startedAt, now)}</span>
              <LivePill l={l} text="Live" size={13} />
            </span>
          )}
          {!live && m.winner == null && m.teamA && m.teamB && (
            <span style={{ marginLeft: 'auto', ...label(l, 16, 700), color: l.accent }}>{m.courtLabel ? `à suivre · ${courtName(m.courtLabel)}` : 'prêt'}</span>
          )}
        </div>
      )}
      <TeamLine l={l} m={m} slot={1} all={all} size={size} />
      <div style={{ height: 1, background: l.line }} />
      <TeamLine l={l} m={m} slot={2} all={all} size={size} />
    </div>
  );
}

/** Le cadre d'une scène : pleine hauteur, contenu centré. */
function Scene({ children, gap = 28 }: { children: ReactNode; gap?: number }) {
  return (
    <section className="tv-enter" style={{
      display: 'flex', flexDirection: 'column', justifyContent: 'safe center', gap, height: '100%', minHeight: 0,
    }}>{children}</section>
  );
}

// ───────────────────────────────────────────────────────────── EN CE MOMENT

/** Un bloc par terrain en cours — le TERRAIN en tête, et le chrono à la seconde. */
export function TvLiveScene({ draw, now }: { draw: PublicTournamentDraw; now: Date }) {
  const l = useTvLook();
  const live = draw.matches.filter((m) => isLive(m))
    .sort((a, b) => (a.courtLabel ?? '').localeCompare(b.courtLabel ?? '', 'fr', { numeric: true }));
  const one = live.length === 1;
  return (
    <Scene>
      <div style={{
        display: 'grid', gap: 30, width: '100%', margin: '0 auto',
        gridTemplateColumns: `repeat(${one ? 1 : 2}, minmax(0, 1fr))`, maxWidth: one ? 1200 : undefined,
      }}>
        {live.map((m, i) => {
          const next = nextOnCourt(draw.matches, m.courtLabel);
          return (
          <div key={m.id} className="tv-rise" style={stagger(i, 120)}>
            <TvMatch l={l} m={m} all={draw.matches} now={now} size={one ? 48 : 38}
              style={{ padding: '26px 32px 20px' }}
              head={(
                <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 14 }}>
                  <span style={display(l, one ? 64 : 48)}>{m.courtLabel ? courtName(m.courtLabel) : 'Sur le court'}</span>
                  <LivePill l={l} text="Live" size={15} />
                  <span style={{ ...label(l, 18, 600), color: l.faint }}>{m.label}</span>
                  <span style={{ marginLeft: 'auto', ...digits(l, one ? 48 : 38, 600), color: l.mute }}>{liveClock(m.startedAt, now)}</span>
                </div>
              )} />
            {next?.teamA && next.teamB && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, padding: '14px 32px 0', minWidth: 0 }}>
                <span style={{ ...label(l, 20, 800), color: l.accent, flexShrink: 0 }}>À suivre ici</span>
                <span style={{ ...label(l, 24, 650), color: l.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {pairShort(next.teamA)} – {pairShort(next.teamB)}
                </span>
              </div>
            )}
          </div>
          );
        })}
      </div>
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── À L'APPEL

function BigPair({ l, t, size, align = 'left' }: { l: TvLook; t: PublicDrawTeam; size: number; align?: 'left' | 'right' }) {
  return (
    <div style={{ minWidth: 0, textAlign: align }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, justifyContent: align === 'right' ? 'flex-end' : 'flex-start', marginBottom: 12 }}>
        {t.seed != null && <span style={{ ...label(l, 20, 700), color: l.accent }}>Tête de série {t.seed}</span>}
      </div>
      <div style={{ ...display(l, size), lineHeight: 0.98 }}>{t.players[0]}</div>
      <div style={{ ...display(l, size), lineHeight: 0.98, color: l.mute }}>{t.players[1]}</div>
    </div>
  );
}

/**
 * **À l'appel** — le prochain match en affiche : les deux paires face à face, un « VS » en
 * contour, puis la file. ⚠️ La scène garde le nom « À jouer » dans la navigation (même file).
 */
export function TvCallScene({ draw, now }: { draw: PublicTournamentDraw; now: Date }) {
  const l = useTvLook();
  const [next, ...rest] = callQueue(draw.matches);
  if (!next || !next.teamA || !next.teamB) return null;
  const longest = Math.max(...[...next.teamA.players, ...next.teamB.players].map((p) => p.length));
  const size = Math.max(48, Math.min(84, Math.floor(700 / (0.55 * longest))));
  return (
    <Scene gap={26}>
      <div className="tv-rise" style={{ ...glass(l, 36), padding: '34px 44px 40px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 26 }}>
          <span style={{ ...label(l, 22, 700), color: l.accent }}>Prochain match</span>
          <span style={{ ...label(l, 20, 600), color: l.faint }}>M{matchNumber(next, draw.matches)} · {next.label}</span>
          {next.courtLabel && <span style={{ marginLeft: 'auto', ...display(l, 36) }}>{courtName(next.courtLabel)}</span>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 40 }}>
          <BigPair l={l} t={next.teamA} size={size} />
          <span className="tv-pop" style={{
            ...display(l, 120, 900), color: 'transparent', WebkitTextStroke: `2px ${l.accent}`, animationDelay: '350ms',
          }}>VS</span>
          <BigPair l={l} t={next.teamB} size={size} align="right" />
        </div>
      </div>
      {rest.length > 0 && (
        <div>
          <div style={{ ...label(l, 22, 700), marginBottom: 14 }}>
            Ensuite · {rest.length} {rest.length > 1 ? 'matchs prêts' : 'match prêt'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(620px, 100%), 1fr))', gap: 18 }}>
            {rest.slice(0, 4).map((m, i) => (
              <div key={m.id} className="tv-enter" style={stagger(i + 3, 110)}>
                <TvMatch l={l} m={m} all={draw.matches} now={now} size={28} />
              </div>
            ))}
          </div>
        </div>
      )}
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── LES BINÔMES

/** Le mur des engagés — avant le premier score, l'écran présente ses joueurs. */
export function TvPairsScene({ draw }: { draw: PublicTournamentDraw }) {
  const l = useTvLook();
  const pairs = pairsWall(draw.matches);
  const cols = pairs.length > 16 ? 4 : 3;
  return (
    <Scene gap={22}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 16 }}>
        {pairs.map((t, i) => (
          <div key={teamLabel(t)} className="tv-rise" style={{
            ...stagger(i, 55), ...glass(l, 22), padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 18,
          }}>
            <span style={{
              ...digits(l, 44, 800), width: 58, textAlign: 'center', flexShrink: 0,
              color: t.seed != null ? l.accent : l.faint,
            }}>{t.seed ?? '·'}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...display(l, 30, 700), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.players[0]}</div>
              <div style={{ ...display(l, 30, 700), color: l.mute, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.players[1]}</div>
            </div>
          </div>
        ))}
      </div>
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── LES CHIFFRES

function BigFigure({ l, value, text, i }: { l: TvLook; value: number; text: string; i: number }) {
  const v = useCountUp(value);
  return (
    <div className="tv-rise" style={{ ...stagger(i, 130), ...glass(l, 30), padding: '30px 34px 28px', minWidth: 0 }}>
      <div style={{ ...digits(l, 150, 800), lineHeight: 0.9 }}>{v}</div>
      <div style={{ ...label(l, 24, 600), marginTop: 16 }}>{text}</div>
    </div>
  );
}

function Story({ l, title, winner, loser, sets, note }: { l: TvLook; title: string; winner: PublicDrawTeam; loser: PublicDrawTeam; sets: string; note: string }) {
  return (
    <div style={{ ...glass(l, 30), padding: '28px 34px' }}>
      <div style={{ ...label(l, 20, 700), color: l.accent, marginBottom: 14 }}>{title}</div>
      <div style={{ ...display(l, 44) }}>{pairShort(winner)}</div>
      <div style={{ ...label(l, 22, 500), margin: '6px 0' }}>{note}</div>
      <div style={{ ...display(l, 36, 700), color: l.mute }}>{pairShort(loser)}</div>
      <div style={{ ...digits(l, 26, 600), color: l.mute, marginTop: 14 }}>{sets}</div>
    </div>
  );
}

/** **Les chiffres** — ce que le tournoi a déjà produit, et ses deux histoires du jour. */
export function TvStatsScene({ draw }: { draw: PublicTournamentDraw }) {
  const l = useTvLook();
  const s = useMemo(() => drawStats(draw), [draw]);
  const figures = [
    { value: s.scored, text: `matchs joués sur ${s.total}` },
    { value: s.games, text: 'jeux disputés' },
    { value: s.sets, text: 'manches' },
    ...(s.upsets.length > 0 ? [{ value: s.upsets.length, text: s.upsets.length > 1 ? 'surprises' : 'surprise' }]
      : s.superTieBreaks > 0 ? [{ value: s.superTieBreaks, text: s.superTieBreaks > 1 ? 'super tie-breaks' : 'super tie-break' }] : []),
  ];
  const up: Upset | undefined = s.upsets[0];
  const t = s.tightest;
  const setsOf = (m: PublicDrawMatch) => (m.sets ?? []).map(([a, b]) => (m.winner === 1 ? `${a}-${b}` : `${b}-${a}`)).join('   ');
  return (
    <Scene gap={24}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${figures.length}, minmax(0, 1fr))`, gap: 22 }}>
        {figures.map((f, i) => <BigFigure key={f.text} l={l} {...f} i={i} />)}
      </div>
      {(up || (t && t.teamA && t.teamB)) && (
        <div className="tv-enter" style={{ ...stagger(5, 130), display: 'grid', gridTemplateColumns: up && t ? '1fr 1fr' : '1fr', gap: 22 }}>
          {up && <Story l={l} title="La plus grosse surprise" winner={up.winner} loser={up.loser} sets={setsOf(up.m)} note={`bat la tête de série ${up.loserSeed}`} />}
          {t && t.teamA && t.teamB && (
            <Story l={l} title={`La bataille du jour · ${s.tightestGames} jeux`}
              winner={t.winner === 1 ? t.teamA : t.teamB} loser={t.winner === 1 ? t.teamB : t.teamA} sets={setsOf(t)} note="l'emporte contre" />
          )}
        </div>
      )}
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── UN TOUR

/** Un tour du tableau, en grille de matchs. Les exemptés tiennent sur une ligne. */
export function TvRoundScene({ draw, round, now }: { draw: PublicTournamentDraw; round: number; now: Date }) {
  const l = useTvLook();
  const g = groupByRound(existingMatches(draw.matches, draw.teamCount)).find((x) => x.round === round);
  const all = g?.matches ?? [];
  const played = all.filter((m) => !m.teamABye && !m.teamBBye);
  const exempt = all.filter((m) => m.teamABye || m.teamBBye).map((m) => teamLabel(m.teamA) || teamLabel(m.teamB)).filter(Boolean);
  return (
    <Scene gap={20}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(700px, 100%), 1fr))', gap: 18 }}>
        {played.map((m, i) => (
          <div key={m.id} className="tv-enter" style={stagger(i, 60)}>
            <TvMatch l={l} m={m} all={draw.matches} now={now} size={30} />
          </div>
        ))}
      </div>
      {exempt.length > 0 && (
        <div className="tv-enter" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'baseline', ...stagger(played.length + 1, 60) }}>
          <span style={label(l, 18, 700)}>Exemptés ce tour</span>
          {exempt.map((n) => <span key={n} style={{ ...label(l, 20, 600), color: l.ink }}>{n}</span>)}
        </div>
      )}
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── LE CLASSEMENT

export function TvRankScene({ draw }: { draw: PublicTournamentDraw }) {
  const l = useTvLook();
  const done = draw.drawStatus === 'COMPLETED';
  const rows = draw.ranking;
  const two = rows.length > 8;
  const showPoints = rows.some((r) => r.points != null);
  return (
    <Scene gap={20}>
      {!done && <div style={label(l, 20, 600)}>Classement provisoire — les places se figent au fil des matchs de classement.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: two ? '1fr 1fr' : '1fr', gap: '12px 22px', maxWidth: two ? undefined : 1100 }}>
        {rows.map((r, i) => {
          const medal = done && r.rank <= 3 ? PODIUM_TINTS[r.rank - 1] : null;
          return (
            <div key={r.rank} className="tv-enter" style={{ ...stagger(i, 45), ...glass(l, 20), padding: '14px 22px', display: 'flex', alignItems: 'center', gap: 20 }}>
              <span style={{
                ...digits(l, 26, 800), width: 50, height: 50, borderRadius: 14, flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                background: medal ?? l.chip, color: medal ? inkOn(medal) : l.mute,
              }}>{r.rank}</span>
              <span style={{ ...display(l, 28, 700), flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {r.players.join(' / ')}
              </span>
              {showPoints && r.points != null && <span style={{ ...digits(l, 24, 600), color: l.mute }}>{r.points} pts</span>}
            </div>
          );
        })}
      </div>
    </Scene>
  );
}

// ───────────────────────────────────────────────────────────── LE PODIUM

/** Confettis or / argent / bronze / accent. Décoratifs, masqués au lecteur d'écran. */
export function Confetti({ count = 70 }: { count?: number }) {
  const l = useTvLook();
  const colors = [...PODIUM_TINTS, l.accent, '#ffffff'];
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => ({
    left: (i * 37) % 100, d: 5 + ((i * 13) % 50) / 10, delay: -((i * 7) % 60) / 10,
    w: 8 + (i % 4) * 4, c: colors[i % colors.length], r: i % 3 === 0,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [count, l.accent]);
  return (
    <div aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 0 }}>
      {pieces.map((p, i) => (
        <span key={i} className="tv-confetti" style={{
          position: 'absolute', top: '-12%', left: `${p.left}%`, width: p.w, height: p.r ? p.w : p.w * 0.4,
          borderRadius: p.r ? '50%' : 2, background: p.c, opacity: 0.9,
          ['--d' as string]: `${p.d}s`, ['--delay' as string]: `${p.delay}s`,
        }} />
      ))}
    </div>
  );
}

/** Une marche du podium, en métal : un dégradé de la teinte, un reflet en haut. */
function metal(tint: string): string {
  return `linear-gradient(180deg, ${shade(tint, 1.28)} 0%, ${tint} 38%, ${shade(tint, 0.7)} 100%)`;
}

/** **Le podium** — la photo de fin de tournoi. Les marches montent, le 1ᵉʳ arrive en dernier. */
export function TvPodiumScene({ draw }: { draw: PublicTournamentDraw }) {
  const l = useTvLook();
  const top = [2, 1, 3].map((r) => draw.ranking.find((x) => x.rank === r)).filter(Boolean) as PublicTournamentDraw['ranking'];
  const heights: Record<number, number> = { 1: 290, 2: 200, 3: 140 };
  return (
    <section className="tv-enter" style={{ position: 'relative', height: '100%', minHeight: 600, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 26 }}>
      <Confetti />
      {top.map((r) => {
        const tint = PODIUM_TINTS[r.rank - 1];
        const first = r.rank === 1;
        const delay = r.rank === 1 ? 900 : r.rank === 2 ? 450 : 0;
        return (
          <div key={r.rank} style={{ width: first ? 560 : 440, display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', zIndex: 1 }}>
            <div className="tv-pop" style={{ animationDelay: `${delay + 600}ms`, textAlign: 'center', marginBottom: 22 }}>
              {first && <div style={{ ...label(l, 24, 800), color: shade(tint, l.night ? 1.3 : 0.75), marginBottom: 10 }}>Vainqueurs</div>}
              <div className={first ? 'tv-sweep' : undefined} style={{ ...display(l, first ? 64 : 44), lineHeight: 1 }}>{r.players[0]}</div>
              <div style={{ ...display(l, first ? 64 : 44), lineHeight: 1, color: l.mute }}>{r.players[1]}</div>
              {r.points != null && <div style={{ ...digits(l, first ? 28 : 22, 700), color: shade(tint, l.night ? 1.3 : 0.75), marginTop: 12 }}>{r.points} pts</div>}
            </div>
            <div className="tv-grow" style={{
              animationDelay: `${delay}ms`, width: '100%', height: heights[r.rank], borderRadius: '24px 24px 0 0',
              background: metal(tint), display: 'flex', justifyContent: 'center', paddingTop: 10,
              boxShadow: `inset 0 2px 0 rgba(255,255,255,.45), 0 30px 70px -30px ${tint}`,
            }}>
              <span style={{ ...digits(l, first ? 170 : 120, 900), color: inkOn(tint), lineHeight: 1 }}>{r.rank}</span>
            </div>
          </div>
        );
      })}
    </section>
  );
}

// ───────────────────────────────────────────────────────────── LE RÉSULTAT QUI TOMBE

export const REVEAL_MS = 9000;

/** Des mots qui montent un par un — la typographie cinétique de la révélation. */
function Words({ text, style, from = 0 }: { text: string; style: CSSProperties; from?: number }) {
  return (
    <span style={style}>
      {text.split(' ').map((w, i) => (
        <span key={i} className="tv-word" style={{ animationDelay: `${from + i * 110}ms`, marginRight: '0.24em' }}>{w}</span>
      ))}
    </span>
  );
}

/**
 * **Le résultat qui tombe.** Un voile de verre sur toute la scène, le nom du vainqueur en typo
 * cinétique, les manches qui se posent une à une, et où chacun s'en va. La finale sort l'or et
 * les confettis ; une surprise le dit.
 */
export function TvReveal({ m, draw }: { m: PublicDrawMatch; draw: PublicTournamentDraw }) {
  const l = useTvLook();
  if (!m.teamA || !m.teamB || m.winner == null) return null;
  const winner = m.winner === 1 ? m.teamA : m.teamB;
  const loser = m.winner === 1 ? m.teamB : m.teamA;
  const isFinal = m.winnerRank === 1;
  const upset = loser.seed != null && (winner.seed == null || winner.seed > loser.seed);
  const gold = PODIUM_TINTS[0];
  const accent = isFinal ? gold : l.accent;
  const accentText = isFinal ? shade(gold, l.night ? 1.3 : 0.75) : l.accent;
  const sets = (m.sets ?? []).map(([a, b]) => (m.winner === 1 ? [a, b] : [b, a]));
  const toW = destination(m, 'winner', draw.matches);
  const toL = destination(m, 'loser', draw.matches);
  return (
    <div role="status" aria-live="polite" data-testid="tv-reveal" style={{
      position: 'absolute', inset: 0, zIndex: 20, overflow: 'hidden',
      background: l.night ? 'rgba(7,18,31,0.72)' : 'rgba(231,239,249,0.72)',
      backdropFilter: 'blur(30px) saturate(150%)', WebkitBackdropFilter: 'blur(30px) saturate(150%)',
      display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '40px 90px',
    }}>
      {isFinal && <Confetti count={90} />}
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div className="tv-enter" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <span style={{
            fontFamily: l.font, fontSize: 22, fontWeight: 800, padding: '8px 18px', borderRadius: 999,
            background: accent, color: inkOn(accent),
          }}>{isFinal ? 'Champions' : 'Résultat'}</span>
          <span style={label(l, 22, 600)}>M{matchNumber(m, draw.matches)} · {m.label}{m.courtLabel ? ` · ${m.courtLabel}` : ''}</span>
          {upset && (
            <span className="tv-pop" style={{
              marginLeft: 'auto', fontFamily: l.font, fontSize: 22, fontWeight: 800, padding: '8px 18px', borderRadius: 999,
              background: l.ink, color: inkOn(l.ink), animationDelay: '1300ms',
            }}>Surprise · la tête de série {loser.seed} tombe</span>
          )}
        </div>

        <div className="tv-sweep" style={{ marginTop: 34 }}>
          <Words text={winner.players[0]} from={200} style={{ ...display(l, 150, 900), color: accentText, display: 'block', lineHeight: 0.95 }} />
          <Words text={winner.players[1]} from={420} style={{ ...display(l, 150, 900), color: accentText, display: 'block', lineHeight: 0.95 }} />
        </div>
        {toW && <div className="tv-enter" style={{ ...label(l, 28, 600), color: l.ink, marginTop: 18, animationDelay: '900ms' }}>{toW}</div>}

        <div style={{ display: 'flex', gap: 18, marginTop: 40 }}>
          {sets.map(([w, lo], i) => (
            <div key={i} className="tv-pop" style={{
              animationDelay: `${1100 + i * 240}ms`, ...glass(l, 22), width: 124, overflow: 'hidden', textAlign: 'center',
            }}>
              <div style={{ ...digits(l, 84, 800), lineHeight: '104px', background: accent, color: inkOn(accent) }}>{w}</div>
              <div style={{ ...digits(l, 56, 700), lineHeight: '74px', color: l.mute }}>{lo}</div>
            </div>
          ))}
          {m.forfeitTeam != null && <span style={{ ...display(l, 48), color: l.mute, alignSelf: 'center' }}>par forfait</span>}
        </div>

        <div className="tv-enter" style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 38, animationDelay: '1700ms', flexWrap: 'wrap' }}>
          <span style={label(l, 26, 500)}>bat</span>
          <span style={{ ...display(l, 54, 700), color: l.mute }}>{teamLabel(loser)}</span>
          {toL && <span style={label(l, 24, 500)}>— {toL}</span>}
        </div>
      </div>
      <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: l.line }}>
        <div className="tv-drain" style={{ height: '100%', width: 0, background: accent, ['--dur' as string]: `${REVEAL_MS}ms` }} />
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── LE BANDEAU D'INFOS

/**
 * **Le bandeau d'informations**, façon chaîne sportive : les derniers résultats et les prochains
 * matchs qui défilent. Il remplace l'ancien bandeau des partenaires (retirés le 2026-09-22).
 * ⚠️ Vitesse constante en pixels (la durée dépend de la longueur), boucle sans couture par
 * duplication et translation de −50 %, coupée sous `prefers-reduced-motion`.
 */
export function TvTicker({ draw }: { draw: PublicTournamentDraw }) {
  const l = useTvLook();
  const results = draw.matches
    .filter((m) => m.winner != null && !m.walkover && m.teamA && m.teamB)
    .sort((a, b) => b.round - a.round || b.position - a.position)
    .slice(0, 6)
    .map((m) => ({
      k: 'Résultat',
      t: `${pairShort(m.winner === 1 ? m.teamA! : m.teamB!)} bat ${pairShort(m.winner === 1 ? m.teamB! : m.teamA!)}  ${(m.sets ?? []).map(([a, b]) => (m.winner === 1 ? `${a}-${b}` : `${b}-${a}`)).join(' ')}`,
    }));
  const next = callQueue(draw.matches).slice(0, 4).map((m) => ({
    k: m.courtLabel ? `À suivre · ${courtName(m.courtLabel)}` : 'À suivre', t: `${pairShort(m.teamA!)} – ${pairShort(m.teamB!)}`,
  }));
  const items = [...results, ...next];
  if (items.length === 0) return null;
  const run = items.length > 1;
  const group = (hidden?: boolean) => (
    <div aria-hidden={hidden || undefined} style={{ display: 'flex', alignItems: 'center', gap: 56, paddingRight: 56, flexShrink: 0 }}>
      {items.map((it, i) => (
        <span key={i} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 14, whiteSpace: 'nowrap' }}>
          <span style={{ ...label(l, 18, 800), color: it.k === 'Résultat' ? l.accent : l.ink }}>{it.k}</span>
          <span style={{ ...label(l, 22, 600), color: l.ink }}>{it.t}</span>
        </span>
      ))}
    </div>
  );
  // ⚠️ Jamais `border` + `borderLeft: 'none'` : au passage jour/nuit, React repose `border` seul et
  // les côtés effacés réapparaissent. On ne garde que le trait du haut.
  const { border, ...bar } = glass(l, 0);
  return (
    <div style={{ ...bar, borderTop: border, height: 70, display: 'flex', alignItems: 'center', overflow: 'hidden', position: 'relative', zIndex: 2 }}>
      <div style={{
        flexShrink: 0, alignSelf: 'stretch', display: 'flex', alignItems: 'center', padding: '0 28px',
        background: l.accent, color: l.onAccent, fontFamily: l.font, fontSize: 18, fontWeight: 800,
      }}>Le fil</div>
      <div style={{ flex: 1, overflow: 'hidden', maskImage: 'linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)', WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)' }}>
        <div className="tv-ticker" data-run={run} style={{ display: 'flex', width: 'max-content', paddingLeft: 30, ['--dur' as string]: `${Math.max(30, items.length * 9)}s` }}>
          {group()}
          {run && group(true)}
        </div>
      </div>
    </div>
  );
}
