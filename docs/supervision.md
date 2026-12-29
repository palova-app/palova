# Supervision de la production — qui surveille quoi

Quatre dispositifs, quatre questions différentes. Aucun ne couvre le domaine d'un autre :
c'est voulu, mais il faut savoir lequel se tait quand.

| Dispositif | Répond à la question | Où ça vit | Alerte |
|---|---|---|---|
| **UptimeRobot** | « Le site répond-il depuis l'extérieur ? » | compte UptimeRobot (offre gratuite) | email |
| **Monit** | « La machine va-t-elle bien ? » | sur la VM (`deploy/setup-monit.sh`) | email |
| **GlitchTip** | « L'application plante-t-elle ? » | app.glitchtip.com, 2 projets | email |
| **Heartbeat + watchdog** | « La sauvegarde d'hier existe-t-elle ? » | VM + GlitchTip (`deploy/backup-watchdog.sh`) | email |

## UptimeRobot

Sonde `https://api.palova.fr/health` toutes les 5 minutes, alerte sur toute réponse autre que 200.
L'adresse est publique : le verrou par mot de passe ne couvre que le frontend, pas l'API.

⚠️ **Le temps de réponse affiché (~370 ms) n'est pas un signal de lenteur.** Sur l'offre gratuite le
sondage part d'Amérique du Nord, alors que la VM est à Nuremberg — mesuré depuis la machine
elle-même, `/health` répond en 30 à 78 ms. Ne pas partir en chasse aux performances sur ce chiffre.

⚠️ Les micro-coupures de quelques minutes correspondent aux redéploiements, qui redémarrent les
conteneurs.

## Monit — l'état de la machine

Posé le 2026-08-08. C'est le seul dispositif qui regarde **la machine** et non le service.

Ce qu'il surveille, avec un cycle de 120 s :

- **Disque `/`** au-delà de 80 % d'espace ou d'inodes. C'est le risque le plus probable ici : 14 jours
  de dumps conservés, plus les images Docker qui s'empilent à chaque déploiement.
- **Charge** > 4 sur 6 min (la VM a 2 cœurs), **mémoire** > 90 %, **swap** > 50 %, **processeur**
  au-delà de 95 % pendant 20 min — des seuils tenus dans la durée, pour ne pas hurler à chaque pic.
- **Les 5 conteneurs** (`backend`, `frontend`, `caddy`, `postgres`, `redis`) via la sonde
  `/usr/local/bin/palova-check-containers.sh`.

Il coûte **11 Mo de mémoire** et redémarre avec la machine.

### (Re)poser Monit sur une VM

```bash
apt-get install -y monit
bash deploy/setup-monit.sh            # adresse lue dans MONIT_ALERT_TO de .env.prod
# ou : bash deploy/setup-monit.sh moi@exemple.fr
```

Le script génère `/etc/monit/conf.d/palova.conf` en mode 600 — il porte le mot de passe d'envoi, et
Monit refuse de démarrer si le fichier est lisible par d'autres. **Ce fichier est généré : toute
retouche à la main sera perdue au prochain passage du script.** Modifier le script, pas la config.

Les alertes partent par les `SMTP_*` (Resend), jamais par la boîte de démarchage : une alerte
technique adressée à l'exploitant est du transactionnel.

### Éprouver la chaîne d'alerte

Une supervision jamais testée ne vaut rien — c'est la leçon du watchdog de sauvegarde. La commande
exacte est rappelée à la fin de `deploy/setup-monit.sh`. En résumé : déposer un `check program` qui
échoue toujours (`/bin/false`), recharger, attendre **un cycle complet**, vérifier le mail reçu,
puis retirer le fichier de test.

⚠️ **Ne pas tester en abaissant le seuil du disque** : deux `check filesystem` sur le même chemin se
marchent dessus.

⚠️ Un `check program` affiche **« Initializing »** pendant un cycle entier après un rechargement — ne
pas conclure à une panne dans les deux minutes qui suivent.

⚠️ `monit summary`, `monit status` et les autres verbes exigent l'interface HTTP locale (posée par le
script sur `localhost:2812`). Sans elle, toutes ces commandes répondent « the monit HTTP interface is
not enabled », ce qui ressemble à une panne alors que la surveillance tourne très bien.

## Ce qui n'est surveillé par personne

- **La montée en charge avant qu'elle fasse mal** : les seuils de Monit préviennent d'une saturation
  installée, pas d'une dégradation progressive. Pour comprendre *pourquoi* ça rame un jour donné, il
  faudra poser un outil de mesure détaillée (Netdata) le temps du diagnostic, puis le retirer.
- **Les certificats** : Caddy les renouvelle seul ; un échec répété ne remonte nulle part.
- **La préprod** : aucun des quatre dispositifs ne la regarde. C'est assumé — elle peut tomber sans
  conséquence.
