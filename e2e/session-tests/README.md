# Audit local des sessions HttpOnly

Suite Chromium séparée des cinq parcours de préproduction. Elle crée un club masqué et trois comptes temporaires, dont un super-admin, puis supprime ses propres données et sa photo privée. Aucun compte existant n'est modifié. PostgreSQL doit être local et SESSION_AUDIT_ALLOWED=1 est obligatoire. Les dépendances backend sont nécessaires (Prisma avec adaptateur PostgreSQL, bcrypt et JWT).

Préparer les dépendances backend, frontend et e2e, PostgreSQL/Redis locaux et Chromium. Les ports 3002, 3003, 5580 et 8080 doivent être disponibles. Le serveur d'origine étrangère sur 5580 est démarré et arrêté par la suite.

Dans un terminal PowerShell depuis backend/ :

```powershell
$env:PORT='3003'
$env:FRONTEND_ROOT_DOMAINS='palova.test,palova2.test,localhost'
node -r ts-node/register src/app.ts
```

Dans un deuxième terminal depuis frontend/ :

```powershell
$env:NEXT_PUBLIC_ROOT_DOMAINS='palova.test,palova2.test,localhost'
$env:NEXT_PUBLIC_API_URL='http://localhost:3003'
node node_modules/next/dist/bin/next dev --port 3002 --webpack
```

Dans un troisième terminal depuis la racine :

```powershell
$env:BACKEND_PORT='3003'
$env:FRONTEND_PORT='3002'
docker compose -f deploy/local/docker-compose.caddy.yml up -d
$env:SESSION_AUDIT_ALLOWED='1'
npm --prefix e2e run test:session
```

Sur le poste Windows de la recette, le binaire compose disponible est C:/Program Files/Docker/Docker/resources/bin/docker-compose-v1.exe ; il peut remplacer docker compose. Chromium résout lui-même les deux racines et leurs sous-domaines vers 127.0.0.1 : aucune modification du fichier hosts n'est nécessaire.

Arrêter les deux processus avec Ctrl+C puis uniquement cette stack Caddy avec docker compose -f deploy/local/docker-compose.caddy.yml down. Garder PostgreSQL/Redis et les serveurs habituels du projet.

Les quatorze tests HTTP vérifient les cas suivants (un quinzième test HTTPS est optionnel) :

- Connexion par l'écran plateforme et partage avec le club ; seconde racine indépendante.
- Connexion directe au club et déconnexion sur toute la racine.
- Changement du mot de passe via l'API réelle, conservation de la session appelante et révocation immédiate d'un autre navigateur.
- Rejet d'un JWT expiré transmis dans un cookie HttpOnly encore présent.
- Migration du cookie token existant par le proxy Next, puis suppression du cookie lisible.
- Emprunt d'identité démarré par l'API réelle, bandeau affiché sur le club et bouton Quitter restaurant le super-admin.
- Expiration de l'emprunt en PostgreSQL et avance du compteur navigateur ; restauration tant que le cookie de retour reste valide.
- Cookie de retour absent : sortie vers la connexion, cookies de session effacés.
- EventSource de notifications et DM, réception effective d'un message, upload et affichage d'une photo privée ; accès anonyme refusé, aucun token dans les URL ni en-tête Bearer de ces flux.
- Refus 403 CSRF_ORIGIN d'une écriture avec cookie et origine étrangère ; formulaire réellement servi sur une origine étrangère refusé 401 grâce à SameSite=Lax.
- Code du pont dev échangé une seule fois et cookie host-only sur localhost.

- Chats de partie, de tournoi et d'événement : SSE avec cookie, réception de message, photo privée, refus anonyme et refus d'un membre bloqué après avoir affiché la photo.

Les assertions de confidentialité vérifient HttpOnly, document.cookie et les stockages navigateur. Traces, vidéos et captures sont désactivées pour cette suite. Les API applicatives ne sont pas simulées. L'expiration JWT et la migration utilisent des jetons de fixture signés localement ; l'expiration d'emprunt combine une date passée en base et l'horloge Playwright.

Cette suite ne valide pas TLS/Secure en production, le tunnel carte Stripe ni les interfaces de messagerie au complet. Ne pas confondre onze tests automatisés avec la couverture intégrale de la tâche 18 du plan.

## HTTPS local optionnel

Un proxy de fixture sur 8443 utilise un certificat auto-signé et transmet le schéma HTTPS au backend. Il sert un document statique de test et relaie les API réelles. Le test contrôle les cookies Secure/HttpOnly/SameSite, le partage avec le club et leur absence en HTTP ; il ne teste pas la confiance du certificat de production.

Depuis la racine, avec OpenSSL installé (remplacer le binaire et son fichier de configuration selon le poste) :

```powershell
New-Item -ItemType Directory -Force e2e/test-results/local-tls | Out-Null
& 'C:/Program Files/Git/usr/bin/openssl.exe' req -config 'C:/Program Files/Git/usr/ssl/openssl.cnf' -x509 -newkey rsa:2048 -nodes -keyout e2e/test-results/local-tls/key.pem -out e2e/test-results/local-tls/cert.pem -days 1 -subj '/CN=palova.test' -addext 'subjectAltName=DNS:palova.test,DNS:*.palova.test,DNS:palova2.test'
$env:SESSION_AUDIT_ALLOWED='1'
$env:SESSION_AUDIT_HTTPS='1'
npm --prefix e2e run test:session -- --grep HTTPS
```

Les clés de ce certificat local restent dans test-results, ignoré par Git. Le contexte du test HTTPS accepte uniquement pour cette recette le certificat auto-signé. Le proxy est arrêté par la suite.
