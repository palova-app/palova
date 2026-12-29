# Indicateurs de l’espace club

- Le prix affiché est celui d’une période facturée (`periodMonths`), distinct de l’engagement.
- L’équivalent mensuel additionne les prix figés des abonnements `ACTIVE` non expirés, divisés par leur durée figée. Une résiliation déjà effective (`cancelAt`) est exclue, même avant le passage du job. Chaque contribution est arrondie au centime. Ce montant n’est pas un encaissement.
- Le tableau de bord utilise `dailySummary.collected` : toutes les entrées d’argent du jour, remboursements déduits. Carnets, porte-monnaie et couvertures d’abonnement sont présentés séparément. La comparaison à J−7 utilise le même montant.
- Les dates du tableau de bord, du planning et des caisses suivent le fuseau du club. Le tableau de bord change de jour après minuit ou au retour sur l’onglet.

## Champs API ajoutés (compatibles avec les clients existants)

- `SubscriptionService.overview().plans[]` : `periodMonths` et `monthlyRevenueCents` (centimes, calcul serveur selon les abonnements du plan).
- `SubscriptionService.overview().subscribers[]` : `periodMonths` (durée figée du membre).
- `ClubService.listMembers()[].subscription` : `periodMonths` et `monthlyRevenueCents`. Ce dernier additionne **tous** les abonnements actifs du membre, même si la ligne présente une seule offre. Les abonnements `PAST_DUE` gardent leurs droits existants mais ne contribuent pas au montant.
- Un ancien serveur sans agrégat mensuel ne produit pas un faux zéro dans l’interface : le montant est omis ou remplacé par « — ».

Aucune migration de données ni modification des paiements ou des envois d’emails.

## Vérification locale du 17 octobre 2026

- Tests ciblés réussis : abonnements, membres, comptabilité, indicateurs, caisse, tableau de bord, navigation, offres et changement de jour.
- TypeScript vérifié sans erreur côté frontend et backend.
- Navigateur : 320, 390, 768 et 1 440 px ; absence de débordement horizontal, largeur du contenu conservée avec le menu ouvert, parcours Tab, Échap, clic extérieur et fermeture après navigation. Thèmes clair et sombre inspectés.
- Contrôle en lecture seule sur le serveur local habituel : agrégats de six offres et de dix membres abonnés comparés aux périodes figées et aux résiliations effectives.
- Lint comparé à la version Git : aucune erreur supplémentaire sur les fichiers contrôlés ; les erreurs préexistantes restent présentes dans plusieurs écrans.
- Aperçu local rechargé ; aucune mise en production. `EMAIL_BROADCAST_ENABLED` reste à `false`.
