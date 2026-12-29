# Contrat de l’intégration caisse

Les routes existantes d’encaissement et de vente restent compatibles. Les trois
présentations sont activées séparément par club, côté serveur, et désactivées par
défaut. Les protections de concurrence et l’historique restent actifs quel que
soit l’état des présentations.

## Sessions

Base : `/api/clubs/:clubId/admin`, authentification et appartenance au club
requises. Lecture, ouverture et clôture : STAFF ou supérieur. Réouverture : ADMIN
ou OWNER. Les dates sont des dates civiles `YYYY-MM-DD` dans le fuseau du club.
Les montants des requêtes sont des entiers en centimes, positifs ou nuls.

- `GET /cash-session?date=...` conserve ses champs. Ajouts : `version`,
  `snapshotComplete`, `liveCashInCents`, `liveCashOutCents`, `reopenedByUserId`.
  Une clôture récente restitue tous les montants figés ensemble. Pour une ancienne
  clôture, les flux historiques inconnus valent `null` et `snapshotComplete` vaut
  `false` ; aucun flux historique n’est reconstruit.
  Les montants attendu/compté/écart absents d'une ancienne signature valent
  également `null`, y compris dans `GET /cash-sessions?from=...&to=...`.
- `POST /cash-session/open`, `/close`, `/reopen` acceptent un `expectedVersion`
  facultatif. Une version périmée retourne HTTP 409 `CASH_SESSION_CHANGED`.
  Les anciennes requêtes sans version restent acceptées avec contrôle
  transactionnel de l’état. La réouverture accepte une `note` facultative et
  enregistre l’auteur authentifié.
- `GET /cash-session/history?date=...&cursor=...&limit=20` retourne
  `{ items, nextCursor }`, trié par identifiant décroissant. Limite 1 à 100.
  Chaque événement CLOSE/REOPEN contient l’opérateur, la date, la note et les
  montants de la clôture concernée ; les anciens détails absents sont explicites.
  Le curseur est opaque, vérifié dans le club et la journée demandés.

Les écritures et leur événement sont atomiques. Les événements ne sont ni
modifiés ni supprimés par les opérations applicatives. Un écart ne bloque pas
la clôture ; une journée non ouverte ou close ne bloque pas les encaissements.

## Tickets CE

`GET /caisse/vouchers` conserve sa réponse historique (tableau).
`GET /caisse/vouchers/page?status=PENDING_REIMBURSEMENT&cursor=...&limit=20`
ajoute une lecture bornée `{ items, nextCursor }`, sous les mêmes droits STAFF.
La limite est comprise entre 1 et 100 (20 par défaut). Les statuts admis sont
`PENDING_REIMBURSEMENT` et `REIMBURSED` ; omission = tous les tickets CE.
Ordre : `createdAt DESC, id DESC`. Le curseur est un identifiant du même club,
de méthode VOUCHER. Il reste utilisable si son statut change entre deux pages.
Un curseur inconnu ou étranger, ou une limite invalide, retourne HTTP 400
`VALIDATION_ERROR`. La route historique conserve son tableau non paginé.

Les écrans relisent les données après une écriture. Une erreur de lecture ne doit
pas annoncer un échec de paiement déjà confirmé ; une réponse ancienne ne doit
pas remplacer une autre journée sélectionnée.

## Ventes et configuration

Les ventes de carnets et d'abonnements acceptent aussi `CHEQUE` et `CLUB`.
Pour `OTHER`, une `note` facultative conserve le nom du moyen personnalisé
(texte nettoyé, 200 caractères maximum). Sans note, le libellé de vente existant
est conservé. Les routes de paiement de réservation sont inchangées.

La liste des plans ajoute `counterSellable`, calculé par les règles existantes
de vente au comptoir. `priceNow` reste le prix calculé côté serveur aujourd'hui,
prorata inclus. L'interface n'ajoute pas les couvertures ou consommations
prépayées aux moyens permettant d'acheter une offre.

`GET /api/clubs/:slug` ajoute `cashUi: { common, sales, day }`. Ces booléens
proviennent uniquement de `PALOVA_CASH_UI` côté serveur. Ils ne donnent aucun
droit métier et ne sont pas modifiables par les formulaires du club.
Voir le [guide de retour arrière](caisse-integration-rollback.md).
