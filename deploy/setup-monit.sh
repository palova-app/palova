#!/bin/bash
#
# Pose (ou repose) la supervision de la MACHINE de prod avec Monit.
#
# Ce que ça surveille : disque, mémoire, charge, processeur, et les 5 conteneurs.
# Ce que ça ne surveille PAS : que le site réponde depuis l'extérieur — c'est le rôle
# d'UptimeRobot ; et que la sauvegarde tourne — c'est celui de backup-watchdog.sh.
# Vue d'ensemble : note interne « supervision »
#
# Prérequis : apt-get install -y monit
# Usage     : bash deploy/setup-monit.sh [adresse@destinataire]
#             sans argument, l'adresse est lue dans MONIT_ALERT_TO de .env.prod
#
# Les identifiants d'envoi sont lus dans .env.prod et écrits dans un fichier en 600.
# Ce script ne les affiche jamais.
#
set -euo pipefail

ENVF="${ENVF:-/root/palova/.env.prod}"

if [ ! -r "$ENVF" ]; then
  echo "ERREUR : $ENVF illisible. Lancer ce script en root sur la VM de prod." >&2
  exit 1
fi

val() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | sed 's/^"//; s/"$//'; }

ALERT_TO="${1:-$(val MONIT_ALERT_TO)}"
if [ -z "$ALERT_TO" ]; then
  echo "ERREUR : aucun destinataire. Passer l'adresse en argument, ou poser" >&2
  echo "         MONIT_ALERT_TO=... dans $ENVF" >&2
  exit 1
fi

SMTP_HOST=$(val SMTP_HOST)
SMTP_PORT=$(val SMTP_PORT)
SMTP_USER=$(val SMTP_USER)
SMTP_PASS=$(val SMTP_PASS)
SMTP_FROM_RAW=$(val SMTP_FROM)

# "Palova <noreply@palova.fr>" -> noreply@palova.fr (Monit veut une adresse nue)
if echo "$SMTP_FROM_RAW" | grep -q '<'; then
  SMTP_FROM=$(echo "$SMTP_FROM_RAW" | sed 's/.*<//; s/>.*//')
else
  SMTP_FROM="$SMTP_FROM_RAW"
fi

if [ -z "$SMTP_HOST" ] || [ -z "$SMTP_PASS" ]; then
  echo "ERREUR : identifiants d'envoi introuvables dans $ENVF" >&2
  exit 1
fi

# 465 = TLS implicite, tout le reste = STARTTLS.
if [ "$SMTP_PORT" = "465" ]; then TLSLINE="using ssl"; else TLSLINE="using tls"; fi

echo "Envoi      : $SMTP_HOST:$SMTP_PORT ($TLSLINE), expéditeur $SMTP_FROM"
echo "Destinataire : $ALERT_TO"

# --- Sonde des conteneurs -------------------------------------------------
cat > /usr/local/bin/palova-check-containers.sh <<'SCRIPT'
#!/bin/bash
# Sortie 0 = les 5 conteneurs de la prod tournent. Sortie 1 = au moins un est mort.
attendus="palova-backend-1 palova-frontend-1 palova-caddy-1 palova-postgres-1 palova-redis-1"
manquants=""
for c in $attendus; do
  etat=$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null || echo absent)
  [ "$etat" = "true" ] || manquants="$manquants $c"
done
if [ -n "$manquants" ]; then
  echo "Conteneur(s) arrêté(s) ou absent(s) :$manquants"
  exit 1
fi
echo "Les 5 conteneurs tournent"
exit 0
SCRIPT
chmod +x /usr/local/bin/palova-check-containers.sh

# --- Partie portant les secrets (heredoc interprété) ----------------------
cat > /etc/monit/conf.d/palova.conf <<CONF
# Supervision de la MACHINE de prod Palova. Fichier GÉNÉRÉ par deploy/setup-monit.sh
# — ne pas éditer à la main, les retouches seraient perdues au prochain passage.

set mailserver $SMTP_HOST port $SMTP_PORT
    username "$SMTP_USER" password "$SMTP_PASS"
    $TLSLINE

set mail-format {
  from: $SMTP_FROM
  subject: [Palova prod] \$SERVICE : \$EVENT
  message: \$EVENT sur \$SERVICE (machine \$HOST), le \$DATE.

\$DESCRIPTION

-- Monit, sur la VM de production
}

# 'not on instance' : pas de mail à chaque redémarrage de Monit lui-même.
set alert $ALERT_TO not on { instance, action }
CONF

# --- Règles (heredoc littéral : les \$ de Monit restent intacts) -----------
cat >> /etc/monit/conf.d/palova.conf <<'CONF2'

# Sans cette interface locale, toute commande `monit <verbe>` répond
# « HTTP interface is not enabled » et on croit à une panne. Localhost seulement.
set httpd port 2812 and
    use address localhost
    allow localhost

check system $HOST
  # 2 cœurs : une charge de 4 = deux fois la capacité, tenue 6 min.
  if loadavg (5min) > 4 for 3 cycles then alert
  if memory usage > 90% for 5 cycles then alert
  if swap usage > 50% for 5 cycles then alert
  # 20 min de processeur au plafond : ce n'est plus un pic, c'est un problème.
  if cpu usage (user) > 95% for 10 cycles then alert

check filesystem disque with path /
  # Le risque n°1 ici : 14 jours de sauvegardes + les images Docker qui s'empilent.
  if space usage > 80% then alert
  if inode usage > 80% then alert

check program conteneurs with path "/usr/local/bin/palova-check-containers.sh"
  if status != 0 for 2 cycles then alert
CONF2

# Le fichier porte le mot de passe d'envoi : Monit refuse de démarrer s'il est lisible
# par d'autres.
chmod 600 /etc/monit/conf.d/palova.conf

echo "--- Vérification de la syntaxe :"
monit -t

systemctl restart monit
sleep 5
echo "--- État (un « check program » reste Initializing pendant un cycle entier) :"
monit summary || true

cat <<'FIN'

--- Pour éprouver la chaîne d'alerte (à faire au moins une fois) :

  printf 'check program TEST-ALERTE with path "/bin/false"\n  if status != 0 then alert\n' \
    > /etc/monit/conf.d/zz-test.conf
  monit reload && sleep 130 && monit summary        # TEST-ALERTE doit passer en « Status failed »
  rm /etc/monit/conf.d/zz-test.conf && monit reload # puis vérifier le mail reçu

⚠️ Ne PAS tester en abaissant le seuil du disque : deux « check filesystem » sur le même
chemin se marchent dessus. Un « check program » qui échoue toujours est sans effet de bord.
FIN
