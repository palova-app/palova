import { existsSync } from 'fs';
import { join } from 'path';
import * as T from '@/lib/club/twoWays';
import { isOpenToEveryone } from '@/lib/access/openPaths';
import { TOPIC_PAGES, topicPath } from '@/lib/club/topicPages';

const text = JSON.stringify(T);

describe('les deux façons d’utiliser Palova', () => {
  it('page ouverte à tous, sans collision avec une page par besoin', () => {
    expect(isOpenToEveryone(T.TWO_WAYS_PATH)).toBe(true);
    expect(TOPIC_PAGES.map((t) => topicPath(t.slug))).not.toContain(T.TWO_WAYS_PATH);
  });

  it('« Avec nous » vient en premier, et « Chez vous » dit qu’il est nouveau', () => {
    expect(T.WAYS.map((w) => w.id)).toEqual(['avec-nous', 'chez-vous']);
    expect(T.SELF.status).toMatch(/nouvelle.*aucun club/);
  });

  it('le guide annoncé existe dans le dépôt', () => {
    const path = T.INSTALL_GUIDE_URL.split('/blob/main/')[1];
    expect(existsSync(join(__dirname, '../../../..', path))).toBe(true);
  });

  it('mêmes interdits que la vitrine', () => {
    expect(text).not.toMatch(/—|révolutionn|innovant|en quelques clics|tout-en-un|booste|incontournable/i);
    expect(text).not.toMatch(/\bADOC\b|\bTen.?Up\b|\bemil\b|aucune commission|(?<!-)\bje\b|Hébergé en France/i);
  });

  it('titre et description tiennent dans un résultat de recherche', () => {
    expect(T.TWO_WAYS_PAGE.seoTitle.length).toBeLessThanOrEqual(65);
    expect(T.TWO_WAYS_PAGE.description.length).toBeLessThanOrEqual(170);
  });
});
