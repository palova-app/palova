'use client';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { TournoiPaper } from '@/components/tournament/TournoiPaper';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { blend, shade } from '@/lib/theme/theme';
import { agendaKindMeta } from '@/lib/agenda/calendar';

/** Habillage de la fiche publique d'une activité (tournoi, event) ; le tableau et les outils du
 *  juge-arbitre gardent leur thème. `accent` = la couleur du type d'activité dans l'agenda
 *  (`agendaKindMeta`) : chaque type garde la sienne, le tournoi par défaut. */
export function PlayerPage({ nav, children, accent: accentProp }: { nav: ReactNode; children: ReactNode; accent?: string }) {
  const { th } = useTheme();
  const night = th.mode === 'floodlit';
  const accent = accentProp ?? agendaKindMeta('tournament', th.mode).color;
  const pageRef = useRef<HTMLDivElement>(null);
  // La hauteur du menu varie selon le viewport et la longueur du nom du club.
  useEffect(() => {
    const page = pageRef.current;
    const navigation = page?.querySelector<HTMLElement>('.cn-root');
    if (!page || !navigation) return;
    const measure = () => page.style.setProperty('--tp-nav-height', `${navigation.getBoundingClientRect().height + 8}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(navigation);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={pageRef} data-testid="player-page" className="tournament-player" style={{
      minHeight: '100vh',
      '--tp-surface': th.surface,
      '--tp-soft': th.surface2,
      '--tp-line': th.line,
      '--tp-text': th.text,
      '--tp-muted': th.textMute,
      '--tp-accent': th.accent, '--tp-accent-ink': th.accentInk,
      '--tp-event-accent': accent,
      '--tp-event-ink': night ? accent : shade(accent, 0.58),
      '--tp-event-wash': blend(accent, th.surface, night ? 0.2 : 0.3),
      '--tp-event-edge': blend(accent, th.surface, night ? 0.32 : 0.38),
      '--tp-hero-surface': blend(accent, th.surface, night ? 0.12 : 0.18),
      '--tp-shadow': th.shadowSoft,
      fontFamily: th.fontUI,
    } as CSSProperties}>
      <style>{playerStyles}</style>
      <TournoiPaper>
        <div style={{ maxWidth: 1120, margin: '0 auto', paddingBottom: 56 }}>
          {nav}
          <main className="tp-content">{children}</main>
        </div>
      </TournoiPaper>
    </div>
  );
}

// Styles locaux à la fiche, rendus avec elle pour éviter un saut de mise en page au chargement.
const playerStyles = `
.tournament-player { --tp-gutter: 24px; }
.tournament-player .tp-content { padding: 0 12px; color: var(--tp-text); }
.tournament-player .tp-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding: 24px var(--tp-gutter) 18px; }
.tournament-player .tp-back { display: inline-flex; align-items: center; gap: 5px; min-height: 36px; padding: 0; border: 0; background: transparent; color: var(--tp-muted); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.tournament-player .tp-toolbar > :last-child:not(:first-child) { margin-left: auto; }
.tournament-player button, .tournament-player a { -webkit-tap-highlight-color: transparent; }
.tournament-player .tp-content :is(button, a, input):focus-visible { outline: 2px solid var(--tp-accent); outline-offset: 4px; }
.tournament-player .tp-hero { position: relative; border: 1px solid var(--tp-event-edge); border-radius: 24px; overflow: hidden; box-shadow: var(--tp-shadow); }
.tournament-player .tp-hero-main { padding: 20px var(--tp-gutter); }
.tournament-player .tp-hero-copy { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
.tournament-player .tp-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tournament-player .tp-title { width: 100%; margin: 12px 0; font-size: clamp(28px, 3.3vw, 38px); line-height: 1.14; font-weight: 700; letter-spacing: -.035em; overflow-wrap: anywhere; text-wrap: balance; }
.tournament-player .tp-location-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 24px; }
.tournament-player .tp-location { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 16px; }
.tournament-player .tp-date { display: inline-flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 600; line-height: 1.5; }
.tournament-player .tp-capacity { width: 100%; max-width: 460px; padding-top: 16px; }
.tournament-player .tp-capacity-label { display: flex; justify-content: space-between; align-items: baseline; gap: 8px 16px; flex-wrap: wrap; margin-bottom: 10px; font-size: 15px; line-height: 1.5; }
.tournament-player .tp-fill { transition: width .8s ease; }
.tournament-player .tp-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); margin: 0; padding: 18px var(--tp-gutter); gap: 18px; border-top: 1px solid var(--tp-line); background: var(--tp-surface); }
.tournament-player .tp-fact { min-width: 0; }
.tournament-player .tp-fact dt { display: flex; gap: 8px; align-items: center; font-size: 14px; margin-bottom: 8px; }
.tournament-player .tp-fact-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex-shrink: 0; border-radius: 9px; background: var(--tp-event-wash); color: var(--tp-event-ink); }
.tournament-player .tp-fact dd { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.tournament-player .tp-referee { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 24px; padding: 12px var(--tp-gutter); margin: 0; border-top: 1px solid var(--tp-line); background: var(--tp-surface); }
.tournament-player .tp-referee dt { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.tournament-player .tp-referee dd { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; min-width: 0; margin: 0; font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
.tournament-player .tp-tabs { position: sticky; top: var(--tp-nav-height, calc(env(safe-area-inset-top, 0px) + 130px)); z-index: 5; padding: 16px calc(var(--tp-gutter) + 1px) 0; background: var(--tp-soft); border-radius: 0 0 12px 12px; }
.tournament-player .tp-home { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 24px; align-items: start; margin-top: 24px; }
.tournament-player .tp-main { display: grid; gap: 24px; min-width: 0; }
.tournament-player .tp-panel { background: var(--tp-surface); border: 1px solid var(--tp-event-edge); border-radius: 20px; }
.tournament-player .tp-registration { padding: var(--tp-gutter); }
.tournament-player .tp-registration-title { color: var(--tp-text); margin: 0 0 18px; font-size: 18px; font-weight: 650; letter-spacing: -.025em; }
.tournament-player .tp-closed { display: flex; gap: 14px; align-items: flex-start; padding: 18px; border: 1px solid color-mix(in srgb, var(--tp-event-accent) 16%, var(--tp-surface)); border-radius: 16px; background: color-mix(in srgb, var(--tp-event-accent) 6%, var(--tp-surface)); }
.tournament-player .tp-status-icon { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 14px; background: var(--tp-event-wash); color: var(--tp-event-ink); flex-shrink: 0; }
.tournament-player .tp-closed-icon { display: flex; align-items: center; justify-content: center; width: 42px; height: 42px; flex: 0 0 42px; border-radius: 13px; background: var(--tp-event-accent); color: #fff; box-shadow: 0 5px 12px color-mix(in srgb, var(--tp-event-accent) 22%, transparent); }
.tournament-player .tp-closed-copy { min-width: 0; }
.tournament-player .tp-closed-label { display: block; margin: 1px 0 5px; color: var(--tp-event-ink); font-size: 10px; line-height: 1.3; font-weight: 800; letter-spacing: .9px; }
.tournament-player .tp-closed h2 { margin: 0 0 4px; font-size: 18px; line-height: 1.35; font-weight: 700; letter-spacing: -.025em; color: var(--tp-text); }
.tournament-player .tp-closed p { margin: 0; font-size: 14px; line-height: 1.6; color: var(--tp-muted); }
.tournament-player .tp-description { padding: var(--tp-gutter); }
.tournament-player .tp-description h2 { margin: 0 0 12px; font-size: 18px; font-weight: 650; letter-spacing: -.025em; }
.tournament-player .tp-description p { margin: 0; font-size: 14.5px; line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
.tournament-player .tp-aside { display: grid; gap: 24px; min-width: 0; }
.tournament-player .tp-rail { display: grid; gap: 18px; padding: var(--tp-gutter); overflow-wrap: anywhere; }
.tournament-player .tp-rail:empty { display: none; }
.tournament-player .tp-share { padding: var(--tp-gutter); }
.tournament-player .tp-share h2 { color: var(--tp-text); margin: 0 0 16px; display: flex; align-items: center; gap: 16px; font-size: 18px; line-height: 1.4; font-weight: 650; letter-spacing: -.025em; }
.tournament-player .tp-qr { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
.tournament-player .tp-qr-code { display: grid; place-items: center; flex: 0 0 148px; width: 148px; height: 148px; margin-inline: auto; border-radius: 18px; background: var(--tp-event-wash); box-shadow: inset 0 0 0 1px var(--tp-event-edge); }
.tournament-player .tp-qr-code svg { padding: 8px; border: 1px solid var(--tp-event-edge); background: #fff; border-radius: 14px; }
.tournament-player .tp-qr p { flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; margin: 0; color: var(--tp-muted); font-size: 13px; line-height: 1.65; }
.tournament-player .tp-share-actions { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; margin-top: 16px; }
.tournament-player .tp-share-error { margin: 10px 0 0; font-size: 13px; color: var(--tp-muted); }
.tournament-player .tp-share-url:focus-visible { outline: 2px solid var(--tp-accent); outline-offset: 3px; }
.tournament-player .tp-share-url { width: 100%; min-width: 0; min-height: 44px; cursor: pointer; font-family: inherit; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px; border: 1px solid var(--tp-event-edge); border-radius: 12px; background: var(--tp-event-wash); color: var(--tp-event-ink); font-size: 13px; font-weight: 650; line-height: 1.5; text-decoration: none; box-shadow: none; }
.tournament-player .tp-share-native { background: transparent; color: var(--tp-text); border-color: var(--tp-line); box-shadow: none; }
.tournament-player .tp-pairs { min-width: 0; padding-bottom: var(--tp-gutter); }
.tournament-player .tp-pairs-heading { display: flex; gap: 16px; align-items: center; margin: 0 var(--tp-gutter) 20px; padding: var(--tp-gutter) 0 20px; border-bottom: 1px solid var(--tp-line); }
.tournament-player .tp-pairs-heading h2 { color: var(--tp-text); margin: 0; font-size: 18px; line-height: 1.4; font-weight: 650; letter-spacing: -.025em; }
.tournament-player .tp-pairs-note { margin: 0; padding: 0 var(--tp-gutter); font-size: 14px; color: var(--tp-muted); line-height: 1.6; }
.tournament-player .tp-empty-pairs { display: flex; align-items: center; gap: 16px; padding: 0 var(--tp-gutter); }
.tournament-player .tp-empty-pairs p { padding: 0; }
@media (hover: hover) {
  .tournament-player .tp-back:hover, .tournament-player .tp-share-url:hover { color: var(--tp-accent-ink); }
}
@media (max-width: 1039px) {
  .tournament-player .tp-home { grid-template-columns: minmax(0, 1fr); }
  .tournament-player .tp-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tournament-player .tp-aside { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
}
@media (max-width: 599px) {
  .tournament-player { --tp-gutter: 20px; }
  .tournament-player .tp-toolbar { padding-top: 18px; padding-bottom: 14px; gap: 8px; }
  .tournament-player .tp-hero { border-radius: 20px; }
  .tournament-player .tp-hero-main { padding-top: 18px; padding-bottom: 18px; }
  .tournament-player .tp-title { font-size: 28px; }
  .tournament-player .tp-location-row { gap: 12px; flex-direction: column; align-items: flex-start; }
  .tournament-player .tp-date { font-size: 15px; }
  .tournament-player .tp-facts { gap: 20px 16px; }
  .tournament-player .tp-fact dd, .tournament-player .tp-referee dd { font-size: 14px; }
  .tournament-player .tp-home, .tournament-player .tp-main, .tournament-player .tp-aside { gap: 16px; }
  .tournament-player .tp-home { margin-top: 16px; }
  .tournament-player .tp-aside { grid-template-columns: minmax(0, 1fr); }
}
/* Sur téléphone, la barre du club ne reste plus en haut (elle défile, les rubriques sont en bas) :
   les onglets se collent donc au bord de l'écran, pas sous une barre qui n'y est plus. */
@media (max-width: 600px) {
  .tournament-player .tp-tabs { top: env(safe-area-inset-top, 0px) !important; }
}
@media (prefers-reduced-motion: reduce) {
  .tournament-player .tp-fill { transition: none; }
}
`;
