/** Format compact, avec les couleurs et surfaces partagées de Palova. */
export function ActivitiesStyles() {
  return <style>{`
    .ev-page{font-family:var(--ev-font);color:var(--ev-text);padding-bottom:40px}
    .ev-intro{padding:22px 20px 0;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
    .ev-heading{display:flex;align-items:center;gap:10px}
    .ev-intro h1{font-family:var(--ev-title);font-size:30px;font-weight:600;line-height:1.2;letter-spacing:-.5px;margin:0}
    .ev-count{display:inline-flex;align-items:center;justify-content:center;min-width:25px;height:25px;padding:0 7px;background:var(--ev-surface2);border:1px solid var(--ev-line);border-radius:999px;font-size:12px;font-weight:650;color:var(--ev-muted)}
    .ev-intro p{margin:5px 0 0;color:var(--ev-muted);font-size:13px;line-height:1.5}
    .ev-intro>div:last-child{padding-right:0!important}
    .ev-controls{padding:0 20px}
    .ev-content{padding:16px 20px 0}
    .ev-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:stretch}
    .ev-card{display:flex;flex-direction:column;min-width:0;padding:14px 16px 12px;text-decoration:none!important;color:var(--ev-text);position:relative;overflow:hidden;transition:transform .18s ease}
    .ev-card-eyebrow{display:flex;align-items:center;flex-wrap:wrap;gap:5px 8px;min-height:18px;font-size:10.5px;line-height:1.5;margin-bottom:10px}
    .ev-category{display:inline-flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:.6px;font-weight:750;color:var(--activity-ink)}
    .ev-category-detail{color:var(--ev-muted);font-weight:600}
    .ev-sport{padding:1px 7px;border-radius:999px;background:var(--ev-surface2);box-shadow:inset 0 0 0 1px var(--ev-line);font-size:10px;font-weight:650;color:var(--ev-muted)}
    .ev-deadline{margin-left:auto;font-size:10.5px;color:var(--ev-muted);white-space:nowrap}
    .ev-deadline.is-urgent{font-weight:650;color:var(--activity-danger)}
    .ev-card-main{display:flex;align-items:flex-start;gap:13px;flex:1}
    .ev-date{display:flex;flex-direction:column;align-items:center;justify-content:center;flex:0 0 60px;min-height:76px;padding:8px 5px;border-radius:12px;background:var(--activity-date-bg);color:var(--activity-date-ink);font-variant-numeric:tabular-nums}
    .ev-date-weekday,.ev-date-month{text-transform:uppercase;font-size:9px;font-weight:750;letter-spacing:.8px;line-height:1.4}
    .ev-date-number{font-family:var(--ev-font);font-size:31px;font-weight:600;line-height:1.1;letter-spacing:-1px}
    .ev-card-copy{min-width:0;padding-top:1px}
    .ev-card-title{font-family:var(--ev-title);font-size:17.5px;font-weight:600;line-height:1.28;letter-spacing:-.3px;margin:0 0 6px;overflow-wrap:anywhere}
    .ev-card-time,.ev-card-extra{display:flex;align-items:flex-start;gap:6px;color:var(--ev-muted);font-size:12px;line-height:1.5;margin:0}
    .ev-card-extra{font-size:11.5px;margin-top:4px}
    .ev-card-time svg,.ev-card-extra svg{flex-shrink:0;margin-top:3px}
    .ev-card-footer{display:flex;align-items:center;gap:10px;border-top:1px solid var(--ev-line);background:var(--activity-footer-bg);padding:9px 16px 12px;margin:12px -16px -12px;min-height:45px}
    .ev-availability{display:flex;align-items:center;gap:8px;min-width:0;flex:1;color:var(--ev-muted)}
    .ev-places{font-size:11.5px;line-height:1.4;font-weight:550}
    .ev-gauge{display:block;flex:0 1 48px;min-width:24px;height:4px;background:var(--ev-surface2);box-shadow:inset 0 0 0 1px var(--ev-line-strong);overflow:hidden;border-radius:999px}
    .ev-gauge>span{display:block;height:100%;border-radius:999px;background:var(--activity-tint)}
    .ev-availability.is-urgent{color:var(--activity-danger)}
    .ev-availability.is-urgent .ev-gauge>span{background:var(--activity-danger)}
    .ev-price{font-size:15px;font-weight:700;white-space:nowrap}
    .ev-card-arrow{display:grid;place-items:center;flex-shrink:0;width:26px;height:26px;border-radius:50%;background:var(--activity-arrow-bg);color:var(--ev-text);transition:background .18s,color .18s}
    .ev-state{padding:26px;border:1px solid var(--ev-line);border-radius:18px;background:var(--ev-surface);color:var(--ev-muted);font-size:14px;line-height:1.7}
    .ev-state>svg{margin-bottom:10px}
    .ev-state p{margin:0 0 12px}
    .ev-state button{border:0;border-radius:999px;padding:9px 16px;background:var(--ev-accent);color:var(--ev-on-accent);font:600 12px var(--ev-font);cursor:pointer}
    .ev-loading{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .ev-skeleton{height:174px;background:var(--ev-surface);border-radius:18px;border:1px solid var(--ev-line);overflow:hidden;position:relative}
    .ev-skeleton:before{content:"";position:absolute;left:16px;top:41px;width:60px;height:76px;border-radius:12px;background:var(--ev-line)}
    .ev-skeleton:after{content:"";position:absolute;left:90px;right:28px;top:45px;height:12px;border-radius:4px;background:var(--ev-line);box-shadow:0 26px 0 var(--ev-line)}
    .ev-loading-label{grid-column:1/-1;font-size:13px;color:var(--ev-muted)}
    .ev-card:focus-visible,.ev-page button:focus-visible{outline:2px solid var(--ev-accent);outline-offset:4px}
    @media(hover:hover){
      .ev-card:hover{transform:translateY(-2px)}
      .ev-card:hover .ev-card-arrow{background:var(--ev-accent);color:var(--ev-on-accent)}
    }
    @media(max-width:699px){
      .ev-grid,.ev-loading{grid-template-columns:minmax(0,1fr)}
      .ev-intro{padding-top:18px;gap:10px}
      .ev-intro p{font-size:12px}
      .ev-card{padding:13px 14px 11px}
      .ev-card-footer{margin-left:-14px;margin-right:-14px;margin-bottom:-11px;padding-left:14px;padding-right:14px;padding-bottom:11px}
      .ev-card-main{gap:11px}
      .ev-card-title{font-size:17px}
    }
    @media(max-width:359px){
      .ev-intro,.ev-controls,.ev-content{padding-left:14px;padding-right:14px}
      .ev-date{flex-basis:52px}
      .ev-card-main{gap:9px}
      .ev-gauge{display:none}
    }
    @media(prefers-reduced-motion:reduce){
      .ev-card,.ev-card-arrow{transition:none}
      .ev-card:hover{transform:none}
    }
  `}</style>;
}
