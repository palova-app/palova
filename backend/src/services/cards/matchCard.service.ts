import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { prisma } from '../../db/prisma';
import { OGCARDS_DIR } from '../../utils/uploads';
import { clubAppUrl } from '../../email/links';
import { fetchLogo } from './icon.service';
import { OpenMatchService } from '../match/openMatch.service';
import { buildPosterView, renderPosterSvg, CARD_W, CARD_H, PosterDto } from './matchCardPoster';

// Carte Open Graph d'une partie ouverte (1200×630) : une AFFICHE — ce qui manque en héros
// (« IL RESTE 2 PLACES »), l'horaire en panneau, les joueurs en bande basse — posée sur le
// lavis d'accent du club, registre des pages d'authentification. Le graphisme vit dans
// `matchCardPoster.ts` (pur) ; ici, l'I/O seulement : club, DTO, logo, cache disque par état
// (uploads/ogcards/<matchId>-<cardVersion>.png), purge des états précédents, repli PNG
// embarqué sur toute erreur (jamais de 500 pour un crawler). Patron : icon.service.ts.
//
// ⚠️ Historique : cette carte portait le mini-terrain de l'app (spec 2026-08-02), lui-même
// préféré à un premier jet sombre. Remplacée le 2026-08-18 — illisible à la taille réelle
// d'une vignette WhatsApp (400 px de large), et muette sur ce qui fait cliquer : le manque.
// ⚠️ La carte ne porte JAMAIS de photo de joueur (spec 2026-08-05) : image publique, servie
// sans authentification.

export { CARD_W, CARD_H };

type MatchDTO = Awaited<ReturnType<OpenMatchService['getOpenMatch']>>;
type CardClub = { slug: string; name: string; timezone: string; accentColor: string; logoUrl: string | null };

export function fallbackCardPath(): string {
  return path.join(process.cwd(), 'assets', 'og-card-fallback.png');
}

/**
 * Logo du club en data URI, ou null. Ne lève jamais : sans logo, l'affiche porte les initiales.
 * ⚠️ Passe par le chargeur d'`icon.service` (garde SSRF : pas d'IP privée, pas de métadonnées
 * cloud) — jamais un second téléchargeur.
 */
async function logoDataUri(logoUrl: string | null): Promise<string | null> {
  if (!logoUrl) return null;
  try {
    const raw = await fetchLogo(logoUrl);
    const png = await sharp(raw).resize(72, 72, { fit: 'cover' }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    return null;
  }
}

/** Rendu complet de la carte. */
async function renderCard(dto: MatchDTO, club: CardClub): Promise<Buffer> {
  const logo = await logoDataUri(club.logoUrl);
  const view = buildPosterView({
    clubName: club.name,
    accentColor: club.accentColor,
    domain: clubAppUrl(club.slug).replace(/^https?:\/\//, ''),
    timezone: club.timezone || 'Europe/Paris',
    hasLogo: !!logo,
    dto: dto as unknown as PosterDto,
  });
  return sharp(Buffer.from(renderPosterSvg(view, logo))).png().toBuffer();
}

export class MatchCardService {
  private openMatches = new OpenMatchService();

  /** Chemin absolu du PNG à servir. Ne lève JAMAIS : toute erreur → PNG de repli. */
  async getMatchCardPath(slug: string, matchId: string): Promise<string> {
    try {
      // L'id entre dans un nom de fichier : garde stricte avant toute requête.
      if (!/^[A-Za-z0-9_-]+$/.test(matchId)) return fallbackCardPath();
      const club = await prisma.club.findUnique({
        where: { slug },
        select: { slug: true, name: true, status: true, sitePublished: true, timezone: true, accentColor: true, logoUrl: true },
      });
      // Un club en préparation ne diffuse rien : ni aperçu WhatsApp, ni carte partagée.
      if (!club || club.status !== 'ACTIVE' || !club.sitePublished) return fallbackCardPath();
      const dto = await this.openMatches.getOpenMatch(slug, matchId, null);
      const cached = path.join(OGCARDS_DIR, `${matchId}-${dto.cardVersion}.png`);
      if (fs.existsSync(cached)) return cached;
      const png = await renderCard(dto, club);
      fs.mkdirSync(OGCARDS_DIR, { recursive: true });
      fs.writeFileSync(cached, png);
      // Purge best-effort des états précédents du même match.
      for (const f of fs.readdirSync(OGCARDS_DIR)) {
        if (f.startsWith(`${matchId}-`) && f !== path.basename(cached)) {
          try { fs.unlinkSync(path.join(OGCARDS_DIR, f)); } catch { /* déjà parti */ }
        }
      }
      return cached;
    } catch {
      return fallbackCardPath();
    }
  }
}

export const matchCardService = new MatchCardService();
