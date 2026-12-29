import { DateTime } from 'luxon';
import { colorForSeed } from '../../utils/playerColors';
import { readableTextOn } from '../../email/templates/layout';
import { CARD_FONT } from '../../utils/fonts';
import { buildCardLayout, CardPlayer } from './matchCardLayout';

// Affiche Open Graph d'une partie ouverte (1200×630). Deux moitiés, séparées exprès :
// `buildPosterView` (PUR, testable sans décoder un PNG) résout QUOI afficher, `renderPosterSvg`
// dessine. `matchCard.service.ts` ne garde que l'I/O (club, DTO, logo, cache disque).
//
// Registre graphique : le lavis d'accent du club sur encre HERO_INK, exactement comme le
// panneau des pages d'authentification (`frontend/lib/session/authShell.ts`).
// ⚠️ Pas de fond sombre : « un panneau sombre n'est pas le registre de Palova ».
// ⚠️ La carte est publique et servie sans session : jamais de photo de joueur (spec du
// 2026-08-05), et jamais un montant propre à un lecteur (abonnement, reste dû) — seulement la
// part NOMINALE.

export const CARD_W = 1200;
export const CARD_H = 630;
const FONT = `'${CARD_FONT}', 'DejaVu Sans', Arial, sans-serif`;

// Jetons repris de frontend/lib/theme/theme.ts et components/agenda/AgendaHero.tsx.
const HERO_INK = '#181510';
const INK_MUTE = 'rgba(24,21,14,0.62)';
const INK_FAINT = 'rgba(24,21,14,0.40)';
const HAIR = 'rgba(24,21,14,0.16)';
const CORAL = '#ff7a4d';
const PAD = 64;
const BAND_Y = 470;

export interface PosterPlayer {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  level: { level: number } | null;
  team: number;
  slot: number;
}

export interface PosterDto {
  resourceName: string;
  sport?: { key: string; name: string } | null;
  startTime: string;
  endTime: string;
  maxPlayers: number;
  spotsLeft: number;
  full: boolean;
  pricePerPlayer?: string | number | null;
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
  competitive?: boolean;
  gender?: string | null;
  levelSystemEnabled?: boolean;
  players: PosterPlayer[];
}

export interface PosterInput {
  clubName: string;
  accentColor: string;
  domain: string;
  timezone: string;
  /** Un logo de club a-t-il pu être chargé ? Le fichier lui-même est passé à `renderPosterSvg`. */
  hasLogo: boolean;
  dto: PosterDto;
  now?: Date;
}

export interface PosterSlot {
  name: string | null;
  initials: string | null;
  level: string | null;
  color: string | null;
}

export interface PosterView {
  clubName: string;
  /** Terrain — porté par la ligne d'identité, PAS par une pastille : posé en bout de la rangée
   *  des pastilles il tombait sous le panneau des horaires et se faisait couper. */
  courtName: string;
  accent: string;
  domain: string;
  sportLabel: string;
  heroTop: string | null;
  heroMain: string;
  urgent: boolean;
  dateLabel: string;
  timeLabel: string;
  chips: string[];
  slots: PosterSlot[];
  hasLogo: boolean;
  logoInitials: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clamp = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fmtLevel = (n: number) => n.toFixed(1).replace('.', ',').replace(/,0$/, '');

function levelRangeLabel(min: number | null, max: number | null): string | null {
  if (min != null && max != null) return `Niveau ${fmtLevel(min)} → ${fmtLevel(max)}`;
  if (min != null) return `Niveau ${fmtLevel(min)} et +`;
  if (max != null) return `Niveau ${fmtLevel(max)} et -`;
  return null;
}

// ——— couleurs ———————————————————————————————————————————————————————————
const rgb = (hexColor: string): [number, number, number] => {
  const h = hexColor.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = [f.slice(0, 2), f.slice(2, 4), f.slice(4, 6)].map((p) => parseInt(p, 16));
  return (n.some((v) => Number.isNaN(v)) ? [9, 106, 202] : n) as [number, number, number];
};
const toHex = (c: number[]) => `#${c.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: string, b: string, t: number) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const lum = (h: string) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/**
 * Encre d'une teinte de club posée sur le lavis clair — même intention que `tintInk`
 * (`frontend/lib/theme/theme.ts`) : on assombrit jusqu'à ce que le texte tienne sur fond clair.
 * ⚠️ Sans ça, la lisibilité du sur-titre dépendrait de la couleur choisie par le club.
 */
export function accentInk(accent: string): string {
  let c = accent;
  for (let i = 0; i < 14 && lum(c) > 0.42; i++) c = mix(c, '#000000', 0.14);
  return c;
}

/** Largeur approchée d'un texte. ⚠️ Approximation : aucune superposition ne doit en dépendre. */
const tw = (s: string, size: number, w = 0.58) => s.length * size * w;

// ——— la vue ————————————————————————————————————————————————————————————
export function buildPosterView(input: PosterInput): PosterView {
  const { dto } = input;
  const zone = input.timezone || 'Europe/Paris';
  const start = DateTime.fromISO(dto.startTime, { zone }).setLocale('fr');
  const end = DateTime.fromISO(dto.endTime, { zone });
  const now = input.now ?? new Date();
  const past = new Date(dto.endTime).getTime() <= now.getTime();
  const levelOn = dto.levelSystemEnabled !== false;

  let heroTop: string | null = 'IL RESTE';
  let heroMain: string;
  if (past) { heroTop = null; heroMain = 'PARTIE JOUÉE'; }
  else if (dto.full || dto.spotsLeft <= 0) { heroTop = null; heroMain = 'COMPLET'; }
  else heroMain = `${dto.spotsLeft} PLACE${dto.spotsLeft > 1 ? 'S' : ''}`;

  const chips: string[] = [];
  // « Tous niveaux » est une information, pas un vide : elle dit au lecteur qu'il peut venir
  // quel que soit son niveau. Même libellé que la carte de l'app (OpenMatchRailCard).
  if (levelOn) chips.push(levelRangeLabel(dto.targetLevelMin ?? null, dto.targetLevelMax ?? null) ?? 'Tous niveaux');
  // ⚠️ Prix NOMINAL : la carte est rendue sans session, jamais un montant propre à un lecteur.
  const price = dto.pricePerPlayer == null ? 0 : Number(dto.pricePerPlayer);
  if (Number.isFinite(price) && price > 0) {
    chips.push(`${price.toFixed(2).replace('.', ',')} € par joueur`);
  }
  if (dto.gender === 'WOMEN') chips.push('Féminine');
  else if (dto.gender === 'MIXED') chips.push('Mixte');
  if (levelOn && dto.competitive === false) chips.push('Amicale');

  const layout = buildCardLayout(dto.maxPlayers, dto.players as unknown as CardPlayer[]);
  // Ceux qui jouent d'abord, les places libres ensuite : on lit « qui est là » avant « ce qui
  // manque », et la bande ne se réorganise pas sous les yeux quand quelqu'un rejoint.
  const ordered = [...layout.slots.filter((s) => s.player), ...layout.slots.filter((s) => !s.player)];
  const slots: PosterSlot[] = ordered.map((s) => (s.player ? {
    name: clamp(s.shortName as string, 11),
    initials: s.initials,
    level: levelOn && s.player.level ? fmtLevel(s.player.level.level) : null,
    color: colorForSeed(s.player.userId),
  } : { name: null, initials: null, level: null, color: null }));

  const words = input.clubName.trim().split(/\s+/).filter(Boolean);
  const logoInitials = ((words[0]?.[0] ?? 'P') + (words[1]?.[0] ?? '')).toUpperCase();

  return {
    clubName: input.clubName,
    courtName: clamp(dto.resourceName, 22),
    accent: input.accentColor || '#096aca',
    domain: input.domain,
    sportLabel: (dto.sport?.name ?? 'Padel').toUpperCase(),
    heroTop,
    heroMain,
    urgent: !past && !dto.full && dto.spotsLeft === 1,
    dateLabel: start.toFormat('cccc d LLLL').toUpperCase(),
    timeLabel: `${start.toFormat("HH'h'mm")} → ${end.toFormat("HH'h'mm")}`,
    chips,
    slots,
    hasLogo: input.hasLogo,
    logoInitials,
  };
}

// ——— le dessin —————————————————————————————————————————————————————————
function chip(x: number, y: number, label: string, size = 21): { w: number; svg: string } {
  const padX = 20, padY = 11, h = size + padY * 2;
  const w = tw(label, size, 0.58) + padX * 2;
  return {
    w,
    svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="rgba(255,255,255,0.62)" stroke="${HAIR}" stroke-width="1.5"/>
<text x="${x + w / 2}" y="${y + size + padY - 6}" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="600" fill="${INK_MUTE}">${esc(label)}</text>`,
  };
}

/** SVG complet de l'affiche. `logoHref` : data URI du logo du club, ou null. */
export function renderPosterSvg(v: PosterView, logoHref: string | null = null): string {
  const accent = v.accent;
  const ai = accentInk(accent);
  const wash1 = mix('#fdfdfc', accent, 0.12);
  const wash2 = mix('#fdfdfc', accent, 0.34);
  const p: string[] = [];

  p.push(`<defs>
<linearGradient id="wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${wash1}"/><stop offset="1" stop-color="${wash2}"/></linearGradient>
<clipPath id="logoClip"><circle cx="${PAD + 18}" cy="72" r="18"/></clipPath>
</defs>
<rect width="${CARD_W}" height="${CARD_H}" fill="url(#wash)"/>
<rect width="${CARD_W}" height="8" fill="${accent}"/>`);

  // Identité du club : logo (ou initiales) + nom, pastille du sport à droite.
  if (v.hasLogo && logoHref) {
    p.push(`<circle cx="${PAD + 18}" cy="72" r="18" fill="#ffffff"/>
<image x="${PAD}" y="54" width="36" height="36" href="${logoHref}" clip-path="url(#logoClip)" preserveAspectRatio="xMidYMid slice"/>`);
  } else {
    p.push(`<circle cx="${PAD + 18}" cy="72" r="18" fill="${accent}"/>
<text x="${PAD + 18}" y="80" text-anchor="middle" font-family="${FONT}" font-size="18" font-weight="700" fill="${readableTextOn(accent)}">${esc(v.logoInitials)}</text>`);
  }
  // ⚠️ `xml:space="preserve"` : sans lui, librsvg mange l'espace en tête du `tspan` et le nom du
  // club se colle au séparateur (« Padel Arena Paris· Terrain 1 »). Une entité `&#160;` ne suffit
  // pas non plus — vu au rendu.
  p.push(`<text x="${PAD + 50}" y="81" xml:space="preserve" font-family="${FONT}" font-size="26" font-weight="600" fill="${HERO_INK}">${esc(clamp(v.clubName, 26))}<tspan fill="${INK_MUTE}"> · ${esc(v.courtName)}</tspan></text>`);
  const sport = chip(0, 0, v.sportLabel, 20);
  p.push(chip(CARD_W - PAD - sport.w, 50, v.sportLabel, 20).svg);

  // Héros : ce qui manque, en gros.
  const heroColor = v.urgent ? CORAL : ai;
  if (v.heroTop) {
    p.push(`<text x="${PAD}" y="200" font-family="${FONT}" font-size="26" font-weight="700" letter-spacing="5" fill="${heroColor}">${esc(v.heroTop)}</text>`);
  }
  p.push(`<text x="${PAD}" y="316" font-family="${FONT}" font-size="102" font-weight="700" letter-spacing="-3" fill="${HERO_INK}">${esc(v.heroMain)}</text>
<line x1="${PAD}" y1="352" x2="${PAD + 260}" y2="352" stroke="${v.urgent ? CORAL : accent}" stroke-width="4" stroke-linecap="round"/>`);

  // Pastilles sous le héros. ⚠️ Elles s'arrêtent avant le panneau de droite : les largeurs sont
  // estimées, on ne les laisse pas décider d'un chevauchement.
  let cx = PAD;
  for (const label of v.chips) {
    const c = chip(cx, 390, label);
    if (cx + c.w > 660) break;
    p.push(c.svg);
    cx += c.w + 12;
  }

  // Domaine du club, en pied de l'affiche et non dans la bande des joueurs : à quatre places
  // occupées, un domaine un peu long (`padel-arena-paris.localhost:3000`) passait PAR-DESSUS la
  // dernière — vu au rendu sur les vraies données.
  p.push(`<text x="${CARD_W - PAD}" y="452" text-anchor="end" font-family="${FONT}" font-size="21" font-weight="600" fill="${INK_FAINT}">${esc(v.domain)}</text>`);

  // Panneau date/heure — carte blanche à ombre douce.
  const px = 690, pw = CARD_W - PAD - px, py = 150, ph = 200;
  p.push(`<rect x="${px}" y="${py + 6}" width="${pw}" height="${ph}" rx="24" fill="rgba(24,21,14,0.10)"/>
<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="24" fill="#ffffff" stroke="rgba(24,21,14,0.06)" stroke-width="1.5"/>
<text x="${px + pw / 2}" y="${py + 68}" text-anchor="middle" font-family="${FONT}" font-size="24" font-weight="700" letter-spacing="2.5" fill="${ai}">${esc(clamp(v.dateLabel, 22))}</text>
<text x="${px + pw / 2}" y="${py + 142}" text-anchor="middle" font-family="${FONT}" font-size="52" font-weight="700" letter-spacing="-1.5" fill="${HERO_INK}">${esc(v.timeLabel)}</text>`);

  // Bande basse : qui joue, et ce qui manque.
  const AV = 56, slotW = 214, cy = BAND_Y + (CARD_H - BAND_Y) / 2 - 4;
  p.push(`<rect x="0" y="${BAND_Y}" width="${CARD_W}" height="${CARD_H - BAND_Y}" fill="#ffffff"/>
<line x1="0" y1="${BAND_Y}" x2="${CARD_W}" y2="${BAND_Y}" stroke="rgba(24,21,14,0.08)" stroke-width="1.5"/>`);
  v.slots.forEach((s, i) => {
    const x = PAD + AV / 2 + i * slotW;
    if (!s.name) {
      p.push(`<circle cx="${x}" cy="${cy}" r="${AV / 2}" fill="none" stroke="${ai}" stroke-width="2.5" stroke-dasharray="5 7"/>
<text x="${x}" y="${cy + 11}" text-anchor="middle" font-family="${FONT}" font-size="32" font-weight="600" fill="${ai}">+</text>
<text x="${x + AV / 2 + 14}" y="${cy + 8}" font-family="${FONT}" font-size="23" font-weight="600" fill="${INK_FAINT}">Place libre</text>`);
      return;
    }
    p.push(`<circle cx="${x}" cy="${cy}" r="${AV / 2}" fill="${s.color}"/>
<text x="${x}" y="${cy + 9}" text-anchor="middle" font-family="${FONT}" font-size="23" font-weight="700" fill="${readableTextOn(s.color as string)}">${esc(s.initials as string)}</text>
<text x="${x + AV / 2 + 14}" y="${s.level ? cy - 2 : cy + 8}" font-family="${FONT}" font-size="23" font-weight="700" fill="${HERO_INK}">${esc(s.name)}</text>`);
    if (s.level) {
      p.push(`<text x="${x + AV / 2 + 14}" y="${cy + 23}" font-family="${FONT}" font-size="19" font-weight="600" fill="${INK_MUTE}">Niveau ${esc(s.level)}</text>`);
    }
  });
  return `<svg width="${CARD_W}" height="${CARD_H}" xmlns="http://www.w3.org/2000/svg">${p.join('\n')}</svg>`;
}
