# Parcours navigateur Palova

Cinq parcours Chromium : connexion, réserver au club puis annuler, rejoindre une partie, encaisser, visite anonyme.
Chaque contexte se connecte par l’écran ; aucune API applicative n’est simulée.
La garde console/5xx s’applique automatiquement, y compris au second joueur.

## Exécution locale

Dans `e2e/` :

```bash
npm ci
npx playwright install chromium
export E2E_BASE_URL='http://e2e.localhost:3000'
export E2E_PASSWORD='<mot de passe des comptes E2E>'
npm test
```

Le club est préparé avec `backend/scripts/e2eReset.ts` (garde explicite `E2E_RESET_ALLOWED=1`).
Le parcours rejoindre consomme une place et la caisse solde une réservation : remettre à zéro avant un nouveau passage complet.

### Recette mobile et pannes partielles

Après une nouvelle remise à zéro du club E2E, `npx playwright test --config=mobile.config.ts`
rejoue les cinq parcours essentiels dans Chromium avec écran 390 × 844 et interactions tactiles.
Deux contrôles supplémentaires provoquent uniquement une réponse 503 de la liste des cours,
puis vérifient la reprise, l'absence de faux état vide et le maintien des réservations visibles.
Les autres appels utilisent le vrai backend. Les rapports mobiles sont séparés.

## Paiements

Le parcours de caisse attend les quatre réponses serveur avant de recharger et de vérifier le solde persistant.
L’état optimiste de l’interface ne suffit pas à prouver un encaissement.

Audit des remboursements sur PostgreSQL local réel, prestataire simulé, depuis `backend/` :

```bash
FINANCIAL_AUDIT_ALLOWED=1 node -r ts-node/register scripts/auditRefundPostgres.ts
```

Le script crée un club temporaire, vérifie huit scénarios et supprime uniquement ses propres données.
Le tunnel carte Stripe, le refus de carte et le 3-D Secure font partie de la recette de paiement suivante.

## Sessions HttpOnly

Audit Chromium local séparé : [instructions et périmètre](session-tests/README.md).
