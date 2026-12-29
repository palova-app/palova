import { readFileSync } from 'fs';
import { join } from 'path';

// La CSP vit dans le Caddyfile, loin du code qui en dépend : un service appelé par le navigateur
// mais absent d'ici échoue EN SILENCE en production (les rapports d'erreur, jusqu'au 2026-12-28).
const csp = /Content-Security-Policy "([^"]+)"/.exec(readFileSync(join(__dirname, '../../Caddyfile'), 'utf8'))![1];
const directive = (name: string) => csp.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === name)!.slice(1);

it.each(['https://api.stripe.com', 'https://*.google-analytics.com', 'https://app.glitchtip.com'])(
  'le navigateur peut joindre %s', (host) => expect(directive('connect-src')).toContain(host),
);

it.each(['https://js.stripe.com', 'https://www.googletagmanager.com'])(
  'le navigateur peut charger le script de %s', (host) => expect(directive('script-src')).toContain(host),
);
