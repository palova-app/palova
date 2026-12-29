# Parcours navigateur Palova

Cinq parcours Chromium : connexion, réserver au club puis annuler, rejoindre une partie, encaisser, visite anonyme.
Chaque contexte se connecte par l’écran ; aucune API applicative n’est simulée.
La garde console/5xx s’applique automatiquement, y compris au second joueur.

## Exécution locale

Dans `e2e/` :

```powershell
npm ci
npx playwright install chromium
$env:E2E_BASE_URL='http://e2e.localhost:3000'
$env:E2E_PASSWORD='<mot de passe des comptes E2E>'
npm test
```

Le club est préparé avec `backend/scripts/e2eReset.ts` (garde explicite `E2E_RESET_ALLOWED=1`).
Le parcours rejoindre consomme une place et la caisse solde une réservation : remettre à zéro avant un nouveau passage complet.

### Recette mobile et pannes partielles

Après une nouvelle remise à zéro du club E2E, `npx playwright test --config=mobile.config.ts`
rejoue les cinq parcours essentiels dans Chromium avec écran 390 × 844 et interactions tactiles.
Deux contrôles supplémentaires provoquent uniquement une réponse 503 de la liste des cours,
puis vérifient la reprise, l'absence de faux état vide et le maintien des réservations visibles.
Les autres appels utilisent le vrai backend de préproduction. Les rapports mobiles sont séparés.
La CI effectue ce passage après les parcours habituels, avec une remise à zéro entre les deux.

## Recette de préproduction depuis le poste

À la racine du dépôt :

```powershell
$env:E2E_SSH_KEY='<chemin de la clé SSH de préproduction>'
node e2e/scripts/preprod.mjs --prepare --test
```

L’outil cible uniquement la VM de préproduction et vérifie son domaine dans le conteneur.
Il prépare le club caché `e2e`, les deux variables E2E dans `.env.preprod`, et les scripts du conteneur actuel.
Il ne redémarre aucun service. Le compose versionné transmettra les variables au prochain déploiement.
Le mot de passe est généré sur la VM, puis transmis au navigateur en mémoire ; aucun secret n’est versionné.
`--test` seul rejoue les parcours sans remise à zéro.
Les rapports de ce passage vont dans `test-results-preprod/`.

## CI et déploiement

- `Configuration des parcours` : types, découverte des cinq tests, tests du blocage et syntaxe des scripts.
- `Parcours navigateur` : après déploiement préprod, vérifie le commit servi, remet le club à zéro, puis joue les cinq parcours.
- Image Playwright et dépendance sont épinglées à la même version.
- Rapports conservés 14 jours, même en cas de réussite avec une nouvelle tentative.
- `deploy/check-e2e.sh` autorise seulement le dernier check GitHub Actions réussi du commit exact.
  Un check absent, ignoré, annulé, en attente, d’une autre application ou d’un autre commit est refusé.
- Le jeton GitHub en lecture seule doit être posé sur la VM de production avant activation de ce blocage.

## Paiements

Le parcours de caisse attend les quatre réponses serveur avant de recharger et de vérifier le solde persistant.
L’état optimiste de l’interface ne suffit pas à prouver un encaissement.

Audit des remboursements sur PostgreSQL local réel, prestataire simulé, depuis `backend/` :

```powershell
$env:FINANCIAL_AUDIT_ALLOWED='1'
node -r ts-node/register scripts/auditRefundPostgres.ts
```

Le script crée un club temporaire, vérifie huit scénarios et supprime uniquement ses propres données.
Le tunnel carte Stripe, le refus de carte et le 3-D Secure font partie de la recette de paiement suivante.

## Sessions HttpOnly

Audit Chromium local séparé : [instructions et périmètre](session-tests/README.md).
Les comptes privilégiés de cet audit ne sont jamais préparés par le job de préproduction.
