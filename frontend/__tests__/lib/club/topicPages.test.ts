import { TOPIC_PAGES, topicBySlug, topicPath } from '@/lib/club/topicPages';
import { isOpenToEveryone } from '@/lib/access/openPaths';
import { isPlatformPublicPath } from '@/lib/session/authGate';

const text = JSON.stringify(TOPIC_PAGES);

describe('les pages par besoin', () => {
  it('quatre adresses distinctes, chacune retrouvée par son slug', () => {
    expect(TOPIC_PAGES.map((t) => t.slug)).toEqual([
      'reservation-padel', 'tournois-padel', 'paiement-en-ligne', 'gestion-abonnements',
    ]);
    TOPIC_PAGES.forEach((t) => expect(topicBySlug(t.slug)).toBe(t));
    expect(topicBySlug('inconnu')).toBeUndefined();
  });

  // Un moteur de recherche coupe au-delà ; deux pages au même titre se font concurrence.
  it('titre et description tiennent dans un résultat de recherche, et diffèrent', () => {
    TOPIC_PAGES.forEach((t) => {
      expect(t.seoTitle.length).toBeLessThanOrEqual(65);
      expect(t.description.length).toBeLessThanOrEqual(170);
    });
    expect(new Set(TOPIC_PAGES.map((t) => t.seoTitle)).size).toBe(TOPIC_PAGES.length);
    expect(new Set(TOPIC_PAGES.map((t) => t.description)).size).toBe(TOPIC_PAGES.length);
  });

  it('ouvertes à tous, même quand la plateforme est sur invitation', () => {
    TOPIC_PAGES.forEach((t) => {
      expect(isOpenToEveryone(topicPath(t.slug))).toBe(true);
      expect(isPlatformPublicPath(topicPath(t.slug))).toBe(true);
    });
  });

  it('mêmes interdits que la vitrine', () => {
    expect(text).not.toMatch(/—|révolutionn|innovant|en quelques clics|tout-en-un|booste|incontournable/i);
    expect(text).not.toMatch(/\bADOC\b|\bTen.?Up\b|\bemil\b|aucune commission|(?<!-)\bje\b|Hébergé en France/i);
  });

  // La caisse n'est pas certifiée : la page ne se vend pas comme un logiciel de caisse, et le dit.
  it('ne présente pas la caisse comme certifiée', () => {
    expect(TOPIC_PAGES.map((t) => t.seoTitle + t.description).join()).not.toMatch(/\bcaisse/i);
    const q = topicBySlug('gestion-abonnements')!.questions.find((x) => /NF525/.test(x.question));
    expect(q?.answer).toMatch(/^Non/);
  });
});
