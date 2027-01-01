# Palova — Instructions pour Claude

Application de réservation de terrains de padel. Backend API séparé du frontend Next.js.

> **Ce fichier est court exprès** : démarrage, contraintes techniques, invariants transverses. Ce que fait chaque fonctionnalité, ses décisions et ses pièges (les ⚠️) vivent dans [`docs/fonctionnalites/`](docs/fonctionnalites/), un fichier par domaine — **le lire avant de toucher au domaine**. L'historique complet (rationale, tests) reste dans des notes internes, non publiées. **Une nouvelle fonctionnalité s'écrit dans le fichier de son domaine, pas ici** ; ce fichier ne grossit que pour un piège qui traverse tout le code.

## Démarrage

```bash
# 1. Démarrer PostgreSQL + Redis (Docker)
docker compose up -d

# 2. Backend (dans un terminal, dossier backend/)
npm run dev
# → http://localhost:3001

# 3. Frontend (dans un autre terminal, dossier frontend/)
npm run dev
# → http://localhost:3000
```

## Contraintes techniques critiques

### Prisma 7 — driver adapter obligatoire
```typescript
// TOUJOURS faire ça, jamais new PrismaClient() seul
import { PrismaPg } from '@prisma/adapter-pg';
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });
```
S'applique à `src/db/prisma.ts` ET `prisma/seed.ts`. Sans `--schema`, la config vient de `prisma.config.ts`.

### Next.js 16 — breaking changes
- **Turbopack** est le bundler par défaut (pas Webpack)
- **`params` dans les server pages** = Promise → toujours `await params`
- **`middleware.ts`** renommé en `proxy.ts`
- **`next lint`** supprimé — utiliser ESLint directement

### PWA : pas de next-pwa
`next-pwa` est incompatible avec Turbopack et n'est plus installé. La PWA repose sur un `frontend/public/sw.js` écrit à la main.

### Migrations en DEV
La base dev a une dérive connue vs les migrations Prisma. Ne JAMAIS `prisma migrate dev` (veut un reset destructif) : appliquer le SQL additif à la main via `prisma db execute` (ou `db push` seulement si aucune dérive n'est en jeu). En prod : `prisma migrate deploy`. ⚠️ `db execute` **refuse `--schema`** depuis Prisma 7 : il lit la base depuis `prisma.config.ts`.

### Horaires d'ouverture — DEUX grilles jumelles
`services/reservation/openingHours.ts` (pur, aucun I/O) est la **seule** autorité sur « ce terrain est-il ouvert à cet instant ». Horaires par jour de semaine en JSON (`Club.weeklyHours` = défaut, `Resource.weeklyHours` = exception, `null` = j'hérite), clé = weekday Luxon 1=lundi..7=dimanche, **même convention que `offPeakHours`**. Heures en `HH:mm`, « 24:00 » = minuit suivant.
⚠️ **Ses DEUX consommateurs doivent rester d'accord** : `buildSlotsForHours` (availability.service, LECTURE — ce qui s'affiche) et `slotGridError` (slotGrid, ÉCRITURE — ce que `holdSlot` accepte). Toucher l'un sans l'autre rend soit un créneau affiché non réservable, soit **un créneau invisible réservable par requête forgée**.
⚠️ **Héritage tout ou rien**, jamais une fusion jour par jour : un terrain détaché déclare sa semaine entière ; les jours qu'il omet sont FERMÉS.
⚠️ **Jour absent = fermé** — l'absence est la seule représentation du fermé (pas de jour présent mais vide).
⚠️ Toute écriture d'horaires (club **ou** terrain) doit appeler `invalidateClubAvailability`.
⚠️ `dayBounds` traite « 24:00 » par `plus({ days: 1 })`, **jamais** `plus({ minutes: 1440 })` — un jour de changement d'heure ne fait pas 1440 minutes.
⚠️ `Resource.openHour`/`closeHour` ne sont plus la SOURCE des grilles, mais restent leur **repli** : `resolveWeeklyHours` (le seul point d'entrée des deux consommateurs) retombe dessus quand la semaine résolue est **totalement vide**. Sans ce filet, un environnement migré mais pas encore **rempli** (`backend/src/scripts/backfillWeeklyHours.ts`, one-shot, à jouer sur CHAQUE base) ferme ses sept jours d'un coup — plus un créneau affiché ni réservable, et rien ne l'explique ; idem pour tout club créé depuis (aucun des 2 chemins de création ne pose `weeklyHours`). ⚠️ Le repli ne se déclenche **que** sur la semaine vide : reboucher les trous d'une semaine réglée rouvrirait un jour fermé exprès.
⚠️ Le miroir client `frontend/lib/booking/openingHours.ts` est gardé aligné par un test qui **lit le fichier backend** (`frontend/__tests__/lib/booking/openingHours.test.ts`, modèle `scoreFormat.test.ts`).

## Données de test (déjà seedées)

| Type  | Données |
|-------|---------|
| Club  | id=`club-demo`, slug=`padel-arena-paris`, "Padel Arena Paris", 12 rue du Padel Paris |
| Courts | `court-1` indoor 25€/créneau, `court-2` indoor 25€/créneau, `court-3` outdoor 20€/créneau |
| User  | `test@palova.fr` / `password123` (abonné padel toutes-heures) ; `owner@`/`admin@`/`staff@`/`joueur@palova.fr` (password123) pour tester les rôles ; `super@palova.fr` (super-admin, mdp via `SUPERADMIN_PASSWORD`) |

## Invariants transverses — à connaître par cœur

Version courte. Le détail (raisons, dates, cas vécus) est dans [`docs/fonctionnalites/logique-metier.md`](docs/fonctionnalites/logique-metier.md) et dans le fichier du domaine concerné.

- **Zéro double-réservation** : verrou Redis par INTERVALLE (`services/reservation/holdLock.ts`, cases de 15 min, script Lua) dès le checkout, puis transaction PostgreSQL Serializable + `SELECT FOR UPDATE` à la confirmation. Jamais reconstruire une clé de verrou à la main.
- **Calculs jumeaux = piège n°1 du projet.** Quand deux codes répondent à la même question, ils doivent rester d'accord, et un test le garde :
  - horaires : `buildSlotsForHours` (lecture) et `slotGridError` (écriture), même pas de grille (`effectiveSlotStep`) ;
  - niveau : `MatchService.finalize` et `rating/recompute.ts` (`replayRatings`) — même ordre (`playedAt`), même périmètre (`CONFIRMED` + `competitive` + `ratingsAppliedAt`) ;
  - miroirs front/back (`frontend/lib/*` qui recopie `backend/src/...`) : gardés par un test qui LIT le fichier backend. Toucher l'un = toucher l'autre dans le même commit.
- **Caches à invalider à chaque écriture** : `invalidateClubAvailability(clubId)` pour tout ce qui change une disponibilité (y compris les horaires), `invalidateAuthIdentity(userId)` pour toute écriture qui révoque (tokenVersion, suppression).
- **Bus Redis inter-instances** (`src/redis/bus.ts`) : best-effort, jamais bloquant ; un handler du bus ne republie jamais (`broadcastX` publie, `broadcastXLocal` diffuse seulement). Tâches planifiées : `cronOnce`, jamais `cron.schedule`.
- **Argent** : la somme des parts = le prix total (`matchShares.ts`, `nominalShareCents` seule source du prix d'une place) ; le front ne divise jamais un prix ; un automatisme ne défait jamais un geste manuel au comptoir ; l'argent suit la place, l'avantage (abonnement, carnet) suit la personne.
- **Aucun score n'entre sans `validateMatchSets`** ; `updateRating` lève `RATING_NOT_FINITE`.
- **Erreurs** : tout code d'erreur levé par un service doit avoir son statut dans la table `ERROR_STATUS` du routeur, sinon l'utilisateur lit « Erreur interne du serveur ».
- **Emails** : tout passe par `sendMail` ; les domaines de démo et d'invités sont bloqués au transport (`isUndeliverable`), jamais dans le job.
- **Cookies de session** : toujours via `TOKEN_COOKIE` / `CLUB_ID_COOKIE` / `INVITE_COOKIE` (`lib/access/roots.ts`), jamais la chaîne `'token'` en dur.
- **Retirer un bouton** peut laisser une surface vivante mais inatteignable : une garde de montage par porte.

Les bugs déjà rencontrés et leurs signatures : [`docs/fonctionnalites/bugs-resolus.md`](docs/fonctionnalites/bugs-resolus.md).

## Commandes utiles

```bash
# Backend
npm run db:migrate   # appliquer les migrations Prisma
npm run db:seed      # remettre les données de test
npm test             # tests Jest

# Frontend
npm test             # tests React Testing Library

# Vérifier que ça tourne
curl http://localhost:3001/health
```

## Fonctionnalités livrées — un fichier par domaine

| Domaine | Fichier |
|---|---|
| Tournois, juge-arbitre, tableaux TMC, events, groupes de chat | [`tournois-events.md`](docs/fonctionnalites/tournois-events.md) |
| Club-house, vitrine, publication du site, personnalisation | [`club-house-vitrine.md`](docs/fonctionnalites/club-house-vitrine.md) |
| Réserver, parties ouvertes, alertes, simple/double, golf | [`reserver.md`](docs/fonctionnalites/reserver.md) |
| Mon agenda, Parties, Mon Palova, classement, niveaux | [`agenda-parties-mon-palova.md`](docs/fonctionnalites/agenda-parties-mon-palova.md) |
| Caisse, comptabilité, abonnements, cartes, partage par place | [`caisse-paiements.md`](docs/fonctionnalites/caisse-paiements.md) |
| Comptes, amis, messagerie, boîte de réception, chats | [`comptes-social-messagerie.md`](docs/fonctionnalites/comptes-social-messagerie.md) |
| Back-office club : planning, tableau de bord, réglages, aide | [`admin-club.md`](docs/fonctionnalites/admin-club.md) |
| Super-admin, prospection, démos, légal, classement FFT | [`plateforme.md`](docs/fonctionnalites/plateforme.md) |
| Logique métier clé (détail des invariants), perfs rush de minuit | [`logique-metier.md`](docs/fonctionnalites/logique-metier.md) |
| Bugs connus et résolus | [`bugs-resolus.md`](docs/fonctionnalites/bugs-resolus.md) |

## À implémenter (pas encore fait)

- Gestion admin du club (créneaux, tarifs) au-delà de l'existant
- Tournois & events — blocage **automatique** de terrains. ⚠️ Le geste MANUEL existe depuis le 2026-09-03 (section « Terrains » des deux modales d'épreuve) et le planning pose N terrains d'un coup depuis le 2026-09-13 : ce qui reste, c'est l'automatisme — délibérément écarté, un automatisme qui ferme des courts sans qu'on l'ait demandé. (Les tableaux/scores TMC sont livrés, cf. « Tableaux TMC » ; poules et consolante volontairement hors périmètre.)
- Club-house — cherche-partenaire
- Caisse — consommation de package lors d'un déplacement de résa
- i18n / mondialisation — rien codé, cadrage par brainstorming à faire
