import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { OGCARDS_DIR } from '../../utils/uploads';
import { clubAppUrl } from '../../email/links';
import { cardPlacesLabel, GENDER_CARD_LABEL, KIND_CARD_LABEL } from './agendaCardState';
import { TournamentService } from '../tournament/tournament.service';
import { EventService } from '../event/event.service';

// Carte Open Graph d'un tournoi / d'un event (1200×630). Même grammaire visuelle que la carte
// de partie (matchCard.service.ts) : fond clair, bandeau d'accent club en tête, chips radius 8,
// pastille de places en pilule, domaine du club en pied. ⚠️ Ne PAS réinventer un habillage :
// un premier jet à fond sombre a été prototypé et rejeté pour les parties (cf. spec 2026-08-02),
// il tournait au marécage dès que l'accent du club n'était pas bleu.
//
// Ce que la carte porte en propre, par rapport à celle d'une partie : le NOM en héros (une
// partie n'en a pas, c'est sa date qui occupe cette place) et la CLÔTURE des inscriptions
// (l'appel à l'action d'une épreuve). Volontairement PAS la liste des inscrits : ce sont des
// noms de personnes sur une image publique servie sans token, et 16 binômes n'y tiendraient pas.
//
// Cache disque par état (uploads/ogcards/<préfixe>-<id>-<cardVersion>.png), purge des états
// précédents, repli PNG embarqué sur toute erreur (jamais de 500 pour un crawler).

export const CARD_W = 1200;
export const CARD_H = 630;
const FONT = "'DejaVu Sans', 'Segoe UI', Arial, sans-serif";
const PAD = 56;

// Jetons repris de lib/theme/theme.ts (daylight / tint sable, celui par défaut — la carte ne suit
// pas l'ambiance choisie par le club, comme la carte de partie).
const TH = {
  surface: '#ffffff', surface2: '#f4f1e8',
  text: '#181510', textMute: '#6d6a5d', textFaint: '#a4a092',
  lineStrong: 'rgba(24,21,14,0.20)',
};
const ACCENT_CORAL = '#ff7a4d';

export function fallbackCardPath(): string {
  return path.join(process.cwd(), 'assets', 'og-card-fallback.png');
}

/** Modèle normalisé : tournoi et event s'y ramènent, le rendu ne connaît que lui. */
export interface AgendaCardModel {
  id: string;
  name: string;
  startTime: string;
  endTime: string | null;
  registrationDeadline: string;
  confirmedCount: number;
  capacity: number | null;
  chips: string[];
  cancelled: boolean;
  cardVersion: string;
  /** Nom de l'unité comptée : un tournoi aligne des binômes, un event des participants.
   *  ⚠️ Vit sur le MODÈLE, jamais sur `AgendaCardState` : il est constant pour un objet donné
   *  (un tournoi ne devient jamais un event), donc l'ajouter au hash n'invaliderait rien. */
  unit: 'binôme' | 'participant';
}

export type CardClub = { slug: string; name: string; timezone: string; accentColor: string };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clamp = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Découpe gloutonne en lignes d'au plus `max` caractères (mot plus long que `max` : coupé). */
export function wrapText(s: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of s.trim().split(/\s+/).filter(Boolean)) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (candidate.length <= max) { cur = candidate; continue; }
    if (cur) lines.push(cur);
    cur = word.length > max ? `${word.slice(0, max - 1)}…` : word;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Chip contour (Chip tone="line" de ui/atoms.tsx) : radius 8, PAS une pilule. */
function chipLine(x: number, y: number, label: string): { svg: string; w: number } {
  const size = 21, padX = 16, padY = 9;
  const w = label.length * (size * 0.56) + padX * 2;
  return {
    w,
    svg: `<rect x="${x}" y="${y}" width="${w}" height="${size + padY * 2}" rx="8" fill="none" stroke="${TH.lineStrong}" stroke-width="1.5"/>
    <text x="${x + w / 2}" y="${y + size + padY - 6}" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="600" fill="${TH.textMute}">${esc(label)}</text>`,
  };
}

/** SVG complet de la carte. Pur et exporté : c'est la surface testable du rendu — le PNG
 *  produit par sharp n'est pas inspectable en test. */
export function buildAgendaCardSvg(m: AgendaCardModel, club: CardClub): string {
  const zone = club.timezone || 'Europe/Paris';
  const start = DateTime.fromISO(m.startTime, { zone }).setLocale('fr');
  const end = m.endTime ? DateTime.fromISO(m.endTime, { zone }) : null;
  const dateLabel = start.toFormat('cccc d LLLL');
  const timeLabel = end ? `${start.toFormat("HH'h'mm")} → ${end.toFormat("HH'h'mm")}` : start.toFormat("HH'h'mm");
  const accent = club.accentColor || '#096aca';

  const parts: string[] = [];

  parts.push(`<rect width="${CARD_W}" height="${CARD_H}" fill="${TH.surface}"/>
  <rect x="0" y="0" width="${CARD_W}" height="10" fill="${esc(accent)}"/>`);

  // Identité club, même registre que le liseré identitaire de la carte de partie.
  parts.push(`<circle cx="${PAD + 5}" cy="72" r="5" fill="${esc(accent)}"/>
  <text x="${PAD + 18}" y="79" font-family="${FONT}" font-size="21" font-weight="700" fill="${TH.textMute}">${esc(clamp(club.name, 34))}</text>`);

  // Nom de l'épreuve — le héros de la carte, 2 lignes maximum.
  // ⚠️ Le bloc nom+date+chips est CENTRÉ VERTICALEMENT entre l'en-tête club et le panneau du
  // bas : collé en haut à ordonnée fixe, un titre d'une seule ligne laissait ~180 px de vide au
  // milieu de la carte, qui se lit comme un rendu inachevé.
  const nameLines = wrapText(m.name, 26).slice(0, 2);
  const NAME_LH = 62;
  const PANEL_Y = 430;
  const REGION_TOP = 108, REGION_BOTTOM = PANEL_Y - 24;
  // Hauteur du bloc, de la 1re ligne de titre au bas de la rangée de chips.
  const blockH = (nameLines.length - 1) * NAME_LH + 54 /* titre → date */ + 26 /* date → chips */ + 42 /* chips */;
  const NAME_Y0 = Math.max(
    152,
    Math.round(REGION_TOP + (REGION_BOTTOM - REGION_TOP - blockH) / 2 + 40 /* ascendante du 54px */),
  );
  nameLines.forEach((line, i) => {
    parts.push(`<text x="${PAD}" y="${NAME_Y0 + i * NAME_LH}" font-family="${FONT}" font-size="54" font-weight="700" letter-spacing="-0.5" fill="${TH.text}">${esc(line)}</text>`);
  });
  const nameBottom = NAME_Y0 + Math.max(0, nameLines.length - 1) * NAME_LH;

  // Date + créneau.
  const dateY = nameBottom + 54;
  parts.push(`<text x="${PAD}" y="${dateY}" font-family="${FONT}" font-size="32" font-weight="700" fill="${TH.textMute}">${esc(dateLabel)} <tspan fill="${TH.textFaint}">· ${esc(timeLabel)}</tspan></text>`);

  // Chips à gauche, pastille de places à droite, sur la même rangée.
  const rowY = dateY + 26;
  let chipX = PAD;
  for (const label of m.chips) {
    const c = chipLine(chipX, rowY, label);
    parts.push(c.svg);
    chipX += c.w + 10;
  }
  const places = cardPlacesLabel(m.confirmedCount, m.capacity);
  if (places && !m.cancelled) {
    const fsz = 22, padX = 18;
    const w = places.text.length * (fsz * 0.58) + padX * 2;
    const x = CARD_W - PAD - w;
    const bg = places.text === 'Complet' ? TH.surface2 : places.urgent ? `${ACCENT_CORAL}33` : `${esc(accent)}33`;
    const fg = places.text === 'Complet' ? TH.textMute : TH.text;
    parts.push(`<rect x="${x}" y="${rowY}" width="${w}" height="42" rx="21" fill="${bg}"/>
    <text x="${x + w / 2}" y="${rowY + 28}" text-anchor="middle" font-family="${FONT}" font-size="${fsz}" font-weight="700" fill="${fg}">${esc(places.text)}</text>`);
  }

  // Zone basse : l'argument de recrutement — combien sont déjà inscrits, et jusqu'à quand.
  // ⚠️ L'annulation garde son aplat plein : le lien d'un tournoi continue de circuler après
  // l'annulation, c'est précisément là que l'aperçu doit le dire fort. Seul cas où un aplat
  // se justifie (cf. spec 2026-08-05).
  const panelY = PANEL_Y, panelH = 120;
  const deadline = DateTime.fromISO(m.registrationDeadline, { zone }).setLocale('fr');
  const closed = deadline < DateTime.now();

  if (m.cancelled) {
    parts.push(`<rect x="${PAD}" y="${panelY}" width="${CARD_W - PAD * 2}" height="${panelH}" rx="18" fill="${ACCENT_CORAL}22"/>
    <text x="${CARD_W / 2}" y="${panelY + panelH / 2 + 12}" text-anchor="middle" font-family="${FONT}" font-size="40" font-weight="800" fill="${ACCENT_CORAL}">Annulé</text>`);
  } else {
    const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
    const deadlineText = closed ? 'Inscriptions closes' : `clôture ${deadline.toFormat('cccc d LLLL')}`;
    const deadlineFill = closed ? TH.textMute : TH.text;
    const barW = CARD_W - PAD * 2;
    // `capacity` est nullable en base (maxTeams : null = illimité). Sans dénominateur une
    // barre n'a pas de sens — et 0 provoquerait une division par zéro.
    if (m.capacity == null || m.capacity <= 0) {
      parts.push(`<text x="${CARD_W / 2}" y="${panelY + 60}" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="700" fill="${TH.text}">${esc(plural(m.confirmedCount, m.unit))} inscrit${m.confirmedCount > 1 ? 's' : ''} · ${esc(deadlineText)}</text>`);
    } else {
      const ratio = Math.max(0, Math.min(1, m.confirmedCount / m.capacity));
      parts.push(`<text x="${PAD}" y="${panelY + 26}" font-family="${FONT}" font-size="26" font-weight="700" fill="${TH.text}">${esc(plural(m.confirmedCount, m.unit))} sur ${m.capacity}</text>
      <text x="${CARD_W - PAD}" y="${panelY + 26}" text-anchor="end" font-family="${FONT}" font-size="26" font-weight="700" fill="${deadlineFill}">${esc(deadlineText)}</text>
      <rect x="${PAD}" y="${panelY + 48}" width="${barW}" height="28" rx="14" fill="${TH.surface2}"/>
      <rect x="${PAD}" y="${panelY + 48}" width="${Math.round(barW * ratio)}" height="28" rx="14" fill="${esc(accent)}"/>`);
    }
  }

  // Domaine du club, discret en pied — utile hors app (destinataire sans compte).
  const domain = clubAppUrl(club.slug).replace(/^https?:\/\//, '');
  parts.push(`<text x="${CARD_W - PAD}" y="${panelY + panelH + 34}" text-anchor="end" font-family="${FONT}" font-size="17" fill="${TH.textFaint}">${esc(domain)}</text>`);

  return `<svg width="${CARD_W}" height="${CARD_H}" xmlns="http://www.w3.org/2000/svg">${parts.join('\n')}</svg>`;
}

function renderCard(m: AgendaCardModel, club: CardClub): Promise<Buffer> {
  return sharp(Buffer.from(buildAgendaCardSvg(m, club))).png().toBuffer();
}

export class AgendaCardService {
  // Instanciés une fois, comme MatchCardService le fait pour OpenMatchService.
  private tournaments = new TournamentService();
  private events = new EventService();

  /** Chemin absolu du PNG à servir. Ne lève JAMAIS : toute erreur → PNG de repli. */
  private async cardPath(
    prefix: 't' | 'e',
    slug: string,
    id: string,
    load: (id: string) => Promise<AgendaCardModel>,
  ): Promise<string> {
    try {
      // L'id entre dans un nom de fichier : garde stricte avant toute requête.
      if (!/^[A-Za-z0-9_-]+$/.test(id)) return fallbackCardPath();
      const club = await prisma.club.findUnique({
        where: { slug },
        select: { slug: true, name: true, status: true, sitePublished: true, timezone: true, accentColor: true },
      });
      // Un club en préparation ne diffuse rien : ni aperçu WhatsApp, ni carte partagée.
      if (!club || club.status !== 'ACTIVE' || !club.sitePublished) return fallbackCardPath();
      const model = await load(id);
      const cached = path.join(OGCARDS_DIR, `${prefix}-${id}-${model.cardVersion}.png`);
      if (fs.existsSync(cached)) return cached;
      const png = await renderCard(model, club);
      fs.mkdirSync(OGCARDS_DIR, { recursive: true });
      fs.writeFileSync(cached, png);
      // Purge best-effort des états précédents de CET objet seulement. ⚠️ Le préfixe garde les
      // espaces de purge disjoints : parties (`<id>-`), tournois (`t-<id>-`) et events
      // (`e-<id>-`) cohabitent dans le même dossier.
      for (const f of fs.readdirSync(OGCARDS_DIR)) {
        if (f.startsWith(`${prefix}-${id}-`) && f !== path.basename(cached)) {
          try { fs.unlinkSync(path.join(OGCARDS_DIR, f)); } catch { /* déjà parti */ }
        }
      }
      return cached;
    } catch {
      return fallbackCardPath();
    }
  }

  async getTournamentCardPath(slug: string, id: string): Promise<string> {
    return this.cardPath('t', slug, id, async (tid) => {
      const t = await this.tournaments.getById(tid);
      return {
        id: t.id,
        name: t.name,
        startTime: new Date(t.startTime).toISOString(),
        endTime: t.endTime ? new Date(t.endTime).toISOString() : null,
        registrationDeadline: new Date(t.registrationDeadline).toISOString(),
        confirmedCount: t.confirmedCount,
        capacity: t.maxTeams,
        chips: [t.category, GENDER_CARD_LABEL[t.gender]],
        cancelled: t.status === 'CANCELLED',
        cardVersion: t.cardVersion,
        unit: 'binôme',
      };
    });
  }

  async getEventCardPath(slug: string, id: string): Promise<string> {
    return this.cardPath('e', slug, id, async (eid) => {
      const e = await this.events.getById(eid);
      return {
        id: e.id,
        name: e.name,
        startTime: new Date(e.startTime).toISOString(),
        endTime: e.endTime ? new Date(e.endTime).toISOString() : null,
        registrationDeadline: new Date(e.registrationDeadline).toISOString(),
        confirmedCount: e.confirmedCount,
        capacity: e.capacity,
        chips: [KIND_CARD_LABEL[e.kind]],
        cancelled: e.status === 'CANCELLED',
        cardVersion: e.cardVersion,
        unit: 'participant',
      };
    });
  }
}

export const agendaCardService = new AgendaCardService();
