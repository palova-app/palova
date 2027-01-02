# Installer Palova sur votre serveur

Ce guide s'adresse à un club ou à son prestataire informatique. À la fin, votre site tourne sur
votre serveur, à votre adresse, sans rien changer au code. Il faut savoir ouvrir un terminal sur un
serveur et créer une adresse chez votre bureau d'enregistrement.

> **Version bêta.** Aucun club n'utilise encore Palova au quotidien, et le paiement en ligne n'a été
> essayé qu'avec les clés de test de Stripe. Essayez avant d'ouvrir à vos joueurs.

## 1. Ce qu'il faut

- **Un serveur** Ubuntu 24.04 neuf, avec un accès administrateur : 2 cœurs, 4 Go de mémoire, 40 Go
  de disque. Les ports 80 et 443 doivent être ouverts et libres (aucun autre site dessus).
- **Un domaine**, ou un sous-domaine. Si `monclub.fr` sert déjà à votre site actuel, prenez par
  exemple `padel.monclub.fr` : rien ne change pour l'autre site.
- **Un service d'envoi de mails** (SMTP) : serveur, identifiant, mot de passe. Sans lui, vos joueurs
  ne peuvent pas créer de compte, car ils reçoivent un code par mail.

## 2. Les adresses (DNS)

Chez votre bureau d'enregistrement, créez deux lignes vers l'adresse IP du serveur. Exemple pour
`padel.monclub.fr` et un serveur en `203.0.113.10` :

| Type | Nom | Valeur | Sert à |
|---|---|---|---|
| A | `padel.monclub.fr` | `203.0.113.10` | l'accueil et l'administration |
| A | `*.padel.monclub.fr` | `203.0.113.10` | chaque club (`<club>.padel.monclub.fr`) et `api.padel.monclub.fr` |

L'étoile est indispensable. Si votre bureau d'enregistrement la refuse, créez une ligne pour `api`
et une par club. Attendez que les adresses répondent (quelques minutes à une heure).

## 3. L'installation

Sur le serveur :

```bash
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/palova-app/palova.git /opt/palova
cd /opt/palova
sudo bash deploy/installer.sh
```

Le script installe Docker s'il manque, propose d'ajouter 4 Go de mémoire d'échange sur le disque si
le serveur en a peu (acceptez), pose une dizaine de questions, crée les mots de passe
techniques, construit le site (5 à 20 minutes), crée votre compte administrateur et programme la
sauvegarde de chaque nuit. En cas d'arrêt, relancez-le : vos réponses et vos données sont gardées.

Tous les réglages sont dans **un seul fichier**, `/opt/palova/.env.prod`. Il contient des mots de
passe : gardez-en une copie en lieu sûr, ne le publiez jamais. Pour changer un réglage, modifiez-le
puis lancez :

```bash
cd /opt/palova && sudo bash deploy/mettre-a-jour.sh --reglages
```

**Vérifiez les mails** : ouvrez `https://<domaine>/contact` et envoyez-vous un message. Il doit
arriver à votre adresse de contact.

## 4. Vos textes légaux

Vous êtes l'éditeur de ce site. Déposez vos mentions légales, vos conditions et votre politique de
confidentialité dans `/opt/palova/exploitant/` : voir [le mode d'emploi](../exploitant/LISEZMOI.md).
Tant qu'un texte manque, la page le dit. **À faire avant d'ouvrir aux joueurs.**

## 5. Le premier club

1. Connectez-vous sur `https://<domaine>/login` avec le compte administrateur.
2. Ouvrez `https://<domaine>/superadmin/clubs/new`. Indiquez le nom du club, ses sports et le compte
   du gérant (une autre adresse mail que la vôtre, ou un compte existant à rattacher).
3. L'adresse du club vient de son nom : « Padel du Lac » donne `padel-du-lac.<domaine>`.
4. Le gérant se connecte sur `https://<club>.<domaine>/admin`. La première fois, il saisit un code
   **reçu par mail** : les mails doivent donc marcher. Un assistant le guide ensuite : logo, sports,
   terrains et prix, règles de réservation, informations légales.
5. Le site du club reste fermé au public tant que le gérant ne l'a pas **publié**, à la fin de
   l'assistant ou dans Réglages → Visibilité & joueurs.

Par défaut, seul l'administrateur crée des clubs. Pour ouvrir la création à tous :
`CLUB_SELF_SIGNUP=on`, puis donnez l'adresse `https://<domaine>/clubs/new`.

## 6. Le paiement en ligne (facultatif)

Sans Stripe, tout marche sauf le paiement en ligne : les joueurs réservent et paient au club.

1. Créez un compte sur [stripe.com](https://stripe.com) et activez **Connect** : chaque club y relie
   son propre compte et reçoit l'argent directement.
2. Dans Stripe, ajoutez un webhook vers `https://api.<domaine>/api/stripe/webhooks`, pour les
   **comptes connectés**, avec ces événements : `account.updated`, `payment_intent.succeeded`,
   `setup_intent.succeeded`, `invoice.paid`, `invoice.payment_failed`,
   `customer.subscription.deleted`.
3. Remplissez dans `.env.prod` : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` et
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, toutes trois de test ou toutes trois réelles.
4. Appliquez les réglages (commande de la partie 3). Commencez par les clés de **test**.

Votre installation n'ajoute aucun frais Palova. Stripe facture les siens au club.

## 7. Le classement FFT de padel (facultatif)

Sans rien charger, chaque joueur peut déjà saisir son rang lui-même : il est affiché comme
« déclaré ». Pour montrer le classement complet, chargez-le **une fois par mois**. Palova ne fournit
ni le fichier, ni de source automatique.

> Ce fichier contient des noms de personnes. Assurez-vous d'avoir le droit de l'utiliser, et
> mentionnez-le dans votre politique de confidentialité (partie 4).

1. Préparez un fichier CSV avec les colonnes ci-dessous, sur le modèle de
   [l'exemple](exemples/classement-fft.csv) (joueurs inventés). Dans Excel : « Enregistrer sous », puis
   « CSV UTF-8 ». Hommes et femmes peuvent être dans le même fichier.
2. Connectez-vous avec le compte administrateur et ouvrez
   `https://<domaine>/superadmin/classement-fft`.
3. Dans « Import à la main », choisissez le **mois du classement**, puis le fichier. Gardez la page
   ouverte jusqu'à la fin.

| Colonne | Contenu |
|---|---|
| `sexe` | `H` ou `F` |
| `rang` | nombre entier, obligatoire |
| `nom`, `prenom` | comme sur la licence |
| `nationalite` | `FRA`… ou vide |
| `ligue` | toujours écrite de la même façon, d'une ligne et d'un mois à l'autre |
| `points` | nombre entier ; `0` si vous ne les avez pas |
| `evolution` | places gagnées ou perdues (`+3`, `-2`), ou vide |
| `tournois` | nombre entier ; `0` si vous ne l'avez pas |
| `exporte_le` | date du fichier, `AAAA-MM-JJ` ; cette colonne peut manquer |

À savoir :

- Chargez la **liste entière**, pas seulement vos membres : le nombre total de classés en dépend.
- Palova rapproche les joueurs par leur nom. En cas de doute ou d'homonyme, c'est le joueur qui
  confirme sa fiche. Il faut que son sexe soit renseigné dans son profil.
- Recharger un mois le remplace. Les douze derniers mois sont gardés, pour les courbes.
- « Ligne 12 illisible » : à cette ligne, le sexe n'est pas `H` ou `F`, ou un nombre manque.

## 8. Les sauvegardes

Chaque nuit à 3 h, la base et les images sont copiées dans `/root/backups`, gardées 14 jours. Pour
sauvegarder tout de suite :

```bash
cd /opt/palova && sudo bash deploy/backup-db.sh
```

**Cette copie est sur le même serveur : s'il disparaît, elle aussi.** Gardez ailleurs `.env.prod`,
le dossier `exploitant/`, et remplissez `OFFSITE_SCP_DEST` ou `OFFSITE_RCLONE_REMOTE` pour envoyer
les sauvegardes sur une autre machine.

**Restaurer** (remplace les données actuelles) — avec les noms des deux fichiers voulus :

```bash
sudo -i
cd /opt/palova
DC="docker compose --env-file .env.prod -f docker-compose.prod.yml"
$DC stop frontend backend
$DC exec -T postgres pg_restore -U palovauser -d palova --clean --if-exists < /root/backups/palova-AAAA-MM-JJ-HHMM.dump
$DC up -d
$DC exec -T backend tar xzf - -C /app < /root/backups/palova-uploads-AAAA-MM-JJ-HHMM.tar.gz
```

Sur un serveur neuf : récupérez le code, remettez l'ancien `.env.prod` dans `/opt/palova`, lancez
`deploy/installer.sh`, puis restaurez.

## 9. Les mises à jour

```bash
cd /opt/palova && sudo bash deploy/mettre-a-jour.sh
```

Le script sauvegarde, récupère la dernière version, la construit puis redémarre. Le site est coupé
quelques secondes. Si la construction échoue, l'ancienne version reste en ligne.

## 10. La licence, le nom et le logo

- Le code est sous licence **AGPL-3.0**. Un lien « Code source » est affiché en bas des pages : il
  mène au dépôt public de Palova. **Si vous modifiez le code**, publiez vos modifications et mettez
  l'adresse de votre dépôt dans `SOURCE_CODE_URL`.
- Le **nom et le logo Palova** ne sont pas couverts par cette licence. Ils apparaissent sur l'accueil
  de la plateforme, la connexion, l'espace de gestion, les mails de compte et l'icône de
  l'application. Ils ne sont pas réglables aujourd'hui sans modifier le code. Chaque club, lui, a son
  nom, son logo et ses couleurs sur son site, et peut masquer les liens vers la plateforme.

## En cas de problème

Voir l'état et les journaux :

```bash
cd /opt/palova
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml ps
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=50 backend caddy
```

| Ce que vous voyez | Ce qu'il faut regarder |
|---|---|
| Le navigateur annonce une connexion non sécurisée | L'adresse ne mène pas encore au serveur, ou les ports 80 et 443 sont fermés. Corrigez, attendez quelques minutes, rechargez. |
| Le site d'un club ne s'ouvre pas, l'accueil si | La ligne `*.<domaine>` manque (partie 2). |
| La construction s'arrête avec « Killed » ou « out of memory » | Pas assez de mémoire : prévoyez 6 Go, échange compris. Relancez `deploy/installer.sh`, qui propose d'en ajouter. |
| Aucun mail n'arrive | Les réglages `SMTP_*`, et l'adresse d'expédition, que votre service doit autoriser. |
| Mot de passe administrateur perdu | « Mot de passe oublié » sur la page de connexion (il faut que les mails marchent). |

**Essayer sans vrai domaine ni vrai certificat** (pour un informaticien) : lancez
`sudo CADDY_OPTIONS=local_certs bash deploy/installer.sh`. Le domaine et `*.<domaine>` doivent mener
au serveur, depuis votre poste comme depuis le serveur. Le navigateur affiche un avertissement,
normal dans ce cas. Limite de ce mode : le site ne reconnaît pas son propre certificat, donc un club
non publié s'affiche au lieu d'annoncer son ouverture prochaine. À ne pas garder pour un vrai site.
