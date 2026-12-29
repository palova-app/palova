# Recherche au comptoir et suivi d’équipe

Contrat du 21 octobre 2026. Préfixe `/api/clubs/:clubId/admin`, session authentifiée et rôle STAFF, ADMIN ou OWNER du club requis sur chaque route. Aucune mutation de paiement ni aucun envoi de message.

## Recherche

`GET /counter-search?q=...` : 2 à 100 caractères, espaces rognés. Recherche insensible à la casse et aux accents, par nom/prénom dans les deux ordres, téléphone (espaces et ponctuation ignorés), numéro d’adhérent, titre ou identifiant de réservation. Les caractères SQL de recherche sont littéraux.

Réponse : `{ members, reservations, moreMembers, moreReservations, timezone }`. Au plus 8 membres et 12 réservations du club. Les réservations en cours/à venir précèdent les passées (les plus récentes d’abord). Les comptes supprimés et techniques sont exclus. Le lien vers la caisse donne accès aux montants et aux gestes existants. La lecture n’effectue aucune opération financière.

## Suivi « À traiter »

`GET /tasks?view=active|done&assignee=all|mine&page=0` : 50 éléments par page, échéance croissante (sans échéance à la fin), puis création et identifiant. Réponse `{ items, total, page, pageSize, viewerId, team }`. `viewerId` est l’utilisateur authentifié. L’équipe ne contient que le staff actuel du club.

`POST /tasks` : `{ title, note?, assigneeId?, dueDate?, status? }`. Création 201. Titre 1–160 caractères ; consigne au plus 4 000 ; responsable nul ou utilisateur actuellement staff du club ; échéance nulle ou date civile valide `YYYY-MM-DD`, interprétée dans le fuseau du club ; statut `TODO` (défaut), `DOING`, `DONE`, `DEFERRED`. Un report impose une échéance.

`PATCH /tasks/:id` : mêmes champs facultatifs, avec `version` entier positif obligatoire. Au moins un champ modifié requis. Réponse 200 avec la tâche actualisée. Version incrémentée à chaque modification ; deux collègues ne peuvent pas écraser silencieusement leurs saisies. Retour 409 `TASK_CHANGED` si la version est périmée, 404 `TASK_NOT_FOUND` pour une tâche absente ou d’un autre club, 400 `VALIDATION_ERROR` pour un corps invalide, 400 `TASK_ASSIGNEE_INVALID` si le responsable n’est pas staff du club.

Une tâche expose ses dates de création/modification/fin, son responsable et le dernier auteur. Le passage à « Terminé » conserve la tâche dans l’historique ; elle peut être rouverte. Les alertes automatiques du tableau de bord conservent leurs règles métier : terminer une consigne n’encaisse pas une réservation et ne clôture pas un signalement. Toute panne de lecture reste visible avec un bouton de nouvelle tentative.

Les tests de routes vérifient les droits et les statuts HTTP ; les tests sur PostgreSQL vérifient le cloisonnement, la recherche et les écritures concurrentes ; les tests d’interface vérifient les états de chargement, d’erreur et les parcours de saisie.
