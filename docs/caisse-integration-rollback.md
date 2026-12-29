# Caisse — activation locale et retour aux anciennes interfaces

Les trois présentations sont désactivées par défaut. Cette livraison ne change
aucune configuration de production. Les corrections de concurrence, de
chargement et l'historique restent actifs même avec les trois options désactivées.

## Préparer une validation locale

1. Utiliser une base locale de test. La migration additive de cette fonctionnalité
   est `backend/prisma/migrations/20261018160000_cash_session_history/migration.sql`.
   Elle ajoute les instantanés, la version, l'auteur de réouverture et les événements
   immuables. Elle ne supprime aucune donnée. Les anciennes signatures sont reprises
   avec leurs seules valeurs connues et `snapshotComplete: false`.
2. Appliquer la migration avant de démarrer le nouveau backend, puis générer le
   client Prisma (`npx prisma generate`, dans `backend`). Le dépôt comporte d'autres
   migrations locales : isoler et relire le lot à livrer avant toute commande
   `prisma migrate deploy`. Ne pas appliquer automatiquement toutes les migrations
   présentes sur une base existante pour cette validation.
3. Pour reproduire le test de concurrence sans modifier la base courante : depuis
   `backend`, lancer `node -r ts-node/register scripts/verifyCashSessionLocal.cjs`.
   Le script exige un hôte PostgreSQL local, crée une nouvelle base
   `palova_cash_verify_<timestamp>`, y crée un schéma minimal et des données fictives,
   applique seulement cette migration et garde la base après vérification.
   Ce schéma minimal sert aux tests du service de caisse, pas au démarrage de toute
   l'application.

## Activer par club

Pour la revue locale habituelle sur la base fictive `palova`, le lanceur
`backend/scripts/serveCashReviewLocal.cjs` active les trois options uniquement pour
`demo` et `padel-arena-paris`, et neutralise les envois externes et Stripe.
Depuis `backend`, préparer une fois le schéma, puis enregistrer la migration :

```powershell
node -r ts-node/register/transpile-only scripts/serveCashReviewLocal.cjs --prepare
npx prisma migrate resolve --applied 20261018160000_cash_session_history
```

Après arrêt du backend local déjà présent sur le port 3001, démarrer :

```powershell
node -r ts-node/register/transpile-only scripts/serveCashReviewLocal.cjs
```

Recharger complètement le club dans le navigateur (`Ctrl+F5`). Ce lanceur fixe les
options dans son propre processus ; pour revoir les anciens écrans, le redémarrer
avec `--legacy`. La migration et les paiements sont conservés. Le lanceur refuse
toute base autre que `palova` sur `localhost` ou `127.0.0.1`.

Pour les autres environnements, la configuration normale est la suivante.

Dans l'environnement du processus backend, `PALOVA_CASH_UI` contient un objet JSON
indexé par **identifiant interne de club**, pas par slug. Exemple PowerShell,
à adapter à un club de test :

```powershell
$env:PALOVA_CASH_UI = '{"club-test-id":{"common":true,"sales":true,"day":true}}'
Set-Location C:\ProjetsIA\05_PERSO\RESERVE\palova\backend
npm run dev
```

La même valeur peut être enregistrée dans le `.env` local du backend, non versionné :

```dotenv
PALOVA_CASH_UI={"club-test-id":{"common":true,"sales":true,"day":true}}
```

Une variable d'environnement du processus prend priorité sur `.env` : modifier
la source effectivement utilisée. Redémarrer le processus backend concerné après
changement, puis recharger complètement le navigateur. Dans l'onglet Réseau,
vérifier la réponse `GET /api/clubs/<slug>` et son champ `cashUi`.
Absence de variable, de club, de propriété, JSON invalide ou valeur autre que le
booléen littéral `true` : option désactivée.

| Option | Présentation activée | Présentation après désactivation |
| --- | --- | --- |
| `common` | Cartes joueurs et reçu/couvert/reste dans le planning et Encaissement | Ancienne présentation du même composant dans les deux entrées |
| `sales` | Catalogue sur `/admin/ventes` | Écran historique « Ventes & journée » à cette adresse |
| `day` | Indicateurs, journal et clôture sur `/admin/journee` et `/admin/caisse` | Écran historique « Ventes & journée » à ces adresses |

La navigation Encaisser/Vendre/Journée s'affiche tant qu'au moins une option est
active. Dans ce cas, le menu latéral présente une seule entrée « Caisse », active
sur les pages Encaisser, Vendre, Journée et Tickets CE. Les trois options désactivées
rétablissent aussi l'entrée historique « Ventes & journée » du menu latéral.
Les accès existants restent valides. Les liens préremplis
`/admin/caisse?buyer=...&offer=...` rejoignent la vente lorsque la nouvelle journée
est activée. Les tickets CE utilisent la page paginée tant que `sales` ou `day`
est actif ; lorsque les deux sont désactivés, leur accès retourne l'écran historique.

## Procédure exacte de désactivation

1. Conserver les autres entrées du JSON et passer à `false` la seule option à
   retirer pour le club concerné. Exemple, retirer seulement la nouvelle journée :

   ```dotenv
   PALOVA_CASH_UI={"club-test-id":{"common":true,"sales":true,"day":false}}
   ```

2. Pour retirer les trois présentations de ce club :

   ```dotenv
   PALOVA_CASH_UI={"club-test-id":{"common":false,"sales":false,"day":false}}
   ```

3. Redémarrer uniquement le backend utilisant cette configuration et recharger
   complètement les onglets du club. Confirmer les booléens dans la réponse du club.
4. Vérifier planning, Encaissement, Ventes et Journée avec les opérations fictives
   déjà faites : paiements, reçus, annulations et montants signés doivent toujours
   être présents. L'historique des clôtures reste accessible dans le panneau de caisse.

Ce retour arrière ne nécessite ni migration inverse, ni suppression de paiement,
ni restauration de base, ni retour à l'ancien backend. Conserver la migration et
le service fiabilisé. Ne pas supprimer `cash_session_events` ni son déclencheur
de protection. Le retour arrière des trois présentations après des opérations
fictives est vérifié par `e2e/verify-cash-integration.cjs`.

Une configuration `{}` désactive les présentations pour **tous** les clubs ;
pour une intervention ciblée, modifier uniquement l'entrée du club concerné.

## Transmission en conteneur

Les fichiers Compose de préproduction et de production transmettent
`PALOVA_CASH_UI` depuis leur fichier d’environnement au backend. Une valeur vide
conserve les présentations historiques. Après une modification du fichier
`.env.preprod` ou `.env.prod`, recréer le conteneur backend avec le Compose
correspondant pour qu’il reçoive la nouvelle valeur ; un simple redémarrage du
conteneur existant ne recharge pas son environnement.
