# Runbook — Stratégie de sauvegarde de Palova

> Objectif : ne jamais pouvoir perdre plus de 24 h de données en prod, et savoir **restaurer** (une sauvegarde non testée n'est pas une sauvegarde).
> Couvre : la **BDD Postgres**, l'**applicatif**, les **secrets** — en **local (Docker dev)** et en **prod (VM Hetzner ou Vercel)**.

---

## L'essentiel en bref

**Principes (§1)** — règle 3-2-1, objectifs chiffrés (RPO 24 h de perte max, RTO restore < 1 h), et un inventaire dont la conclusion clé est que **seuls Postgres et les secrets sont irremplaçables** : le code est couvert par GitHub, Redis ne contient que des verrous TTL 10 min (rien à sauvegarder), les certificats Caddy se ré-émettent seuls.

**Local — Docker dev (§2)** — criticité faible (tout se reconstruit avec `db:migrate` + `db:seed`), mais script `backup-local.ps1` fourni (pg_dump format custom, rotation 10 dumps, stockage hors OneDrive/git) + procédure de restore. Point important : le volume `postgres_data` vit dans la VM Docker Desktop, **pas** dans OneDrive — la synchro OneDrive du projet ne le couvre pas.

**Prod Hetzner (§3)** — dispositif à 3 niveaux complémentaires :
1. **Backups Hetzner** de la VM (+20 %, ~0,80 €/mois) en filet global ;
2. **`deploy/backup-db.sh`** (script complet fourni) : pg_dump quotidien par cron à 3 h, garde-fou sur la taille du dump, rotation 14 jours ;
3. **copie hors site** vers une Storage Box Hetzner (ou S3/B2 via rclone), avec chiffrement `age` optionnel.

Plus deux **runbooks de restauration** (base corrompue sur VM existante / VM totalement perdue) et la **supervision par healthchecks.io** (alerte e-mail si le cron ne tourne plus — le point que tout le monde oublie).

**Variante Vercel (§4)** — Vercel étant stateless, rien à sauvegarder côté frontend (juste exporter les variables d'env) ; la base passerait sur un Postgres managé (Neon/Supabase) avec PITR intégré, **mais** en gardant un pg_dump quotidien indépendant chez soi pour ne pas dépendre du fournisseur. Note au passage : le backend Express (SSE, cron) ne tient pas tel quel sur Vercel.

**Secrets (§5)** — checklist de ce qui doit aller au gestionnaire de mots de passe (`.env.prod`, clé SSH — actuellement uniquement dans OneDrive —, JWT_SECRET avec ses implications en cas de perte ou de fuite).

**Tests de restauration (§6)** — procédure trimestrielle de 15 min pour restaurer le dump prod dans le Postgres local, avec une ligne en bas du fichier pour dater le dernier test réussi.

**Récap & checklist (§7)** — tableau de synthèse par environnement + checklist de mise en place dans l'ordre de priorité.

---

## 1. Principes

### La règle 3-2-1
- **3** copies des données (l'original + 2 sauvegardes),
- sur **2** supports différents,
- dont **1** hors site (pas sur la même machine / le même datacenter).

### RPO / RTO — fixer ses objectifs avant de choisir les outils
| Terme | Définition | Cible Palova prod |
|---|---|---|
| **RPO** (Recovery Point Objective) | Combien de données on accepte de perdre au maximum | **24 h** (dump quotidien) — réductible à 1 h si besoin |
| **RTO** (Recovery Time Objective) | Combien de temps pour remettre le service en ligne | **< 1 h** (restore documenté ci-dessous) |

### Ce qui doit être sauvegardé — inventaire Palova

| Donnée | Criticité | Où elle vit | Stratégie |
|---|---|---|---|
| **BDD PostgreSQL** (clubs, users, résas, paiements, packages…) | 🔴 Critique, **irremplaçable** | Volume Docker `postgres_data` | `pg_dump` + copie hors site |
| **Code applicatif** (backend + frontend) | 🟢 Déjà couvert | Git → **GitHub** (`github.com/votre-compte/palova`) + copie locale OneDrive | Pousser régulièrement ; GitHub **est** la sauvegarde |
| **Migrations Prisma** | 🟢 Dans git | `backend/prisma/migrations/` | Rien de plus : le schéma se reconstruit avec `prisma migrate deploy` |
| **Secrets** (`.env`, `.env.prod`, clé SSH) | 🔴 Critique, **hors git** | VM + poste local | Gestionnaire de mots de passe (voir §5) |
| **Redis** | ⚪ Éphémère | Volume `redis_data` | **Aucune sauvegarde** : ne contient que des verrous de checkout à TTL 10 min, tout est reconstructible |
| **Certificats TLS (Caddy)** | ⚪ Reconstructible | Volume Caddy sur la VM | Aucune : Caddy les ré-émet automatiquement (Let's Encrypt) |
| **Fichiers uploadés** | 🟠 Important, sur disque | Volumes `backend_uploads` (avatars, logos, covers, affiches, photos club) + `backend_uploads_private` (images de messagerie) | **Sauvegardés par `deploy/backup-db.sh`** (archive `palova-uploads-*.tar.gz`, best-effort). Perdus = à re-uploader par les clubs, non reconstructibles depuis git. |

> **À retenir : la seule donnée vraiment irremplaçable, c'est Postgres** (+ les secrets). Tout le reste se reconstruit depuis git.

---

## 2. Local (dev, Docker Desktop Windows)

### Criticité réelle : faible
La base locale est **reconstructible** en 2 commandes (`npm run db:migrate` + `npm run db:seed`). On sauvegarde surtout pour ne pas perdre des **données de test élaborées à la main** (clubs, tournois, paiements de test…).

> ⚠️ Le volume Docker `postgres_data` vit **dans la VM Docker Desktop**, pas dans OneDrive : il n'est **pas** couvert par la synchro OneDrive du projet.

### Sauvegarde manuelle (avant une migration risquée, un gros refactor…)

```powershell
# Depuis n'importe où (le conteneur s'appelle palova_postgres_1 avec compose v1)
docker exec palova_postgres_1 pg_dump -U palovauser -Fc palova > "$env:USERPROFILE\palova-backups\palova-dev-$(Get-Date -Format 'yyyy-MM-dd-HHmm').dump"
```

- `-Fc` = format **custom** compressé : restaurable sélectivement avec `pg_restore` (table par table si besoin).
- Stocker **hors du projet** (ex. `%USERPROFILE%\palova-backups\`) pour ne pas polluer git/OneDrive avec des dumps.

### Script `backup-local.ps1` (à poser à la racine, comme `start.ps1`)

```powershell
$BACKUP_DIR = "$env:USERPROFILE\palova-backups"
New-Item -ItemType Directory -Force $BACKUP_DIR | Out-Null
$stamp = Get-Date -Format 'yyyy-MM-dd-HHmm'
$file = "$BACKUP_DIR\palova-dev-$stamp.dump"

docker exec palova_postgres_1 pg_dump -U palovauser -Fc palova > $file
if ($LASTEXITCODE -eq 0) {
    Write-Host "Sauvegarde OK -> $file" -ForegroundColor Green
    # Rotation : ne garder que les 10 derniers dumps
    Get-ChildItem $BACKUP_DIR -Filter 'palova-dev-*.dump' |
        Sort-Object LastWriteTime -Descending |
        Select-Object -Skip 10 |
        Remove-Item -Confirm:$false
} else {
    Write-Host "ECHEC de la sauvegarde (conteneur demarre ?)" -ForegroundColor Red
}
```

### Restauration locale

```powershell
# 1. Copier le dump dans le conteneur
docker cp "$env:USERPROFILE\palova-backups\palova-dev-2026-06-12-0900.dump" palova_postgres_1:/tmp/restore.dump

# 2. Restaurer (--clean --if-exists : écrase les objets existants)
docker exec palova_postgres_1 pg_restore -U palovauser -d palova --clean --if-exists /tmp/restore.dump
```

Cas « tout est cassé, je repars de zéro » :
```powershell
docker-compose-v1.exe down -v        # ⚠️ -v détruit les volumes (Postgres ET Redis)
docker-compose-v1.exe up -d
cd backend; npm run db:migrate; npm run db:seed
```

---

## 3. Prod — VM Hetzner (architecture actuelle du runbook déploiement)

Trois niveaux **complémentaires** — le niveau 2 est le cœur, les deux autres sont des filets.

### Niveau 1 — Backups Hetzner de la VM (filet de sécurité global)
Console Hetzner → serveur → **Backups** → activer (**+20 % du prix de la VM**, soit ~0,80 €/mois sur une CX22).
- 7 sauvegardes glissantes de **toute la VM** (disque complet, automatique, quotidien).
- Restaure la machine entière en quelques minutes (OS + Docker + volumes + `.env.prod`).
- **Limite** : granularité « machine entière » et la sauvegarde d'un Postgres **en cours d'écriture** peut théoriquement être incohérente → ne **remplace pas** les `pg_dump` (qui sont, eux, transactionnellement cohérents).

### Niveau 2 — `pg_dump` quotidien + rotation (le cœur du dispositif)

Le script réel vit dans le repo : **`deploy/backup-db.sh`** (versionné, déployé avec le reste). Il fait plus que le minimum :
- **Postgres** — dump cohérent format custom compressé (échec dur + garde-fou sur la taille) ;
- **Uploads** — archive `palova-uploads-*.tar.gz` des volumes disque (avatars, photos club, affiches, images de messagerie privée), en best-effort (ne fait jamais échouer le dump DB) ;
- **rotation locale** 14 jours (`RETENTION_DAYS`) ;
- **hors-site + supervision + chiffrement pilotés par variables d'env** (niveau 3 ci-dessous) — rien à décommenter : on remplit une variable dans `.env.prod` et l'option s'active.

Sur la VM, l'inscrire dans cron (3 h du matin, heure creuse) :
```bash
chmod +x /root/palova/deploy/backup-db.sh
crontab -e
# ajouter :
0 3 * * * /root/palova/deploy/backup-db.sh >> /var/log/palova-backup.log 2>&1
```

> `-T` est indispensable avec `exec` dans cron (pas de TTY).
> **RPO plus serré ?** Passer le cron à `0 * * * *` (toutes les heures) — un dump Palova est petit, ça ne coûte rien.

### Niveau 3 — Copie hors site (le « 1 » du 3-2-1)

Un dump qui reste sur la VM disparaît **avec** la VM (suppression accidentelle, incident datacenter, compromission). Le script gère déjà la copie hors-site : **on ne touche pas au script, on renseigne une variable dans `.env.prod`** (le script la lit au lancement). Deux bonnes options :

**Option A — Hetzner Storage Box (recommandée : même console, ~3,8 €/mois pour 1 To)**

1. Console Hetzner → **Storage Box** → commander une **BX11** (1 To). On obtient un identifiant `uXXXXXX` et un mot de passe.
2. Dans les réglages de la box, activer **SSH support** (l'accès SCP passe par SSH, sur le **port 23**).
3. Sur la VM, s'assurer que **root possède une paire de clés** — le cron tourne en root et ne peut jamais saisir de mot de passe :
```bash
[ -f /root/.ssh/id_ed25519 ] || ssh-keygen -t ed25519 -N '' -f /root/.ssh/id_ed25519
cat /root/.ssh/id_ed25519.pub | ssh -p23 uXXXXXX@uXXXXXX.your-storagebox.de install-ssh-key
ssh -p23 uXXXXXX@uXXXXXX.your-storagebox.de mkdir backups
```
   `install-ssh-key` est une commande du shell restreint des Storage Box ; le mot de passe n'est demandé qu'à ce premier appel, plus jamais ensuite.
4. ⚠️ **Piège cron** : `scp` refuse un hôte dont l'empreinte est inconnue **quand il tourne sans terminal** — testé à la main ça passe (on répond « yes »), et l'envoi nocturne échoue en silence. Épingler l'empreinte **une fois** :
```bash
ssh-keyscan -p 23 uXXXXXX.your-storagebox.de >> /root/.ssh/known_hosts
```
5. Dans `.env.prod`, renseigner (port 23 par défaut) :
```dotenv
OFFSITE_SCP_DEST=uXXXXXX@uXXXXXX.your-storagebox.de:backups/
```
6. Relancer le script à la main et **vérifier depuis la box**, pas seulement depuis la VM :
```bash
/root/palova/deploy/backup-db.sh                                   # → « OK hors-site (scp) … »
ssh -p23 uXXXXXX@uXXXXXX.your-storagebox.de ls -l backups
```

**Option B — S3 compatible (Backblaze B2, Scaleway, AWS S3…)** avec `rclone` préconfiguré sur la VM :
```dotenv
OFFSITE_RCLONE_REMOTE=b2:palova-backups/
```

**Chiffrement (recommandé dès que le dump quitte la VM)** — avec [`age`](https://github.com/FiloSottile/age), plus simple que GPG. **À activer en dernier**, une fois le hors-site vérifié en clair : sinon un envoi qui échoue laisse croire à un problème de chiffrement, et inversement.

```bash
apt-get install -y age
age-keygen -o /root/age-palova.key      # affiche « Public key: age1... » sur la sortie
cat /root/age-palova.key                # la clé PRIVÉE → copier au coffre MAINTENANT
```
Puis dans `.env.prod` (la clé **publique** seulement, celle qui commence par `age1`) :
```dotenv
AGE_RECIPIENT=age1<clé_publique>
```
Une fois la privée au coffre et un restore testé : `shred -u /root/age-palova.key` — la clé privée n'a rien à faire sur la machine qu'elle est censée protéger.

Le script chiffre alors chaque dump en `.age` avant l'envoi (c'est le `.age` qui part hors-site ; le `.dump` en clair reste seulement en local). ⚠️ **Perdre la clé privée = dumps hors-site illisibles** — ne l'active qu'une fois la clé sauvegardée au coffre.

### Restauration en prod (runbook)

**Scénario A — restaurer la base sur la VM existante** (fausse manip, migration ratée…) :
```bash
ssh -i <clé> root@203.0.113.20
cd /root/palova

# 1. Couper le backend (plus d'écritures pendant le restore)
docker compose --env-file .env.prod -f docker-compose.prod.yml stop backend

# 2. Restaurer le dump choisi
docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U palovauser -d palova --clean --if-exists < /root/backups/palova-2026-06-12-0300.dump

# 3. Relancer
docker compose --env-file .env.prod -f docker-compose.prod.yml start backend
curl -fsS https://api.palova.fr/health
```

**Scénario B — la VM est perdue** (reconstruction complète, RTO ~30-45 min) :
1. Recréer une VM (runbook `deploiement-hetzner.md`, étapes 1 à 5) — le code vient de GitHub, les secrets du gestionnaire de mots de passe.
2. **Ne pas seeder.** Récupérer le dernier dump depuis la Storage Box :
```bash
ssh -p23 uXXXXXX@uXXXXXX.your-storagebox.de ls -l backups          # choisir la date
scp -P 23 uXXXXXX@uXXXXXX.your-storagebox.de:backups/palova-<date>.dump.age .
age -d -i <clé-privée-du-coffre> -o palova-<date>.dump palova-<date>.dump.age
```
   (sans chiffrement, le fichier est directement le `.dump` : pas d'étape `age -d`.)
3. Restaurer comme au scénario A.
4. Repointer le DNS OVH si l'IP a changé.

### Supervision : savoir quand une sauvegarde **n'a pas** tourné

> **En place depuis le 2026-08-04 : GlitchTip**, monitor de type *Heartbeat* (`palova-backup-db`),
> pingé par un cron **séparé** — `deploy/backup-watchdog.sh`, 3 passages/jour. Deux raisons :
> GlitchTip plafonne l'intervalle d'un heartbeat à **32767 s (~9 h)**, incompatible avec un dump
> quotidien ; et surtout le watchdog vérifie l'**état** (« un dump de moins de 25 h, de taille
> crédible, est là ») au lieu de l'**événement** (« le script s'est exécuté »), donc il voit aussi
> un dump effacé, un disque plein ou un fichier tronqué. ⚠️ **POST obligatoire** : l'endpoint
> répond **405** à un GET. ⚠️ Chaque ping compte dans le quota (1000/mois) — 3/jour, jamais à
> l'heure. Détail et tableau des réponses mesurées : `sauvegardes-mise-en-place.md` §2.

L'alternative ci-dessous (healthchecks.io) reste câblée dans `backup-db.sh` via `HC_PING_URL`, mais
**n'est pas utilisée** : ses sous-chemins `/start` et `/fail` tombent en 404 chez GlitchTip.

Un cron qui meurt en silence = des mois sans sauvegarde sans le savoir. Solution simple et gratuite : [healthchecks.io](https://healthchecks.io) (dead man's switch). Là encore, **rien à ajouter au script** — créer un check, copier son URL de ping dans `.env.prod` :
```dotenv
HC_PING_URL=https://hc-ping.com/<uuid-du-check>
```
Le script pinge alors `/start` au début, l'URL de base **à la réussite**, et **`/fail` à tout échec** (via le trap EXIT — dump suspect, conteneur HS, `set -e`…). Si le ping de réussite n'arrive pas dans les temps, healthchecks t'envoie un **e-mail d'alerte**.
Si le ping n'arrive pas dans les temps (cron cassé, script en erreur grâce à `set -e`), tu reçois un **e-mail d'alerte**.

---

## 4. Prod — variante Vercel

Si le frontend (voire le tout) part sur Vercel, la donne change : **Vercel est stateless**, il n'y a rien à sauvegarder côté hébergement applicatif.

| Composant | Où | Quoi sauvegarder |
|---|---|---|
| Frontend Next.js | Vercel | **Rien** (rebuild depuis GitHub à chaque deploy). Exporter une fois les **variables d'environnement** : `vercel env pull .env.vercel` → gestionnaire de mots de passe |
| Backend Express | Reste sur une VM (Hetzner) ou un PaaS — Vercel ne convient pas tel quel (SSE longue durée, cron, Express) | Stateless aussi : couvert par git |
| **PostgreSQL** | Postgres **managé** : Neon, Supabase, Vercel Postgres (=Neon), Scaleway… | Voir ci-dessous |
| Redis | Upstash / managé | Rien (éphémère, comme aujourd'hui) |

**Postgres managé — ce que ça change** :
- Le fournisseur gère les sauvegardes automatiques et souvent le **PITR** (Point-In-Time Recovery : revenir à *n'importe quelle minute*, RPO ≈ 0). Neon : restore par branche ; Supabase : backups quotidiens (PITR en plan payant).
- **Garder quand même un `pg_dump` quotidien indépendant** (depuis la VM backend ou un GitHub Action), vers un stockage **à toi** : c'est ta porte de sortie si le fournisseur a un incident, ferme, ou te verrouille. Même script qu'au §3, seule l'URL change :
```bash
pg_dump "postgresql://user:pass@ep-xxx.neon.tech/palova?sslmode=require" -Fc > palova-$STAMP.dump
```

---

## 5. Les secrets : le maillon oublié

Un restore est **impossible** sans eux. À conserver dans un **gestionnaire de mots de passe** (Bitwarden, 1Password…), jamais seulement sur la machine :

- [ ] `.env.prod` complet (POSTGRES_PASSWORD, JWT_SECRET, SITE_USER/PASS, SMTP_*, SUPERADMIN_PASSWORD)
- [ ] Clé SSH privée `id_ed25519` (actuellement uniquement dans OneDrive — en mettre une copie chiffrée au coffre)
- [ ] Identifiants console Hetzner + OVH (DNS) + GitHub
- [ ] Clé privée `age` si chiffrement des dumps (§3)
- [ ] Identifiants Storage Box / bucket S3

> ⚠️ **JWT_SECRET** : s'il est perdu, les données survivent mais **toutes les sessions sont invalidées** (reconnexion forcée de tous les utilisateurs). S'il **fuite**, n'importe qui peut forger des tokens → le faire tourner immédiatement.

---

## 6. Tester les restaurations (sinon tout ce qui précède est de la théorie)

> **Depuis le 2026-08-04, tout ce qui suit tient en une commande** — `deploy/restore-test.sh`
> (à lancer **depuis le poste**, en git bash ; le but est de prouver qu'un dump se restaure
> ailleurs que là où il est né) :
> ```bash
> PROD_SSH_KEY="<chemin de la clé>" bash deploy/restore-test.sh          # dernier dump de la VM
> bash deploy/restore-test.sh chemin/vers/palova-<date>.dump.age         # ou un fichier hors-site
> ```
> Il enchaîne les 4 contrôles (signature `PGDMP` → `pg_restore` → comptage par table → **empreinte
> md5 du contenu de chaque table**, confrontée à la prod), puis **supprime la base jetable et
> efface le dump**. ⚠️ Il refuse toute cible dont le nom ne finit pas par `_restore` : une faute de
> frappe ne doit pas pouvoir écraser la base de dev.
>
> La procédure manuelle ci-dessous reste la référence quand le script n'est pas disponible
> (nouvelle machine, restauration en urgence).

**Une fois par trimestre** (15 min, se mettre un rappel) :
1. Récupérer le dump prod de la veille sur son poste.
2. Le restaurer **dans le Postgres local** :
   ```powershell
   docker exec -i palova_postgres_1 psql -U palovauser -c "DROP DATABASE IF EXISTS palova_restore; CREATE DATABASE palova_restore;"
   docker cp .\palova-<date>.dump palova_postgres_1:/tmp/r.dump
   docker exec palova_postgres_1 pg_restore -U palovauser -d palova_restore /tmp/r.dump
   ```
3. Vérifier : `docker exec palova_postgres_1 psql -U palovauser -d palova_restore -c "SELECT count(*) FROM reservations;"` — comparer à un ordre de grandeur attendu.
4. Noter la date du test (ici, en bas de ce fichier).
5. `DROP DATABASE palova_restore;` pour nettoyer.

> Bonus : ce test te donne au passage une **copie de la prod en local** pour reproduire des bugs sur données réelles.

---

## 7. Récapitulatif

| Environnement | Quoi | Comment | Fréquence | Rétention | Hors site |
|---|---|---|---|---|---|
| Local | Postgres dev | `backup-local.ps1` (manuel) | Avant opération risquée | 10 dumps | Non (inutile) |
| Hetzner | VM entière | Backups Hetzner (+20 %) | Quotidien (auto) | 7 jours | Non (même DC) |
| Hetzner | Postgres prod | `deploy/backup-db.sh` (cron 3 h) | **Quotidien** | 14 jours | **Oui** → Storage Box |
| Hetzner | Supervision | healthchecks.io | À chaque run | — | — |
| Vercel/managé | Postgres managé | PITR fournisseur **+** pg_dump indépendant | Continu + quotidien | Selon plan + 14 j | Oui |
| Partout | Code | GitHub (`git push`) | À chaque commit | Infinie | Oui |
| Partout | Secrets | Gestionnaire de mots de passe | À chaque changement | — | Oui |

### Checklist de mise en place (dans l'ordre de priorité)

> 👉 Version **actionnable** de cette checklist (commandes à copier, résultat attendu à chaque
> étape, dépannage) : `sauvegardes-mise-en-place.md`.

**Fait (dans le repo) :**
- [x] ~~Créer `deploy/backup-db.sh`~~ (Postgres + uploads + hors-site/supervision/chiffrement pilotés par variables d'env)
- [x] ~~Créer `backup-local.ps1`~~ (racine du repo)
- [x] ~~Mécanisme de restauration **local** validé~~ (§6)

**Le plus urgent — le filet contre l'incident disque (à faire sur la VM / la console) :**
- [ ] Activer les **Backups Hetzner** dans la console (2 clics) — filet global de la VM
- [x] ~~Sur la VM : `git pull` puis `chmod +x deploy/backup-db.sh`~~ (2026-08-04 — le script y était déjà à jour, md5 identique au dépôt)
- [x] ~~Cron : `0 3 * * * /root/palova/deploy/backup-db.sh >> /var/log/palova-backup.log 2>&1`~~ (2026-08-04 — service `cron` actif, VM en UTC donc 5 h à Paris)
- [x] ~~Lancer **une fois à la main** et vérifier `ls -lh /root/backups`~~ (2026-08-04 — dump 451 Ko validé au `pg_restore -l` : 73 tables avec données ; rejoué en environnement cron simulé, code 0)
- [ ] Mettre tous les **secrets au coffre** (§5) — un restore est impossible sans eux

**Supervision (5 min, gratuit) :**
- [ ] Créer un check **healthchecks.io** → coller son URL dans `.env.prod` : `HC_PING_URL=https://hc-ping.com/<uuid>` (le script pinge start/succès/échec automatiquement)

**Ensuite — le « 1 » hors-site du 3-2-1 :**
- [ ] Commander une **Storage Box** (ou bucket S3) → renseigner `OFFSITE_SCP_DEST=` (ou `OFFSITE_RCLONE_REMOTE=`) dans `.env.prod` (§3 niveau 3)
- [ ] (option) `AGE_RECIPIENT=` dans `.env.prod` **après** avoir mis la clé privée `age` au coffre
- [x] ~~**Test de restauration prod** grandeur nature (§6)~~ (2026-08-04 — 73 tables / 5978 lignes / md5 identiques ; **à rejouer depuis la Storage Box** une fois le hors-site en place, c'est le chemin du scénario « VM perdue »)

---

*Dernier test de restauration réussi : **2026-08-04 — grandeur nature, avec un dump de PROD**. Cycle complet : dump produit par le cron de la VM → `scp` vers le poste (signature `PGDMP` intacte à l'arrivée) → `pg_restore` dans une base jetable `palova_restore` du Postgres local (16-alpine des deux côtés, donc restauration fidèle). Résultat : `pg_restore` **code 0, zéro avertissement** ; **73 tables et 5978 lignes des deux côtés**, aucun écart table par table ; et empreintes `md5(string_agg(ligne))` **identiques** sur `clubs`, `users`, `reservations`, `payments`, `club_members` — le contenu restauré n'est pas seulement de la même taille, c'est le même. Base jetable supprimée et dump effacé du poste dans la foulée (données personnelles). Ce test remplace celui du 2026-07-17, qui ne portait que sur un dump **local** ; celui-ci avait révélé et corrigé un bug réel — l'opérateur `>` de PowerShell 5.1 réencodait le dump binaire en UTF-16 (BOM) et le corrompait silencieusement, d'où la redirection via `cmd /c` + la vérification de la signature `PGDMP` dans `backup-local.ps1`.*

> Prochain test à faire une fois le **hors-site** en place : rejouer le cycle en partant d'un dump **récupéré depuis la Storage Box** (et déchiffré si `age` est activé) — c'est le seul chemin qui compte le jour où la VM est perdue.
