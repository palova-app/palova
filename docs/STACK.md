# Les choix techniques de Palova

Un site (Next.js) parle à une API (Express), qui s'appuie sur PostgreSQL et Redis. Pour une explication
sans vocabulaire technique : [Comprendre Palova sans être développeur](comprendre-la-stack.md).

```
navigateur ──▶ Caddy (HTTPS) ──▶ site Next.js (3000)
                     └─────────▶ API Express (3001) ──▶ PostgreSQL (données)
                                                   └──▶ Redis (verrous, caches)
```

Les versions exactes sont dans `backend/package.json` et `frontend/package.json`.

## L'API (`backend/`)

| Besoin | Choix | Pourquoi |
|---|---|---|
| Serveur | Node.js 22.12+, Express 5, TypeScript | même langage que le site |
| Base | PostgreSQL 16, Prisma 7 | transactions strictes ; l'adaptateur `PrismaPg` est obligatoire en Prisma 7 |
| Verrous, caches | Redis 7 (ioredis) | bloque un créneau pendant le paiement, relie plusieurs serveurs entre eux |
| Temps réel | Server-Sent Events | suffit pour prévenir les pages ouvertes, plus simple que des WebSockets |
| Tâches planifiées | node-cron, avec un verrou Redis | une seule exécution même avec plusieurs serveurs |
| Paiement | Stripe Connect | l'argent va directement au club |
| Mails | n'importe quel service SMTP (nodemailer) | pas de dépendance à un fournisseur |
| Images | sharp | redimensionne et retire les données cachées des photos |

Le détail : [README de l'API](../backend/README.md).

## Le site (`frontend/`)

| Besoin | Choix | Pourquoi |
|---|---|---|
| Pages | Next.js 16 (App Router), React 19 | pages rapides et lisibles par les moteurs de recherche |
| Styles | Tailwind CSS 4, plus un thème maison (`lib/theme/`) | mode jour et nuit, couleurs propres à chaque club |
| Application installable | `public/sw.js`, écrit à la main | `next-pwa` ne marche pas avec le moteur de construction de Next 16 |
| Éditeur de texte | Tiptap | mails et annonces des clubs |

À savoir avec Next.js 16 : `params` est une promesse dans les pages serveur, et `middleware.ts` s'appelle `proxy.ts`.

## Tests

Jest des deux côtés, avec base et Redis simulés ; une série sur une vraie base pour les réservations
simultanées ; cinq parcours Playwright dans un vrai navigateur ([`e2e/`](../e2e/README.md)).

## Où l'héberger

Une seule petite machine suffit : c'est ce que fait le [guide d'installation](INSTALLER.md), avec cinq
conteneurs (Caddy, site, API, PostgreSQL, Redis).

Pour tout autre hébergement, l'API a besoin d'un serveur **allumé en permanence** : les connexions en
temps réel et les tâches planifiées ne survivent pas à un hébergement qui s'endort entre deux visites.
