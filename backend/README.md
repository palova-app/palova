# Palova — API

Le serveur de Palova : réservations, parties, tournois, paiements, caisse, messagerie.
Node.js 22.12+, Express 5, TypeScript, Prisma 7 (PostgreSQL), Redis. L'interface est dans [`../frontend`](../frontend/README.md).

## Démarrer

```bash
# 1. À la racine du projet : PostgreSQL et Redis
docker compose up -d

# 2. Ici, dans backend/
cp .env.example .env              # prêt à l'emploi avec les conteneurs ci-dessus
npm install
npx prisma migrate deploy         # crée les tables, sans rien effacer
npx prisma generate               # génère le client Prisma
npm run db:seed                   # facultatif : un club de démonstration
npm run dev                       # http://localhost:3001
```

Vérifier : `curl http://localhost:3001/health` répond `{"status":"ok"}` si la base et Redis répondent.
Compte de démonstration : `test@palova.fr` / `password123`. Les autres : [comptes de test](../docs/COMPTES-TEST.md).

> ⚠️ `npm run db:migrate` lance `prisma migrate dev`, qui peut proposer de **vider la base**. Refuser sur
> une base à conserver : pour appliquer les migrations existantes, c'est `npx prisma migrate deploy`.

## Réglages

`.env.example` contient le minimum pour développer. Les autres réglages (mails, Stripe, notifications…)
sont facultatifs et expliqués un par un dans [`../.env.prod.example`](../.env.prod.example).

## Où trouver quoi

| Dossier | Contenu |
|---|---|
| `src/app.ts` | le point d'entrée : toutes les adresses de l'API y sont branchées |
| `src/routes/` | les adresses, par domaine. `clubs/` : côté joueur ; `admin/` : côté gérant |
| `src/services/` | les règles métier, par domaine |
| `src/jobs/` | les tâches planifiées (rappels, nettoyage…) |
| `src/middleware/` | connexion, droits, limites d'appels |
| `src/email/` | les mails et leur envoi |
| `prisma/schema.prisma` | le modèle de données, commenté |
| `prisma/migrations/` | l'historique de la base |

## Les adresses principales

| Préfixe | Sert à | Accès |
|---|---|---|
| `/api/auth` | inscription, connexion, mot de passe | public |
| `/api/clubs/:slug/…` | le club vu par un joueur : disponibilités, parties, offres | selon la page |
| `/api/clubs/:clubId/admin/…` | la gestion du club | équipe du club |
| `/api/reservations` | bloquer, confirmer, annuler, gérer les joueurs | connecté |
| `/api/open-matches`, `/api/matches`, `/api/tournaments`, `/api/events`, `/api/lessons` | jouer | selon l'adresse |
| `/api/me`, `/api/conversations` | compte, notifications, messages | connecté |
| `/api/platform` | l'administration de la plateforme | super-admin |
| `/api/stripe/webhooks` | les retours de Stripe | signature Stripe |

Détails écrits à part : [caisse](../docs/caisse-integration-api.md), [recherche au comptoir et suivi d'équipe](../docs/api/club-operations.md).

**Connexion.** La session est un jeton JWT de 7 jours, porté par un cookie que la page ne peut pas lire.
**Droits.** Un utilisateur a un rôle par club : `OWNER`, `ADMIN` ou `STAFF` (`requireClubMember`). Le
super-admin est à part (`requireSuperAdmin`).
**Erreurs.** La réponse est `{ "error": "<CODE>" }`. Tout nouveau code doit avoir son statut dans `src/errors/`.

## Réserver sans double réservation

1. `POST /api/reservations/hold` bloque le créneau **5 minutes** : un verrou Redis couvre tout l'intervalle.
2. `POST /api/reservations/:id/confirm` confirme dans une transaction PostgreSQL *Serializable*, qui
   revérifie les conflits. C'est elle qui garantit le résultat, même si un verrou Redis manquait.
3. Chaque minute, une tâche libère les blocages expirés.

Les pages ouvertes se mettent à jour seules par `GET /api/clubs/:slug/availability/stream` (SSE) :
`slot_held`, `slot_confirmed`, `slot_released`.

## Tests

```bash
npm test                          # Prisma et Redis simulés, aucune base nécessaire
npm run test:integration          # sur une vraie base, dont le nom finit par _ci, _test ou _int
npx tsc --noEmit                  # vérifie les types
```

Sous Linux, si `npm test` ne rend pas la main à la fin : `npm test -- --forceExit`.

## Pièges connus

- **Prisma 7 veut un adaptateur** : jamais `new PrismaClient()` seul, toujours avec `PrismaPg` (voir `src/db/prisma.ts`).
- **Dates** : colonnes en `TIMESTAMPTZ`, calculs avec Luxon dans le fuseau du club, jamais un décalage fixe.
- **Tests simulés** : le vrai SQL n'y est jamais exécuté. Une requête écrite à la main se vérifie sur une vraie base.

Les règles complètes sont dans [`../CLAUDE.md`](../CLAUDE.md) et, par domaine, dans `../docs/fonctionnalites/`.
