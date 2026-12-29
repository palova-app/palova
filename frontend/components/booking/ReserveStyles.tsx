'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { blend, inkOn } from '@/lib/theme/theme';

/** Habillage de la réservation, limité à cette page et aux deux vues de créneaux. */
export function ReserveStyles() {
  const { th } = useTheme();
  const night = th.mode === 'floodlit';
  return <style>{`
    .reserve-page { --rs-text: ${th.text}; --rs-muted: ${th.textMute}; --rs-line: ${th.line}; --rs-surface: ${th.surface}; --rs-soft: ${th.surface2}; --rs-accent: ${th.accent}; --rs-on-accent: ${th.onAccent}; --rs-warm: ${th.accentWarm}; --rs-warm-ink: ${inkOn(th.accentWarm)}; --rs-wash: ${th.accent}${th.mode === 'floodlit' ? '30' : '24'}; --rs-edge: ${th.accent}${th.mode === 'floodlit' ? '50' : '38'}; --rs-font: ${th.fontUI}; color: var(--rs-text); }
    .reserve-page .reserve-controls { margin: 24px 20px 0; background: ${blend(th.accent, th.surface, night ? 0.2 : 0.14)}; border: 1px solid ${th.accent}35; border-radius: 20px; box-shadow: ${th.shadowSoft}; overflow: hidden; }
    .reserve-page .reserve-calendar { padding: 18px 20px 16px; }
    .reserve-page .reserve-calendar > div > div:first-of-type > div:first-child { font-family: var(--rs-font) !important; font-size: 18px !important; font-weight: 650 !important; letter-spacing: -.3px; }
    .reserve-page .reserve-calendar .ds-strip { padding: 3px 0 6px !important; }
    .reserve-page .reserve-calendar .ds-strip button { min-height: 76px; border-radius: 12px !important; box-shadow: none !important; }
    .reserve-page .reserve-calendar .ds-strip button:not([aria-pressed="true"]):not(:disabled):not([data-locked="true"]) { background: ${blend(th.accent, th.surface, night ? 0.25 : 0.22)} !important; border-color: ${th.accent}65 !important; }
    .reserve-page .reserve-calendar .ds-strip button[data-locked="true"] { background: ${blend(th.accent, th.surface, night ? 0.07 : 0.06)} !important; }
    .reserve-page .reserve-calendar .ds-strip button > span:first-child { font-family: var(--rs-font) !important; font-size: 10.5px !important; letter-spacing: .5px !important; }
    .reserve-page .reserve-calendar .ds-strip button > span:nth-child(2) { font-family: var(--rs-font) !important; font-size: 22px !important; font-weight: 650 !important; font-variant-numeric: tabular-nums; }
    .reserve-page .reserve-calendar .ds-strip button:not([aria-pressed="true"]):not([data-locked="true"]) > span:last-child:not(:nth-child(2)) { background: var(--rs-accent) !important; }
    .reserve-page .reserve-calendar .ds-strip button:not([aria-pressed="true"]) > span:first-child { color: var(--rs-text) !important; }
    .reserve-page .reserve-toolbar { padding: 14px 20px; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; border-top: 1px solid ${th.accent}24; background: ${blend(th.accent, th.surface, night ? 0.12 : 0.08)}; }
    .reserve-page .reserve-sport-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    .reserve-page .reserve-toolbar-actions { margin-left: auto; display: flex; align-items: center; gap: 12px; }
    .reserve-page .reserve-results-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 24px; margin: 28px 20px 4px; }
    .reserve-page .reserve-day { margin: 0; font: 600 14px/1.5 var(--rs-font); text-transform: capitalize; }
    .reserve-page .reserve-legend { display: flex; flex-wrap: wrap; gap: 14px; color: var(--rs-muted); font: 500 11.5px/1.5 var(--rs-font); }
    .reserve-page .reserve-legend > span { display: inline-flex; align-items: center; gap: 6px; }
    .reserve-page .reserve-legend-free { width: 10px; height: 10px; border-radius: 3px; border: 1px solid var(--rs-edge); background: var(--rs-wash); }
    .reserve-page .reserve-legend-taken { width: 10px; height: 10px; border: 1px dashed ${th.textMute}80; border-radius: 3px; }
    .reserve-page .reserve-offpeak-dot { display: inline-block; width: 5px; height: 5px; border-radius: 50%; background: var(--rs-warm); flex-shrink: 0; }
    .reserve-page .reserve-sport { margin-top: 20px; }
    .reserve-page .reserve-sport-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; padding: 0 2px; }
    .reserve-page .reserve-sport-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; }
    .reserve-page .reserve-sport-title h2 { margin: 0; font: 650 18px/1.4 var(--rs-font); letter-spacing: -.35px; display: flex; align-items: center; gap: 9px; }
    .reserve-page .reserve-sport-title h2::before { content: ''; width: 4px; height: 17px; border-radius: 3px; background: var(--rs-accent); }
    .reserve-page .reserve-sport-count { font: 400 12px/1.4 var(--rs-font); color: var(--rs-muted); }
    .reserve-page .reserve-durations { display: flex; align-items: center; gap: 10px; }
    .reserve-page .reserve-durations > span { font: 500 12px var(--rs-font); color: var(--rs-muted); }
    .reserve-page .reserve-court { position: relative; padding: 20px; background: var(--rs-surface); border: 1px solid var(--rs-line); border-radius: 18px; box-shadow: ${th.mode === 'floodlit' ? '0 2px 8px rgba(0,0,0,.12)' : '0 2px 4px rgba(24,35,48,.025), 0 8px 20px rgba(24,35,48,.035)'}; }
    .reserve-page .reserve-court-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
    .reserve-page .reserve-court-identity { min-width: 0; }
    .reserve-page .reserve-court-title { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .reserve-page .reserve-court-title h3 { margin: 0; font: 650 19px/1.35 var(--rs-font); letter-spacing: -.4px; overflow-wrap: anywhere; }
    .reserve-page .reserve-court-title > button { font-size: 11.5px !important; font-weight: 600 !important; padding: 4px 0 !important; }
    .reserve-page .reserve-court-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin-top: 7px; color: var(--rs-muted); font: 500 12px/1.5 var(--rs-font); }
    .reserve-page .reserve-court-meta > span { display: inline-flex; align-items: center; gap: 5px; padding: 2px 6px; border-radius: 5px; color: var(--rs-text); background: ${th.accent}12; }
    .reserve-page .reserve-court-meta > span.is-outdoor { background: ${th.accentWarm}24; }
    .reserve-page .reserve-court-price { flex-shrink: 0; text-align: right; }
    .reserve-page .reserve-court-price strong { display: block; font: 650 23px/1.15 var(--rs-font); letter-spacing: -.75px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .reserve-page .reserve-court-price small { display: block; margin-top: 4px; color: var(--rs-muted); font: 400 11px/1.5 var(--rs-font); }
    .reserve-page .reserve-court-price .reserve-offpeak-price { display: inline-flex; align-items: center; justify-content: flex-end; gap: 5px; font-size: 10.5px; }
    .reserve-page .reserve-slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 8px; }
    .reserve-page .reserve-slot { box-sizing: border-box; min-width: 0; min-height: 60px; padding: 9px 4px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 5px; border: 1px solid var(--rs-edge); border-radius: 10px; background: var(--rs-wash); color: var(--rs-text); font: 650 14px/1.15 var(--rs-font); font-variant-numeric: tabular-nums; text-decoration: none; cursor: pointer; transition: background .16s ease, border-color .16s ease, color .16s ease, box-shadow .16s ease; }
    .reserve-page .reserve-slot.is-offpeak { background: ${th.accentWarm}${th.mode === 'floodlit' ? '22' : '26'}; border-color: ${th.accentWarm}80; }
    .reserve-page .reserve-slot-price { display: flex; align-items: center; gap: 5px; color: var(--rs-muted); font-size: 11px; line-height: 1.1; font-weight: 500; }
    .reserve-page .reserve-slot.is-unavailable { border-color: var(--rs-line); border-style: dashed; background: transparent; color: var(--rs-muted); }
    .reserve-page .reserve-slot.is-unavailable .reserve-slot-time { text-decoration: line-through; text-decoration-color: ${th.textMute}70; font-weight: 500; }
    .reserve-page .reserve-slot[aria-disabled="true"] { cursor: default; }
    .reserve-page .reserve-slot-note { display: flex; align-items: center; gap: 4px; font-size: 9px; font-weight: 400; line-height: 1.2; }
    .reserve-page .reserve-past { border-color: var(--rs-line); background: transparent; color: var(--rs-muted); font-size: 11px; font-weight: 500; }
    .reserve-page .reserve-dayover { padding: 28px 22px; text-align: center; background: var(--rs-surface); border: 1px solid var(--rs-line); border-radius: 18px; font-family: var(--rs-font); }
    .reserve-page .reserve-dayover-icon { font-size: 30px; line-height: 1; }
    .reserve-page .reserve-dayover h3 { margin: 10px 0 0; font: 650 19px/1.3 var(--rs-font); letter-spacing: -.3px; color: var(--rs-text); }
    .reserve-page .reserve-dayover p { margin: 6px 0 0; font: 400 14px/1.5 var(--rs-font); color: var(--rs-muted); }
    .reserve-page .reserve-dayover-next { display: inline-block; margin-top: 16px; border: none; border-radius: 999px; padding: 12px 22px; font: 700 15px var(--rs-font); background: ${th.accent}; color: ${th.onAccent}; cursor: pointer; }
    .reserve-page .reserve-dayover-past { display: block; margin: 12px auto 0; border: none; background: none; padding: 4px; font: 400 13px var(--rs-font); color: var(--rs-muted); text-decoration: underline; cursor: pointer; }
    .reserve-page .reserve-dayover { padding: 28px 22px; text-align: center; background: var(--rs-surface); border: 1px solid var(--rs-line); border-radius: 18px; font-family: var(--rs-font); }
    .reserve-page .reserve-dayover-icon { font-size: 30px; line-height: 1; }
    .reserve-page .reserve-dayover h3 { margin: 10px 0 0; font: 650 19px/1.3 var(--rs-font); letter-spacing: -.3px; color: var(--rs-text); }
    .reserve-page .reserve-dayover p { margin: 6px 0 0; font: 400 14px/1.5 var(--rs-font); color: var(--rs-muted); }
    .reserve-page .reserve-dayover-next { display: inline-block; margin-top: 16px; border: none; border-radius: 999px; padding: 12px 22px; font: 700 15px var(--rs-font); background: ${th.accent}; color: ${th.onAccent}; cursor: pointer; }
    .reserve-page .reserve-dayover-past { display: block; margin: 12px auto 0; border: none; background: none; padding: 4px; font: 400 13px var(--rs-font); color: var(--rs-muted); text-decoration: underline; cursor: pointer; }
    .reserve-page .reserve-scarcity { margin-top: 12px; color: var(--rs-muted); font: 500 12px/1.5 var(--rs-font); }
    .reserve-page .reserve-grid { padding: 16px; background: var(--rs-surface); border: 1px solid var(--rs-line); border-radius: 18px; }
    .reserve-page .reserve-grid [role="rowheader"], .reserve-page .reserve-grid [role="columnheader"]:first-child { background: var(--rs-surface) !important; }
    .reserve-page .reserve-grid [role="rowheader"] { display: flex; flex-direction: column; justify-content: center; padding-block: 5px; }
    .reserve-page .reserve-grid [role="columnheader"] { padding-block: 6px !important; font-family: var(--rs-font) !important; font-weight: 600 !important; }
    .reserve-page .reserve-grid-slot { position: relative; color: var(--rs-text); font: 600 11px var(--rs-font); font-variant-numeric: tabular-nums; }
    .reserve-page .reserve-grid-slot.is-offpeak::after { content: ''; position: absolute; bottom: 5px; left: calc(50% - 2px); width: 4px; height: 4px; border-radius: 50%; background: var(--rs-warm); }
    .reserve-page :is(.reserve-slot,.reserve-grid-slot,.reserve-controls button):focus-visible { outline: 2px solid var(--rs-accent); outline-offset: 3px; }
    @media (hover:hover) {
      .reserve-page button.reserve-slot:not(.is-unavailable):not(.reserve-past):hover, .reserve-page .reserve-grid-slot:hover { color: var(--rs-on-accent); background: var(--rs-accent) !important; border-color: var(--rs-accent); box-shadow: 0 3px 10px ${th.accent}20; }
      .reserve-page button.reserve-slot.is-offpeak:hover, .reserve-page .reserve-grid-slot.is-offpeak:hover { background: var(--rs-warm) !important; border-color: var(--rs-warm); color: var(--rs-warm-ink); }
      .reserve-page button.reserve-slot:hover .reserve-slot-price { color: inherit; }
      .reserve-page button.reserve-slot.is-unavailable:hover, .reserve-page .reserve-past:hover { background: var(--rs-soft); border-color: ${th.textMute}70; }
    }
    @media (max-width:600px) {
      .reserve-page .reserve-controls { margin: 20px 12px 0; border-radius: 17px; }
      .reserve-page .reserve-calendar { padding: 14px 14px 8px; }
      .reserve-page .reserve-toolbar { padding: 12px 14px; gap: 12px; }
      .reserve-page .reserve-sport-picker { max-width: 100%; gap: 6px; }
      .reserve-page .reserve-toolbar-actions { width: 100%; justify-content: flex-end; padding-top: 2px; }
      .reserve-page .reserve-results-head { margin: 24px 20px 0; gap: 8px; }
      .reserve-page .reserve-legend { gap: 10px; font-size: 10.5px; }
      .reserve-page .reserve-court { padding: 15px 13px; border-radius: 16px; }
      .reserve-page .reserve-court-head { gap: 10px; margin-bottom: 15px; }
      .reserve-page .reserve-court-title h3 { font-size: 17px; }
      .reserve-page .reserve-court-price strong { font-size: 21px; }
      .reserve-page .reserve-court-price small { font-size: 10px; }
      .reserve-page .reserve-court-meta { gap: 5px 9px; font-size: 11px; }
      .reserve-page .reserve-slots { grid-template-columns: repeat(auto-fill, minmax(65px, 1fr)); gap: 7px; }
      .reserve-page .reserve-slot { min-height: 58px; font-size: 13px; }
      .reserve-page .reserve-sport-count { font-size: 11px; }
      .reserve-page .reserve-grid { padding: 12px 8px; }
    }
    @media (max-width:360px) {
      .reserve-page .reserve-court-head { flex-wrap: wrap; }
      .reserve-page .reserve-court-price { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 6px; text-align: left; }
      .reserve-page .reserve-court-price strong { font-size: 18px; }
      .reserve-page .reserve-court-price small { margin: 0; }
    }
    @media (prefers-reduced-motion:reduce) { .reserve-page .reserve-slot { transition: none; } }
  `}</style>;
}
