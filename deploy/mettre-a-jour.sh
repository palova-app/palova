#!/usr/bin/env bash
# Met à jour une installation de Palova (docs/INSTALLER.md).
#
#   sudo bash deploy/mettre-a-jour.sh              dernière version : sauvegarde, code, reconstruction
#   sudo bash deploy/mettre-a-jour.sh --reglages   applique une modification de .env.prod, même version
set -euo pipefail

cd "$(dirname "$0")/.."
[ -f .env.prod ] || { echo "ARRÊT : .env.prod introuvable. Installer d'abord : bash deploy/installer.sh" >&2; exit 1; }
dc() { docker compose --env-file .env.prod -f docker-compose.prod.yml "$@"; }

if [ "${1:-}" != "--reglages" ]; then
  echo ">>> Sauvegarde avant mise à jour"
  bash deploy/backup-db.sh
  echo ">>> Nouvelle version"
  # --ff-only : s'arrête si le code a été modifié ici, au lieu de mélanger les deux versions.
  git pull --ff-only
fi

# Construire AVANT de redémarrer : si la construction échoue, l'ancienne version reste en ligne.
echo ">>> Construction"
# L'un après l'autre : les deux à la fois saturent la mémoire d'un petit serveur.
dc build backend
dc build frontend
echo ">>> Redémarrage (la base est mise à niveau au démarrage)"
dc up -d
# Le fichier de Caddy est monté tel quel : un changement n'est vu qu'après un redémarrage.
dc restart caddy

echo ">>> Nettoyage des anciennes versions"
docker image prune -f >/dev/null
docker builder prune -f --filter until=72h >/dev/null
dc ps
