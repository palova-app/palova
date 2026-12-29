# SQL appliqué à la main (base de dev)

Ce dossier garde la trace du SQL additif appliqué **manuellement** sur la base de
développement, qui a une dérive connue vis-à-vis des migrations Prisma (cf. CLAUDE.md,
« Migrations en DEV » : jamais `prisma migrate dev`, qui veut un reset destructif).

⚠️ **Ne jamais placer ce dossier sous `prisma/migrations/`.** Prisma compte *tout*
sous-dossier de `migrations/` comme une migration : un dossier sans `migration.sql` fait
échouer `prisma migrate deploy` avec `P3015`, et le backend de production ne démarre plus.
C'est arrivé le 2026-07-29 avec le SQL de la personnalisation club, et ça a bloqué tous les
déploiements jusqu'au 30/07.

**Tout SQL déposé ici doit avoir sa contrepartie en migration régulière** sous
`prisma/migrations/<timestamp>_<nom>/migration.sql`, sinon la production n'aura jamais les
colonnes : le code y arrive par le déploiement, le schéma non.
