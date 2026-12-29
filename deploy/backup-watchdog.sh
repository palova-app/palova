#!/usr/bin/env bash
# Chien de garde des sauvegardes — pingue un heartbeat SEULEMENT si une sauvegarde
# récente ET crédible existe sur le disque. Sinon il se tait, et c'est le silence qui
# déclenche l'alerte (dead man's switch).
#
# POURQUOI UN SECOND SCRIPT, plutôt que le ping intégré à backup-db.sh :
#
#   1. Contrainte d'outil — GlitchTip plafonne l'intervalle d'un heartbeat à 32767 s
#      (~9 h 06, c'est un smallint). Un dump quotidien (86400 s) ne peut donc pas être
#      surveillé en pingant depuis le dump lui-même : le monitor passerait « Down »
#      toutes les 9 h alors que tout va bien. On découple : le dump reste quotidien,
#      le ping passe plusieurs fois par jour.
#
#   2. Meilleure supervision — ce script vérifie l'ÉTAT (« un dump frais, de taille
#      crédible, est bien là »), pas l'ÉVÉNEMENT (« le script s'est exécuté »). Un dump
#      effacé par erreur, un disque plein, un fichier tronqué : tout ça est vu ici, et
#      resterait invisible à un ping posé en fin de backup-db.sh.
#
# Installation (sur la VM) :
#   chmod +x deploy/backup-watchdog.sh
#   crontab -e →  0 5,13,21 * * *  /root/palova/deploy/backup-watchdog.sh >> /var/log/palova-backup.log 2>&1
#
#   3 passages par jour = ~90 événements/mois chez GlitchTip hébergé (quota 1000/mois,
#   chaque ping compte comme un événement). Ne PAS le passer à l'heure : 730/mois
#   mangerait le quota à eux seuls.
#
# Variables (lues depuis .env.prod, comme backup-db.sh) :
#   HEARTBEAT_URL   URL de ping du monitor Heartbeat. Vide → script inerte.
#   MAX_AGE_HOURS   âge maximum toléré du dernier dump (défaut 25 h)
set -Eeuo pipefail

PALOVA_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${PALOVA_DIR_BACKUPS:-/root/backups}"
ENV_FILE="$PALOVA_DIR/.env.prod"
MIN_SIZE=10000                      # même garde-fou que backup-db.sh

# Lecture au grep, JAMAIS `source .env.prod` : ce fichier suit la convention
# docker-compose du `$$` échappé, que bash interpréterait de travers.
read_env() {
  [ -f "$ENV_FILE" ] || return 0
  local v
  v="$(grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
  v="${v%\"}"; v="${v#\"}"
  printf '%s' "$v"
}
HEARTBEAT_URL="${HEARTBEAT_URL:-$(read_env HEARTBEAT_URL)}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-$(read_env MAX_AGE_HOURS)}"; : "${MAX_AGE_HOURS:=25}"

STAMP="$(date +%F-%H%M)"

if [ -z "$HEARTBEAT_URL" ]; then
  echo "$STAMP watchdog inerte (HEARTBEAT_URL non renseignée dans .env.prod)"
  exit 0
fi

# ---------------------------------------------------------------------------
# 1. Y a-t-il un dump ?
# ---------------------------------------------------------------------------
LAST="$(ls -t "$BACKUP_DIR"/palova-2*.dump 2>/dev/null | head -1 || true)"
if [ -z "$LAST" ]; then
  echo "$STAMP ALERTE : aucun dump dans $BACKUP_DIR — pas de ping" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 2. Est-il récent ? (le cœur du dead man's switch)
# ---------------------------------------------------------------------------
AGE_S=$(( $(date +%s) - $(stat -c %Y "$LAST") ))
AGE_H=$(( AGE_S / 3600 ))
if [ "$AGE_H" -ge "$MAX_AGE_HOURS" ]; then
  echo "$STAMP ALERTE : dernier dump vieux de ${AGE_H} h (seuil ${MAX_AGE_HOURS} h) — pas de ping" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 3. Est-il crédible ? (un fichier de 0 octet est « récent » aussi)
# ---------------------------------------------------------------------------
SIZE="$(stat -c %s "$LAST")"
if [ "$SIZE" -lt "$MIN_SIZE" ]; then
  echo "$STAMP ALERTE : dernier dump suspect ($SIZE octets) — pas de ping" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 4. Tout va bien → on donne signe de vie.
#    ⚠️ POST OBLIGATOIRE : l'endpoint heartbeat de GlitchTip répond 405 à un GET
#    (mesuré le 2026-08-04). Un `curl` sans -X POST échoue donc à CHAQUE passage,
#    le monitor n'est jamais pingué et alerte en permanence — panne d'autant plus
#    pénible qu'elle ressemble à un vrai incident. POST convient aussi à
#    healthchecks.io, qui accepte les deux méthodes.
#    Un échec du ping ne doit PAS faire échouer le script (réseau, GlitchTip HS) :
#    le monitor s'en chargera tout seul si le silence dure.
# ---------------------------------------------------------------------------
if curl -fsS -m 15 -X POST -d '' "$HEARTBEAT_URL" -o /dev/null; then
  echo "$STAMP OK ping ($(basename "$LAST"), ${AGE_H} h, $SIZE octets)"
else
  echo "$STAMP AVERTISSEMENT : sauvegarde saine mais ping injoignable" >&2
fi
