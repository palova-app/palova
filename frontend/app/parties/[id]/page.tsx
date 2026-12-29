import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api, API_BASE_URL } from '@/lib/api';
import { rangeLabel } from '@/lib/level/levelMatch';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { OpenMatchDetail } from '@/components/match/OpenMatchDetail';

const API_URL = API_BASE_URL;

// Métadonnées Open Graph : aperçu riche du lien partagé (WhatsApp/SMS). Fetch anonyme
// (crawler) ; tout échec → repli neutre, jamais d'exception (pas de page 500 pour un aperçu).
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const slug = (await headers()).get('x-club-slug');
  // ⚠️ AUCUN `robots: noindex` dans les trois branches de cette fonction. La page en portait un
  // jusqu'au 2026-08-05, au nom de « contenu éphémère, mais on reste crawlable pour que
  // l'unfurling social continue de marcher ». Mesuré en production ce jour-là : c'est faux.
  // WhatsApp RESPECTE `noindex` et refuse alors de fabriquer l'aperçu — cette page n'en a
  // jamais produit un seul, là où la page de tournoi, qui n'a pas cette balise, marche du
  // premier coup, toutes choses égales par ailleurs. On ne peut pas avoir les deux ; le
  // partage prime sur le référencement d'une page datée que rien ne lie publiquement.
  // ⚠️ Le debugger Facebook ne prouve rien ici : il force la lecture et ignore le noindex.
  if (!slug) return { title: 'Partie ouverte · Palova' };
  try {
    const [club, match] = await Promise.all([api.getClub(slug), api.getOpenMatch(slug, id)]);
    const when = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: club.timezone,
      // « sam. 4 juil., 18:00 » → « sam. 4 juil. 18h00 » : la virgule d'Intl entre la date et
      // l'heure alourdit un titre déjà coupé court par WhatsApp.
    }).format(new Date(match.startTime)).replace(', ', ' ').replace(':', 'h');
    const past = new Date(match.endTime).getTime() <= Date.now();
    // Le titre est la ligne en GRAS de l'aperçu : il porte l'hameçon — ce qui manque, et quand.
    // Il disait « Partie ouverte · Court 2 », la nomenclature interne, jusqu'au 2026-08-18.
    const head = past ? 'Partie jouée'
      : match.full ? 'Complet'
      : `Il reste ${match.spotsLeft} place${match.spotsLeft > 1 ? 's' : ''}`;
    const title = `${head} · ${when}`;
    const level = (match.targetLevelMin != null || match.targetLevelMax != null) ? rangeLabel(match.targetLevelMin ?? null, match.targetLevelMax ?? null) : null;
    const price = match.pricePerPlayer == null ? 0 : Number(match.pricePerPlayer);
    const description = [
      club.name,
      match.resourceName,
      level,
      Number.isFinite(price) && price > 0 ? `${price.toFixed(2).replace('.', ',')} € par joueur` : null,
    ].filter(Boolean).join(' · ');
    // Carte OG dynamique 1200×630 (état réel du match), versionnée par ?v=<cardVersion>
    // pour que les crawlers (qui cachent par URL) re-crawlent à chaque nouvel état.
    const image = `${API_URL}/api/clubs/${slug}/open-matches/${id}/card.png${match.cardVersion ? `?v=${match.cardVersion}` : ''}`;
    return {
      title,
      description,
      // ⚠️ Canonique VERSIONNÉE, contrairement au reste du site (le layout la sert sans query) :
      // WhatsApp l'ignore, mais Facebook la RESPECTE et figerait l'aperçu au premier état
      // partagé — une partie annoncée « 2 places » le resterait une fois complète. Page datée,
      // que rien ne lie publiquement : aucun enjeu de contenu dupliqué.
      alternates: { canonical: `https://${slug}.${CANONICAL_ROOT}/parties/${id}${match.cardVersion ? `?s=${match.cardVersion}` : ''}` },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }], type: 'website' },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: 'Partie ouverte · Palova' };
  }
}

export default async function OpenMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OpenMatchDetail matchId={id} />;
}
