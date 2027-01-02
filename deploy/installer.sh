#!/usr/bin/env bash
# Installe Palova sur VOTRE serveur et VOTRE domaine. Guide complet : docs/INSTALLER.md
#
#   sudo bash deploy/installer.sh
#
# Pose quelques questions, génère les secrets, écrit tous les réglages dans .env.prod, construit
# et démarre l'application, crée le compte administrateur, programme la sauvegarde quotidienne.
#
# Peut être relancé sans danger : un .env.prod existant est gardé tel quel, le compte
# administrateur déjà créé aussi, et aucune donnée n'est effacée.
#
# Sans clavier (essai automatique) : donner les réponses en variables d'environnement
# (PALOVA_DOMAIN, ACME_EMAIL, OPERATOR_NAME, OPERATOR_CONTACT_EMAIL, OPERATOR_HOSTING, SMTP_*,
# SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD) avec NON_INTERACTIF=1.
set -euo pipefail

cd "$(dirname "$0")/.."
ENV_FILE=.env.prod
NON_INTERACTIF="${NON_INTERACTIF:-}"

titre() { printf '\n=== %s\n' "$*"; }
info()  { printf '    %s\n' "$*"; }
alerte() { printf '  ! %s\n' "$*" >&2; }
stop()  { printf '\nARRÊT : %s\n' "$*" >&2; exit 1; }

dc() { docker compose --env-file "$ENV_FILE" -f docker-compose.prod.yml "$@"; }

# demander VARIABLE "question" [défaut] [facultatif] — garde la valeur déjà fournie par l'environnement.
demander() {
  local nom="$1" question="$2" defaut="${3:-}" facultatif="${4:-}" rep=""
  if [ -n "${!nom:-}" ]; then return 0; fi
  if [ -n "$NON_INTERACTIF" ]; then
    [ -n "$defaut" ] || [ -n "$facultatif" ] || stop "$nom manque (NON_INTERACTIF=1)"
    printf -v "$nom" '%s' "$defaut"; return 0
  fi
  while :; do
    if [ -n "$defaut" ]; then read -rp "  $question [$defaut] : " rep; else read -rp "  $question : " rep; fi
    rep="${rep:-$defaut}"
    if [ -n "$rep" ] || [ -n "$facultatif" ]; then break; fi
  done
  printf -v "$nom" '%s' "$rep"
}

oui() { # oui "question" -> vrai par défaut
  local rep=""
  [ -n "$NON_INTERACTIF" ] && return 0
  read -rp "  $1 [O/n] : " rep
  case "$rep" in [nN]*) return 1 ;; *) return 0 ;; esac
}

aleatoire() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# $ " \ et ` ne survivent qu'entre apostrophes : une valeur qui a les deux n'est pas représentable.
accepter() {
  case "$2" in *"'"*) case "$2" in *[\$\"\\\`]*)
    stop "$1 contient à la fois une apostrophe et l'un des caractères \$ \" \\ \` : choisissez une autre valeur." ;;
  esac ;; esac
}

# Une valeur écrite dans .env.prod, telle que Docker la relira à l'identique.
valeur() {
  case "$1" in
    *[\$\"\\\`]*) printf "'%s'" "$1" ;;
    *[!A-Za-z0-9_@%+=:,./-]*) printf '"%s"' "$1" ;;
    *) printf '%s' "$1" ;;
  esac
}

ligne() { printf '%s=%s\n' "$1" "$(valeur "${2:-}")"; }

# ---------------------------------------------------------------------------
titre "1/6 Vérification du serveur"
# ---------------------------------------------------------------------------
[ "$(uname -s)" = "Linux" ] || stop "ce script s'exécute sur le serveur (Linux)."
[ "$(id -u)" = "0" ] || stop "à lancer en administrateur : sudo bash deploy/installer.sh"

mem_mo=$(awk '/^(MemTotal|SwapTotal):/ {s+=$2} END {print int(s/1024)}' /proc/meminfo)
disque_go=$(df -Pk . | awk 'NR==2 {print int($4/1048576)}')
info "Mémoire (échange compris) : ${mem_mo} Mo — disque libre : ${disque_go} Go"
[ "$disque_go" -ge 12 ] || stop "il faut au moins 12 Go libres (40 Go conseillés)."
# Un serveur « 4 Go » en montre environ 3,8 : assez pour construire à vide, trop juste pour une mise
# à jour, où le site tourne pendant la construction (près de 1 Go de plus). D'où l'échange proposé.
if [ "$mem_mo" -lt 5800 ]; then
  alerte "mémoire un peu juste : la construction du site ou une mise à jour pourrait s'arrêter en route."
  if [ -e /swapfile ]; then
    alerte "/swapfile existe déjà : laissé tel quel."
  elif [ "$disque_go" -lt 16 ]; then
    alerte "pas assez de place sur le disque pour ajouter de la mémoire d'échange : on continue sans."
  elif oui "Ajouter 4 Go de mémoire d'échange sur le disque (/swapfile) ?"; then
    if fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
      grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
      info "Mémoire d'échange ajoutée."
    else
      swapoff /swapfile 2>/dev/null || true; rm -f /swapfile; alerte "impossible ici : on continue sans."
    fi
  fi
fi

command -v curl >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null; }
if ! command -v docker >/dev/null 2>&1; then
  info "Installation de Docker (script officiel get.docker.com)…"
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || stop "il manque « docker compose » (version 2). Voir https://docs.docker.com/engine/install/"
docker info >/dev/null 2>&1 || stop "Docker est installé mais ne répond pas (systemctl start docker)."

# ---------------------------------------------------------------------------
titre "2/6 Réglages"
# ---------------------------------------------------------------------------
if [ -f "$ENV_FILE" ]; then
  info "$ENV_FILE existe déjà : gardé tel quel."
  grep -qE '^PALOVA_DOMAIN=.+' "$ENV_FILE" || stop "PALOVA_DOMAIN est vide dans $ENV_FILE : le remplir, puis relancer."
else
  info "Le domaine peut être un sous-domaine, par exemple padel.monclub.fr, si monclub.fr"
  info "sert déjà à un autre site. Chaque club sera à <club>.<domaine>."
  demander PALOVA_DOMAIN "Domaine"
  PALOVA_DOMAIN="$(printf '%s' "$PALOVA_DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')"
  printf '%s' "$PALOVA_DOMAIN" | grep -qE '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' || stop "domaine invalide : $PALOVA_DOMAIN"
  case "$PALOVA_DOMAIN" in
    palova.fr|*.palova.fr|palova.app|*.palova.app) stop "ce domaine est le nôtre : indiquez le vôtre." ;;
  esac

  demander OPERATOR_NAME "Qui exploite ce site (nom du club ou de la société)"
  demander OPERATOR_CONTACT_EMAIL "Adresse mail de contact, affichée sur le site"
  printf '%s' "$OPERATOR_CONTACT_EMAIL" | grep -qE '^[^@ ]+@[^@ ]+\.[^@ ]+$' || stop "adresse mail invalide : $OPERATOR_CONTACT_EMAIL"
  demander ACME_EMAIL "Adresse mail pour les certificats HTTPS" "$OPERATOR_CONTACT_EMAIL"
  demander OPERATOR_HOSTING "Hébergeur du serveur, nom et adresse (obligatoire dans les mentions légales)" "" facultatif

  info ""
  info "Envoi des mails : indispensable, un joueur reçoit un code pour créer son compte."
  info "Laisser le serveur vide pour le régler plus tard dans $ENV_FILE."
  demander SMTP_HOST "Serveur d'envoi (SMTP)" "" facultatif
  if [ -n "$SMTP_HOST" ]; then
    demander SMTP_PORT "Port" 587
    demander SMTP_USER "Identifiant" "" facultatif
    if [ -z "${SMTP_PASS:-}" ] && [ -z "$NON_INTERACTIF" ]; then read -rsp "  Mot de passe (ne s'affiche pas) : " SMTP_PASS; echo; fi
    demander SMTP_SENDER "Adresse d'expédition (autorisée par ce serveur)" "noreply@$PALOVA_DOMAIN"
  fi
  expediteur="$(printf '%s' "$OPERATOR_NAME" | tr -d ',;:<>()@"')"

  accepter "Le nom" "$OPERATOR_NAME"; accepter "L'hébergeur" "${OPERATOR_HOSTING:-}"
  accepter "Le mot de passe des mails" "${SMTP_PASS:-}"; accepter "L'identifiant des mails" "${SMTP_USER:-}"

  ancien_umask="$(umask)"; umask 077
  tmp="$(mktemp "$ENV_FILE.XXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  {
    echo "# Réglages de cette installation de Palova — créé par deploy/installer.sh le $(date +%F)."
    echo "# Contient des mots de passe : ne jamais le publier, le sauvegarder à part."
    echo "# Après une modification : bash deploy/mettre-a-jour.sh --reglages"
    echo "# Un mot de passe qui contient \$ s'écrit entre apostrophes : 'mon\$mot'"
    echo
    echo "# Domaine et exploitant (textes légaux : dossier exploitant/)"
    ligne PALOVA_DOMAIN "$PALOVA_DOMAIN"
    ligne ACME_EMAIL "$ACME_EMAIL"
    ligne OPERATOR_NAME "$OPERATOR_NAME"
    ligne OPERATOR_CONTACT_EMAIL "$OPERATOR_CONTACT_EMAIL"
    ligne OPERATOR_HOSTING "${OPERATOR_HOSTING:-}"
    echo "# Lien « Code source » du pied de page. Vide = le dépôt public de Palova."
    echo "# Vous avez modifié le code ? La licence (AGPL-3.0) demande d'indiquer ici VOTRE dépôt."
    ligne SOURCE_CODE_URL "${SOURCE_CODE_URL:-}"
    ligne CADDY_OPTIONS "${CADDY_OPTIONS:-}"
    echo
    echo "# Secrets générés. ⚠️ Ne plus changer : POSTGRES_PASSWORD fermerait la base."
    ligne POSTGRES_PASSWORD "$(aleatoire 16)"
    ligne JWT_SECRET "$(aleatoire 48)"
    echo
    echo "# Mails"
    ligne SMTP_HOST "$SMTP_HOST"
    ligne SMTP_PORT "${SMTP_PORT:-587}"
    ligne SMTP_USER "${SMTP_USER:-}"
    ligne SMTP_PASS "${SMTP_PASS:-}"
    ligne SMTP_FROM "$expediteur <${SMTP_SENDER:-noreply@$PALOVA_DOMAIN}>"
    ligne API_PUBLIC_URL "https://api.$PALOVA_DOMAIN"
    echo "# Demandes de support des clubs et du formulaire de contact"
    ligne SUPPORT_FALLBACK_EMAIL "$OPERATOR_CONTACT_EMAIL"
    echo "GITHUB_SUPPORT_TOKEN="
    echo "GITHUB_SUPPORT_REPO="
    echo
    echo "# Notifications sur téléphone (clés générées à l'installation, ne plus changer)"
    echo "VAPID_PUBLIC_KEY="
    echo "VAPID_PRIVATE_KEY="
    ligne VAPID_SUBJECT "mailto:$OPERATOR_CONTACT_EMAIL"
    echo
    echo "# Paiement en ligne (facultatif) : docs/INSTALLER.md, partie Stripe"
    echo "STRIPE_SECRET_KEY="
    echo "STRIPE_WEBHOOK_SECRET="
    echo "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY="
    echo "STRIPE_BILLING_WEBHOOK_SECRET="
    echo
    echo "# Un club peut-il se créer tout seul ? Vide = non, l'administrateur les crée. on = oui."
    echo "CLUB_SELF_SIGNUP="
    echo "# Identifiant et mot de passe demandés à l'entrée du site. Vides = site ouvert."
    echo "SITE_USER="
    echo "SITE_PASS="
    echo
    echo "# Copie des sauvegardes ailleurs que sur ce serveur : voir docs/INSTALLER.md, partie 8"
    echo "OFFSITE_SCP_DEST="
    echo "OFFSITE_SCP_PORT=23"
    echo "OFFSITE_RCLONE_REMOTE="
    echo
    echo "# Suivi des erreurs et mesure d'audience (facultatifs)"
    echo "GLITCHTIP_DSN="
    echo "NEXT_PUBLIC_GLITCHTIP_DSN="
    echo "NEXT_PUBLIC_GA_ID="
  } > "$tmp"
  mv "$tmp" "$ENV_FILE"; trap - EXIT; umask "$ancien_umask"
  info "Réglages écrits dans $(pwd)/$ENV_FILE"
fi

lire() { grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -E "s/^(['\"])(.*)\1\$/\2/"; }
domaine="$(lire PALOVA_DOMAIN)"

# Les adresses doivent mener ici AVANT la mise en route : sans elles, pas de certificat HTTPS.
if [ "$(lire CADDY_OPTIONS)" != "local_certs" ]; then
  manque=""
  for h in "$domaine" "api.$domaine" "essai-$(aleatoire 3).$domaine"; do
    ip="$(getent ahosts "$h" 2>/dev/null | awk 'NR==1 {print $1}' || true)"
    if [ -n "$ip" ]; then info "$h -> $ip"; else alerte "$h ne mène nulle part"; manque=1; fi
  done
  if [ -n "$manque" ]; then
    alerte "Créer chez votre bureau d'enregistrement : $domaine et *.$domaine vers l'adresse IP de ce serveur."
    if [ -z "$NON_INTERACTIF" ]; then
      read -rp "  Continuer quand même ? Le site ne s'ouvrira qu'une fois ces adresses créées. [o/N] : " rep
      case "$rep" in [oO]*) ;; *) stop "relancer ce script une fois les adresses créées : vos réponses sont gardées." ;; esac
    fi
  fi
fi

# ---------------------------------------------------------------------------
titre "3/6 Construction (5 à 20 minutes selon le serveur)"
# ---------------------------------------------------------------------------
dc build backend
if [ -z "$(lire VAPID_PUBLIC_KEY)" ]; then
  cles="$(dc run --rm --no-deps -T backend node -e "const k=require('web-push').generateVAPIDKeys();console.log('CLES '+k.publicKey+' '+k.privateKey)" | awk '/^CLES / {print $2, $3}')"
  if [ -n "$cles" ]; then
    sed -i -E "s|^VAPID_PUBLIC_KEY=.*|VAPID_PUBLIC_KEY=${cles% *}|; s|^VAPID_PRIVATE_KEY=.*|VAPID_PRIVATE_KEY=${cles#* }|" "$ENV_FILE"
  else
    alerte "clés de notification non générées : les notifications sur téléphone resteront éteintes."
  fi
fi
dc build frontend

# ---------------------------------------------------------------------------
titre "4/6 Démarrage"
# ---------------------------------------------------------------------------
dc up -d
dc ps

# ---------------------------------------------------------------------------
titre "5/6 Compte administrateur"
# ---------------------------------------------------------------------------
deja="$(dc exec -T postgres psql -U palovauser -d palova -tAc 'select count(*) from users where is_super_admin' | tr -d '[:space:]')"
if [ "${deja:-0}" != "0" ]; then
  info "Déjà créé : gardé tel quel."
else
  demander SUPERADMIN_EMAIL "Adresse mail de l'administrateur" "$(lire OPERATOR_CONTACT_EMAIL)"
  if [ -z "${SUPERADMIN_PASSWORD:-}" ]; then
    [ -z "$NON_INTERACTIF" ] || stop "SUPERADMIN_PASSWORD manque (NON_INTERACTIF=1)"
    while :; do
      read -rsp "  Mot de passe (12 caractères au moins, ne s'affiche pas) : " SUPERADMIN_PASSWORD; echo
      [ "${#SUPERADMIN_PASSWORD}" -ge 12 ] || { alerte "trop court"; continue; }
      read -rsp "  Encore une fois : " encore; echo
      [ "$SUPERADMIN_PASSWORD" = "$encore" ] && break
      alerte "les deux ne sont pas identiques"
    done
  fi
  # Transmis au conteneur le temps de la commande : il n'est écrit dans aucun fichier.
  export SUPERADMIN_EMAIL SUPERADMIN_PASSWORD
  dc exec -T -e SUPERADMIN_EMAIL -e SUPERADMIN_PASSWORD backend npm run --silent db:seed
fi

# ---------------------------------------------------------------------------
titre "6/6 Sauvegarde quotidienne"
# ---------------------------------------------------------------------------
if [ -e /etc/cron.d/palova-sauvegarde ]; then
  info "Déjà programmée."
elif [ -d /etc/cron.d ]; then
  if oui "Sauvegarder la base et les images chaque nuit à 3 h dans /root/backups ?"; then
    printf '# Sauvegarde quotidienne de Palova (docs/INSTALLER.md)\nPATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n0 3 * * * root bash "%s/deploy/backup-db.sh" >> /var/log/palova-backup.log 2>&1\n' "$(pwd)" > /etc/cron.d/palova-sauvegarde
    chmod 644 /etc/cron.d/palova-sauvegarde
    info "Programmée. Elle reste sur ce serveur : pensez à une copie ailleurs (docs/INSTALLER.md)."
  fi
else
  alerte "cron absent (apt-get install cron), puis relancer ce script pour programmer la sauvegarde."
fi

# « Installé » ne se dit qu'une fois le site ouvert pour de bon, à travers Caddy et son certificat.
info ""
info "Ouverture du site (jusqu'à une minute)…"
ouvert=""
for _ in $(seq 20); do
  code="$(curl -ks -m 10 -o /dev/null -w '%{http_code}' --resolve "$domaine:443:127.0.0.1" "https://$domaine/login" || true)"
  case "$code" in 2??|3??|401) ouvert=1; break ;; esac # 401 = SITE_USER/SITE_PASS
  sleep 3
done
if [ -n "$ouvert" ]; then
  printf '\nPalova est installé.\n\n'
else
  printf '\nTout est en place, mais le site ne répond pas encore.\n\n'
  alerte "Vérifier que $domaine mène à ce serveur et que les ports 80 et 443 sont ouverts."
  alerte "Le détail : docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=30 caddy"
fi
info "Site            : https://$domaine"
info "Administration  : https://$domaine/superadmin"
info "Créer un club   : https://$domaine/superadmin/clubs/new"
info "Textes légaux   : à déposer dans $(pwd)/exploitant (voir LISEZMOI.md)"
[ -n "$(lire SMTP_HOST)" ] || alerte "aucun envoi de mail réglé : les joueurs ne peuvent pas créer de compte."
info "La première ouverture prend quelques secondes : le certificat HTTPS est créé à ce moment-là."
