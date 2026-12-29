#!/usr/bin/env bash
# Déploie la dernière version sur la VM : récupère le code, rebuild, relance.
# Usage (sur la VM, à la racine du repo) :  bash deploy/deploy.sh
set -euo pipefail

cd "$(dirname "$0")/.."

before=$(git rev-parse HEAD)
# Plus de préprod depuis le 2026-12-14 (serveur supprimé, coût) : le contrôle « parcours
# navigateur réussis en préprod » (deploy/check-e2e.sh) n'est plus appelé.
echo ">>> git fetch"
git fetch origin main
sha=$(git rev-parse origin/main)

echo ">>> mise à jour vers $sha"
git merge --ff-only "$sha"

echo ">>> rebuild + restart"
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build

# `up -d` ne recrée pas Caddy (son image ne change pas) : une modification de son fichier
# de configuration ne serait JAMAIS prise en compte. Et un `caddy reload` ne suffit pas : le
# fichier est monté seul, git le remplace par un nouveau fichier, et le conteneur continue de
# voir l'ancien. D'où un redémarrage — seulement quand le fichier a changé (quelques secondes
# d'interruption). Constaté le 2026-09-30 en préparant la session HttpOnly (/api par hôte).
if ! git diff --quiet "$before" HEAD -- Caddyfile; then
  echo ">>> Caddyfile modifié : redémarrage de Caddy"
  docker compose --env-file .env.prod -f docker-compose.prod.yml restart caddy
fi

echo ">>> nettoyage des images inutilisées"
docker image prune -f

# Le cache de build, lui, n'était purgé par PERSONNE : il a atteint 23 Go en quelques
# semaines (2026-08-04, disque à 79 %) pendant que `image prune` ne récupérait rien —
# les images, elles, sont toutes actives. On garde 3 jours de cache pour que les
# builds proches restent rapides, et on jette le reste à chaque déploiement.
echo ">>> nettoyage du cache de build (> 3 jours)"
docker builder prune -f --filter until=72h

echo ">>> état des services"
docker compose --env-file .env.prod -f docker-compose.prod.yml ps
