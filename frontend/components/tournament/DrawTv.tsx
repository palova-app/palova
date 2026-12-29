'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, assetUrl, ClubDetail, PublicTournamentDraw } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { usePolling } from '@/lib/hooks/usePolling';
import { existingMatches, groupByRound, isLive, playableMatches, playedRatio, progressCounts, progressLabel } from '@/lib/tournament/tournamentDraw';
import { formatShort } from '@/lib/tournament/scoreFormat';
import { Icon } from '@/components/ui/Icon';
import { tournoiPaper } from '@/lib/tournament/tournamentTheme';
import { QrCode } from '@/components/ui/QrCode';
import { digits, display, glass, label, useTvLook } from './tv/tvLook';
import { TournoiMonochrome, TournoiPaletteProvider } from './TournoiPaletteProvider';
import { newlyDecided, tvScenes, winnersSnapshot, type TvScene } from '@/lib/tournament/tvScenes';
import { LivePill, REVEAL_MS, TvBackdrop, TvCallScene, TvLiveScene, TvPairsScene, TvPodiumScene, TvRankScene, TvReveal, TvRoundScene, TvStatsScene, TvStyles, TvTicker } from './tv/TvScenes';
import { TvWaiting } from './tv/TvWaiting';

/** Rythme de rotation automatique entre les vues (modèle AnnouncementKiosk). */
const ROTATE_SECONDS = 12;
/** Le podium et les chiffres se lisent plus longtemps : on s'y arrête, on les photographie. */
const SCENE_SECONDS: Partial<Record<string, number>> = { podium: 20, stats: 15 };
/** Rafraîchissement des scores (public, anonyme — pas de canal SSE par tournoi). */
const POLL_MS = 15_000;

type TvView = TvScene;

/** Ce que compte chaque scène, pour le chiffre écrit à côté de son nom — toujours AVEC son unité. */
function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/**
 * L'écran TV du tournoi : une page publique à caster sur la télé du club, pensée comme un
 * habillage de RETRANSMISSION — des scènes en rotation (`lib/tournament/tvScenes.ts` décide lesquelles,
 * `tv/TvScenes.tsx` les dessine) : les terrains en direct, le prochain match à l'appel, le mur
 * des binômes avant le premier score, les chiffres, le tableau tour par tour, le podium. Un
 * résultat qui tombe entre deux lectures interrompt la rotation (`TvReveal`). Avant le
 * lancement, l'affiche du tournoi et son compte à rebours (`TvWaiting`).
 * La rotation se pause au survol/touché et se coupe si le système préfère réduire les
 * animations (segments manuels toujours là).
 */
export function DrawTv({ tournamentId }: { tournamentId: string }) {
  const { th, toggle } = useTheme();
  /**
   * ⚠️ **Le bandeau a une version de NUIT depuis le 2026-09-22.** Tout ce qui se pose dessus
   * sort d'ici et de nulle part ailleurs : fond, encres, lavis de contrôle et piste de jauge
   * s'inversent ENSEMBLE. Reprendre une constante de jour au milieu (c'était le cas de la piste
   * de la jauge, un noir transparent) la fait purement et simplement disparaître.
   */
  const paper = tournoiPaper(th.mode);
  const [draw, setDraw] = useState<PublicTournamentDraw | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [club, setClub] = useState<ClubDetail | null>(null);
  // L'adresse publique du tournoi, pour le QR. `window` n'existe qu'une fois monté.
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  // La colonne mange 260 px : sur un portable elle les prendrait au TABLEAU, qui n'affiche
  // alors plus que des numéros de série. Une télé de club est toujours large.
  const wide = useIsDesktop(1100);

  const clubSlug = draw?.tournament.clubSlug ?? null;

  useEffect(() => { setShareUrl(`${window.location.origin}/tournois/${tournamentId}`); }, [tournamentId]);
  // La page elle-même prend le papier : sinon une gouttière de 15 px de beige reste visible sur
  // les deux bords de la télé (la barre de défilement réservée par le layout).
  useEffect(() => {
    // `html` ET `body` : le layout racine peint le fond du thème sur `body`.
    const els = [document.documentElement, document.body];
    const prev = els.map((el) => el.style.background);
    els.forEach((el) => { el.style.background = paper.background; });
    // ⚠️ `globals.css` réserve la place d'une barre de défilement des DEUX côtés (`both-edges`) :
    // sur une télé, ça fait deux bandes vides de 15 px. Une télé ne défile pas.
    const gutter = document.documentElement.style.scrollbarGutter;
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => {
      els.forEach((el, i) => { el.style.background = prev[i]; });
      document.documentElement.style.scrollbarGutter = gutter;
    };
  }, [paper.background]);
  // Le logo du club — lecture publique, silencieuse : une télé sans logo reste une télé.
  useEffect(() => {
    if (!clubSlug) return;
    let alive = true;
    api.getClub(clubSlug).then((c) => { if (alive) setClub(c); }).catch(() => {});
    return () => { alive = false; };
  }, [clubSlug]);

  // ⚠️ Un tableau tiré mais pas LANCÉ (servi quand le J/A le montre avant le tournoi) garde
  // l'affiche d'attente : la télé raconte le jour J, et ses scènes supposent des matchs à jouer.
  const load = () => api.getTournamentDraw(tournamentId)
    .then((d) => {
      if (d.drawStatus === 'COMPOSING') { setDraw(null); setWaiting(true); return; }
      setDraw(d); setWaiting(false);
    })
    .catch(() => { setDraw(null); setWaiting(true); });

  useEffect(() => { void load(); }, [tournamentId]); // eslint-disable-line react-hooks/exhaustive-deps
  // On continue de sonder même en attente : l'écran « s'allume » tout seul au lancement.
  usePolling(load, POLL_MS, draw?.drawStatus !== 'COMPLETED');

  const views: TvView[] = useMemo(() => (draw ? tvScenes(draw) : []), [draw]);

  const current = views.length > 0 ? views[index % views.length] : null;

  /**
   * **Le résultat qui tombe.** Chaque lecture est comparée à la précédente : un vainqueur qui
   * n'était pas là interrompt la rotation le temps d'une révélation. Plusieurs d'un coup
   * passent l'un après l'autre. ⚠️ Rien au premier chargement (`winnersSnapshot` n'existe pas
   * encore) : allumer l'écran ne rejoue pas les scores du matin.
   */
  const prevWinners = useRef<Map<string, 1 | 2 | null> | null>(null);
  const [revealQueue, setRevealQueue] = useState<string[]>([]);
  useEffect(() => {
    if (!draw) return;
    const fresh = newlyDecided(prevWinners.current, draw.matches);
    prevWinners.current = winnersSnapshot(draw.matches);
    if (fresh.length > 0) setRevealQueue((q) => [...q, ...fresh.map((m) => m.id).filter((id) => !q.includes(id))]);
  }, [draw]);
  const revealing = draw && revealQueue.length > 0 ? draw.matches.find((m) => m.id === revealQueue[0]) ?? null : null;
  useEffect(() => {
    if (revealQueue.length === 0) return;
    const h = setTimeout(() => setRevealQueue((q) => q.slice(1)), REVEAL_MS);
    return () => clearTimeout(h);
  }, [revealQueue]);

  /**
   * ⚠️ `prefers-reduced-motion` était lu DANS l'effet de rotation : la jauge ne pouvait donc
   * pas savoir si la rotation tournait, et elle aurait continué à se remplir sur un écran
   * immobile. La question est posée une fois, au montage, et les deux la lisent.
   */
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);
  /**
   * ⚠️ **Le défilement automatique se coupe à la MAIN**, plus seulement au survol : le survol
   * ne dit rien de l'état (la souris sortie, ça repart sans prévenir), et celui qui installe
   * l'écran veut parfois laisser UNE vue affichée. Le bouton porte donc l'état en permanence.
   */
  const [autoRotate, setAutoRotate] = useState(true);
  // ⚠️ Une révélation SUSPEND la rotation : la scène derrière ne doit pas changer pendant
  // qu'on lit le résultat, sinon on revient sur autre chose que ce qu'on avait quitté.
  const rotating = views.length >= 2 && autoRotate && !paused && !reducedMotion && !revealing;
  const sceneSeconds = (current && SCENE_SECONDS[current.key]) ?? ROTATE_SECONDS;

  // Rotation : setTimeout dépendant de la vue active (le chrono repart à zéro après un
  // geste manuel), pause au survol, respecte prefers-reduced-motion.
  useEffect(() => {
    if (!rotating) return;
    const h = setTimeout(() => setIndex((i) => (i + 1) % views.length), sceneSeconds * 1000);
    return () => clearTimeout(h);
  }, [index, views.length, rotating, sceneSeconds]);

  /**
   * La jauge de rotation : 0 % au changement de vue, puis 100 % en `ROTATE_SECONDS` par une
   * TRANSITION CSS — pas une animation nommée. ⚠️ Une `@keyframes` posée dans `globals.css`
   * n'est pas toujours reprise par le chunk de Turbopack sans redémarrer le serveur de dev
   * (piège déjà rencontré sur la grille des tuiles) : invisible en test, visible en capture.
   * ⚠️ Deux commits séparés (0 puis 100) : une largeur posée d'emblée n'a pas d'état de départ,
   * donc rien ne se transitionne.
   */
  const [rotProgress, setRotProgress] = useState(0);
  useEffect(() => {
    if (!rotating) return;
    setRotProgress(0);
    const h = requestAnimationFrame(() => setRotProgress(100));
    return () => cancelAnimationFrame(h);
  }, [index, rotating]);

  // Plein écran navigateur (précédent : admin/planning). L'état suit l'événement natif
  // (Échap sort du plein écran sans passer par notre bouton).
  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void rootRef.current?.requestFullscreen?.();
  };

  // L'horloge bat à la SECONDE : les chronos des matchs en cours avancent sous les yeux — c'est
  // ce qui dit, de loin, que l'écran est vivant.
  useEffect(() => {
    setNow(new Date());
    const h = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(h);
  }, []);

  /**
   * ⚠️ **Les contrôles se CACHENT** : une télé n'a pas d'utilisateur. Ils reviennent au moindre
   * mouvement de souris (celui qui installe l'écran) et repartent au bout de 3 s. Ils restent
   * dans le DOM, atteignables au clavier et au lecteur d'écran.
   */
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let h: ReturnType<typeof setTimeout> | undefined;
    const wake = () => { setAwake(true); clearTimeout(h); h = setTimeout(() => setAwake(false), 3000); };
    window.addEventListener('mousemove', wake);
    window.addEventListener('keydown', wake);
    return () => { window.removeEventListener('mousemove', wake); window.removeEventListener('keydown', wake); clearTimeout(h); };
  }, []);

  if (waiting) return <TvWaiting tournamentId={tournamentId} shareUrl={shareUrl} />;
  if (!draw) {
    return (
      <div style={{ minHeight: '100vh', background: paper.background, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 32, fontWeight: 700, color: paper.inkMuted }}>Chargement…</span>
      </div>
    );
  }

  const liveMatches = draw.matches.filter((m) => isLive(m));
  const roundCount = (key: string) => groupByRound(existingMatches(draw.matches, draw.teamCount))
    .find((g) => g.round === Number(key.slice('round-'.length)))?.matches.length ?? 0;
  /**
   * Le compte de la vue en cours, écrit à côté de son nom — ⚠️ toujours AVEC son unité : un « 6 »
   * nu à côté de « Tour 3 » ne disait pas ce qu'il comptait.
   */
  const currentCount = current?.key === 'live' ? countLabel(liveMatches.length, 'terrain', 'terrains')
    : current?.key === 'play' ? countLabel(playableMatches(draw.matches).filter((m) => !isLive(m)).length, 'match prêt', 'matchs prêts')
      : current?.key === 'pairs' ? countLabel(draw.teamCount, 'binôme', 'binômes')
        : current?.key === 'rank' ? countLabel(draw.ranking.length, 'binôme', 'binômes')
          : current?.key.startsWith('round-') ? countLabel(roundCount(current.key), 'match', 'matchs')
            : null;

  return (
    <TournoiPaletteProvider palette={draw.tournament.palette}><TournoiMonochrome>
      <Frame
        rootRef={rootRef} draw={draw} club={club} views={views} current={current} index={index}
        setIndex={setIndex} now={now ?? new Date(0)} currentCount={currentCount}
        liveCount={liveMatches.length} revealing={revealing} shareUrl={shareUrl} wide={wide}
        awake={awake} rotating={rotating} rotProgress={rotProgress} sceneSeconds={sceneSeconds}
        autoRotate={autoRotate} setAutoRotate={setAutoRotate} setPaused={setPaused}
        fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} toggleTheme={toggle}
      />
    </TournoiMonochrome></TournoiPaletteProvider>
  );
}

/**
 * **L'écran lui-même**, monté SOUS les fournisseurs de palette : c'est ce qui permet à
 * `useTvLook` de lire la couleur du tournoi. La logique (données, rotation, révélation) reste
 * dans `DrawTv` ; ici, seulement l'image.
 *
 * Composition : le fond de lumière (`TvBackdrop`), une ligne d'identité en haut (logo, nom,
 * format, avancement, heure), le NOM DE LA SCÈNE en très grand — la seule chose qui change d'une
 * page à l'autre —, la scène, le QR en verre dans le coin, et le fil d'infos en bas.
 */
function Frame(p: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  draw: PublicTournamentDraw; club: ClubDetail | null; views: TvView[]; current: TvView | null; index: number;
  setIndex: (i: number) => void; now: Date; currentCount: string | null; liveCount: number;
  revealing: PublicTournamentDraw['matches'][number] | null; shareUrl: string | null; wide: boolean;
  awake: boolean; rotating: boolean; rotProgress: number; sceneSeconds: number;
  autoRotate: boolean; setAutoRotate: (f: (v: boolean) => boolean) => void; setPaused: (v: boolean) => void;
  fullscreen: boolean; toggleFullscreen: () => void; toggleTheme: () => void;
}) {
  const l = useTvLook();
  const { draw, current, now } = p;
  const { scored, total } = progressCounts(draw.matches);
  const played = playedRatio(draw.matches);
  const clock = now.getTime() > 0 ? now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  const ctrl: React.CSSProperties = {
    ...glass(l, 14), height: 46, padding: '0 16px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
    gap: 9, fontFamily: l.font, fontSize: 15, fontWeight: 600, color: l.ink, flexShrink: 0,
  };
  const round = current?.key.startsWith('round-') ? Number(current.key.slice('round-'.length)) : null;

  return (
    <div ref={p.rootRef}
      onMouseEnter={() => p.setPaused(true)} onMouseLeave={() => p.setPaused(false)}
      onTouchStart={() => p.setPaused(true)}
      style={{
        ...(p.wide ? { height: '100vh', overflow: 'hidden' } : { minHeight: '100vh' }),
        position: 'relative', display: 'flex', flexDirection: 'column', color: l.ink, fontFamily: l.font,
      }}>
      <TvStyles />
      <TvBackdrop l={l} />

      {/* ── L'identité : petite, calme, une ligne. */}
      <header style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 20, padding: 'min(34px, 3vh) 56px 0' }}>
        {p.club?.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={assetUrl(p.club.logoUrl) ?? ''} alt="" style={{ height: 58, width: 58, borderRadius: 16, objectFit: 'cover', background: '#fff', boxShadow: l.glassShadow, flexShrink: 0 }} />
        )}
        <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, ...display(l, 30, 750), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{draw.tournament.name}</h1>
          <div style={{ ...label(l, 17, 500), marginTop: 4 }}>
            {draw.tournament.category} · {draw.tournament.clubName} · {formatShort(draw.tournament.scoreFormat)}
          </div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 28, flexShrink: 0 }}>
          {p.liveCount > 0 && <LivePill l={l} text={`En direct · ${countLabel(p.liveCount, 'terrain', 'terrains')}`} size={17} />}
          {/* L'avancement : l'anneau ET le chiffre — la question de celui qui passe devant. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden>
              <circle cx="23" cy="23" r="19" fill="none" stroke={l.chip} strokeWidth="5" />
              <circle cx="23" cy="23" r="19" fill="none" stroke={l.accent} strokeWidth="5" strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 19}`} strokeDashoffset={`${2 * Math.PI * 19 * (1 - played)}`}
                transform="rotate(-90 23 23)" style={{ transition: 'stroke-dashoffset .8s ease' }} />
            </svg>
            <div>
              <div style={{ ...digits(l, 22, 750) }}>{scored}<span style={{ color: l.faint }}>/{total}</span></div>
              <div style={label(l, 14, 600)}>{progressLabel(draw.matches).replace(/^\d+\/\d+ /, '')}</div>
            </div>
          </div>
          {clock && <span aria-label={`Il est ${clock}`} style={{ ...digits(l, 58, 750) }}>{clock}</span>}
        </div>
      </header>

      {/* ── Le nom de la scène, en affiche. C'est lui qui change ; tout le reste se tait. */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'flex-end', gap: 22, padding: 'min(22px, 1.6vh) 56px 0' }}>
        <h2 key={current?.key} className="tv-enter" style={{ margin: 0, ...display(l, 92, 850), fontSize: 'min(92px, 8.4vh)' }}>
          {current?.title ?? ''}
        </h2>
        {currentCount(p.currentCount)}
        {/* La navigation, pour celui qui installe l'écran : cachée tant que personne ne bouge. */}
        <div style={{
          marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end',
          opacity: p.awake ? 1 : 0, transition: 'opacity .4s ease', paddingBottom: 12,
        }}>
          <div style={{ ...glass(l, 16), display: 'flex', gap: 2, padding: 4 }}>
            {p.views.map((v, i) => {
              const on = current?.key === v.key;
              return (
                <button key={v.key} type="button" onClick={() => p.setIndex(i)} aria-pressed={on}
                  style={{
                    position: 'relative', overflow: 'hidden', border: 'none', borderRadius: 12, padding: '9px 15px 11px',
                    cursor: 'pointer', fontFamily: l.font, fontSize: 14.5, fontWeight: 650,
                    background: on ? l.accent : 'transparent', color: on ? l.onAccent : l.mute,
                  }}>
                  {v.title}
                </button>
              );
            })}
          </div>
          {p.views.length >= 2 && (
            <button type="button" onClick={() => p.setAutoRotate((v) => !v)} aria-pressed={p.autoRotate}
              aria-label={p.autoRotate ? 'Arrêter le défilement automatique' : 'Relancer le défilement automatique'}
              style={ctrl}>
              <Icon name={p.autoRotate ? 'pause' : 'play'} size={18} color={l.ink} />
              {p.autoRotate ? 'Défilement auto' : 'Défilement arrêté'}
            </button>
          )}
          <button type="button" onClick={p.toggleTheme} aria-label="Changer de thème" style={{ ...ctrl, width: 46, padding: 0, justifyContent: 'center' }}>
            <Icon name={l.night ? 'sun' : 'moon'} size={20} color={l.ink} />
          </button>
          <button type="button" onClick={p.toggleFullscreen} aria-label={p.fullscreen ? 'Quitter le plein écran' : 'Plein écran'} style={{ ...ctrl, width: 46, padding: 0, justifyContent: 'center' }}>
            <Icon name={p.fullscreen ? 'x' : 'grid'} size={20} color={l.ink} />
          </button>
        </div>
      </div>

      {/* ── La scène. */}
      <div style={{ position: 'relative', zIndex: 1, flex: 1, display: 'flex', minHeight: 0, padding: 'min(24px, 2vh) 56px min(28px, 2.4vh)', gap: 30 }}>
        <main style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
          <TvFit enabled={p.wide} view={current?.key ?? null} data={draw}>
            {current?.key === 'live' && <TvLiveScene draw={draw} now={now} />}
            {current?.key === 'play' && <TvCallScene draw={draw} now={now} />}
            {current?.key === 'pairs' && <TvPairsScene draw={draw} />}
            {current?.key === 'stats' && <TvStatsScene draw={draw} />}
            {current?.key === 'podium' && <TvPodiumScene draw={draw} />}
            {round != null && <TvRoundScene key={current!.key} draw={draw} round={round} now={now} />}
            {current?.key === 'rank' && <TvRankScene draw={draw} />}
          </TvFit>
        </main>
        {p.wide && p.shareUrl && (
          <aside style={{ ...glass(l, 26), width: 232, flexShrink: 0, alignSelf: 'flex-end', padding: '20px 20px 18px', textAlign: 'center' }}>
            <div style={{ background: '#fff', borderRadius: 16, padding: 12, display: 'flex', justifyContent: 'center' }}>
              <QrCode value={p.shareUrl} size={164} title="Page du tournoi" />
            </div>
            <div style={{ ...display(l, 20, 750), marginTop: 14 }}>Suivez le tournoi</div>
            <div style={{ ...label(l, 15, 500), marginTop: 4, lineHeight: 1.35 }}>Votre match, votre terrain, votre heure.</div>
          </aside>
        )}
      </div>

      {/* ── La jauge de rotation : un fil au-dessus du bandeau, seulement si la rotation tourne. */}
      <div aria-hidden style={{ position: 'relative', zIndex: 2, height: 3 }}>
        {p.rotating && (
          <div key={p.index} style={{
            height: '100%', background: l.accent, opacity: 0.8,
            width: `${p.rotProgress}%`, transition: `width ${p.sceneSeconds}s linear`,
          }} />
        )}
      </div>
      <TvTicker draw={draw} />
      {/* ⚠️ La révélation couvre TOUT l'écran, en-tête compris : c'est un événement, pas une vue. */}
      {p.revealing && <TvReveal key={p.revealing.id} m={p.revealing} draw={draw} />}
    </div>
  );
}

/** Le compte d'une scène, à côté de son nom. */
function currentCount(text: string | null) {
  if (!text) return null;
  return <CountTag text={text} />;
}

function CountTag({ text }: { text: string }) {
  const l = useTvLook();
  return <span style={{ ...label(l, 26, 600), paddingBottom: 14 }}>{text}</span>;
}

/** Plus petit facteur de réduction : en dessous, le texte ne se lit plus, même de près. */
const MIN_FIT_SCALE = 0.3;

/**
 * Fait TENIR la vue dans l'écran, sans défilement.
 *
 * ⚠️ **Le contenu était centré dans une boîte trop petite** : avec 24 binômes (16 matchs par
 * tour), il débordait des DEUX côtés, et la moitié haute passait sous le bandeau. On réduit
 * donc la vue d'un facteur `s` en lui donnant une largeur de `W / s` : réduite, elle gagne des
 * colonnes, donc elle perd de la hauteur — elle se réorganise au lieu de juste rapetisser.
 * `s` se cherche par dichotomie.
 *
 * ⚠️ Tout est posé sur le DOM, pas en état React : une mesure qui déclenche un rendu qui
 * relance la mesure, c'est la boucle assurée.
 */
function TvFit({ enabled, view, data, children }: { enabled: boolean; view: string | null; data: unknown; children: React.ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!enabled || !outer || !inner) return;
    const fit = () => {
      const W = outer.clientWidth;
      const H = outer.clientHeight;
      if (W === 0 || H === 0) return; // jsdom, ou pas encore mis en page
      const fits = (s: number) => {
        inner.style.width = `${W / s}px`;
        inner.style.height = 'auto';
        return inner.scrollHeight * s <= H;
      };
      let s = 1;
      if (!fits(1)) {
        let lo = MIN_FIT_SCALE;
        let hi = 1;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) lo = mid; else hi = mid;
        }
        s = lo;
        fits(s);
      }
      // La hauteur remplit l'écran : les vues à peu de matchs restent centrées verticalement.
      inner.style.height = `${Math.max(H / s, inner.scrollHeight)}px`;
      inner.style.transform = s === 1 ? '' : `scale(${s})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [enabled, view, data]);

  // ⚠️ Sur un téléphone, réduire une vue de 16 matchs la rendrait illisible : la page défile,
  // comme avant. L'ajustement ne vaut que pour l'écran large — la télé de la salle.
  if (!enabled) return <div style={{ flex: 1, minWidth: 0 }}>{children}</div>;

  return (
    <div ref={outerRef} style={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
      <div ref={innerRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', transformOrigin: 'top left' }}>
        {children}
      </div>
    </div>
  );
}
