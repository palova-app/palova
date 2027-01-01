#!/usr/bin/env bash
# Test de restauration d'une sauvegarde Palova — « une sauvegarde non testée n'est pas
# une sauvegarde » (note interne « sauvegardes » §6). À lancer depuis le POSTE (git bash), pas sur la VM :
# le but est justement de prouver qu'un dump se restaure ailleurs que là où il est né.
#
# Ce que le script vérifie, dans cet ordre — chaque étape est plus exigeante que la précédente :
#   1. le fichier arrive entier            (signature PGDMP)
#   2. il se restaure                      (pg_restore, code 0 et sortie d'erreur vide)
#   3. il contient le bon nombre de lignes (comptage table par table, comparé à la source)
#   4. il contient les MÊMES DONNÉES       (empreinte md5 du contenu de chaque table)
# L'étape 4 est la seule qui prouve quelque chose : 2 et 3 passeraient encore avec des
# colonnes vidées.
#
# Usage :
#   deploy/restore-test.sh                    # récupère le dernier dump de la VM par scp
#   deploy/restore-test.sh chemin/vers.dump   # part d'un fichier local (.dump ou .dump.age)
#   KEEP=1 deploy/restore-test.sh             # garde la base restaurée pour l'inspecter
#   COMPARE_PROD=1 deploy/restore-test.sh f   # fichier + comparaison à la prod (cas du hors-site :
#                                             #   c'est LE test « VM perdue ». N'a de sens que si la
#                                             #   prod a peu bougé depuis le dump.)
#
# Variables (toutes ont un défaut sensé) :
#   PROD_HOST       root@203.0.113.20
#   PROD_SSH_KEY    chemin de la clé privée SSH (sinon config ssh par défaut)
#   PROD_CONTAINER  palova-postgres-1     (conteneur Postgres SUR LA VM, compose v2)
#   LOCAL_CONTAINER palova_postgres_1     (conteneur Postgres LOCAL, compose v1)
#   PG_USER         palovauser
#   PROD_DB         palova
#   RESTORE_DB      palova_restore        (⚠️ doit finir par _restore, garde-fou anti-écrasement)
#   AGE_IDENTITY    clé privée age, si le dump est chiffré
set -Eeuo pipefail

PROD_HOST="${PROD_HOST:-root@203.0.113.20}"
PROD_SSH_KEY="${PROD_SSH_KEY:-}"
PROD_CONTAINER="${PROD_CONTAINER:-palova-postgres-1}"
LOCAL_CONTAINER="${LOCAL_CONTAINER:-palova_postgres_1}"
PG_USER="${PG_USER:-palovauser}"
PROD_DB="${PROD_DB:-palova}"
RESTORE_DB="${RESTORE_DB:-palova_restore}"
AGE_IDENTITY="${AGE_IDENTITY:-}"
KEEP="${KEEP:-}"

# ---------------------------------------------------------------------------
# Garde-fou : on ne restaure JAMAIS par-dessus une base de travail. Le nom cible
# doit être explicitement jetable — sans ça, une faute de frappe écrase le dev.
# ---------------------------------------------------------------------------
case "$RESTORE_DB" in
  *_restore) ;;
  *) echo "REFUS : RESTORE_DB='$RESTORE_DB' doit finir par _restore (base jetable)." >&2; exit 1 ;;
esac

WORK="$(mktemp -d)"
CLEAN_DB=1
cleanup() {
  local code=$?
  rm -rf "$WORK"                      # le dump contient des données personnelles : il ne survit pas au script
  if [ -n "$CLEAN_DB" ] && [ -z "$KEEP" ]; then
    docker exec -i "$LOCAL_CONTAINER" psql -U "$PG_USER" -d postgres -q \
      -c "DROP DATABASE IF EXISTS $RESTORE_DB;" >/dev/null 2>&1 || true
  fi
  return $code
}
trap cleanup EXIT

ssh_prod() { if [ -n "$PROD_SSH_KEY" ]; then ssh -o BatchMode=yes -i "$PROD_SSH_KEY" "$PROD_HOST" "$@"; else ssh -o BatchMode=yes "$PROD_HOST" "$@"; fi; }
scp_prod() { if [ -n "$PROD_SSH_KEY" ]; then scp -o BatchMode=yes -i "$PROD_SSH_KEY" "$1" "$2"; else scp -o BatchMode=yes "$1" "$2"; fi; }

# Requête unique, appliquée des DEUX côtés : une ligne par table, avec son nombre de lignes
# et l'empreinte md5 de son contenu. Les SET figent la représentation texte des dates —
# sans eux, deux serveurs aux réglages différents produiraient des empreintes différentes
# pour des données identiques.
cat > "$WORK/fingerprint.sql" <<'SQL'
SET TimeZone TO UTC;
SET DateStyle TO ISO, YMD;
SELECT relname
    || ' lignes=' || (xpath('/row/c/text()', query_to_xml(
         format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text
    || ' md5='    || coalesce((xpath('/row/c/text()', query_to_xml(
         format('select md5(string_agg(t::text, %L order by t::text)) as c from %I.%I t', '|', schemaname, relname),
         false, true, '')))[1]::text, 'TABLE-VIDE')
FROM pg_stat_user_tables
ORDER BY relname;
SQL

# ---------------------------------------------------------------------------
# 1. Obtenir le dump
# ---------------------------------------------------------------------------
SOURCE_IS_PROD=
if [ $# -ge 1 ]; then
  SRC="$1"
  [ -f "$SRC" ] || { echo "Fichier introuvable : $SRC" >&2; exit 1; }
  cp "$SRC" "$WORK/dump.raw"
  echo "Source : fichier local $SRC"
else
  echo "Source : dernier dump de $PROD_HOST"
  REMOTE="$(ssh_prod 'ls -t /root/backups/palova-2*.dump 2>/dev/null | head -1')"
  [ -n "$REMOTE" ] || { echo "Aucun dump dans /root/backups sur la VM." >&2; exit 1; }
  echo "  -> $REMOTE"
  scp_prod "$PROD_HOST:$REMOTE" "$WORK/dump.raw"
  SOURCE_IS_PROD=1
fi

# Déchiffrement si le fichier est chiffré (hors-site avec AGE_RECIPIENT).
case "${1:-}" in
  *.age)
    [ -n "$AGE_IDENTITY" ] || { echo "Dump chiffré : renseigner AGE_IDENTITY=<clé privée age>." >&2; exit 1; }
    age -d -i "$AGE_IDENTITY" -o "$WORK/dump" "$WORK/dump.raw"
    ;;
  *) mv "$WORK/dump.raw" "$WORK/dump" ;;
esac

# ---------------------------------------------------------------------------
# 2. Le fichier est-il arrivé entier ? (le piège de juillet : PowerShell réencodait
#    le binaire en UTF-16 et le corrompait SANS erreur visible)
# ---------------------------------------------------------------------------
SIG="$(head -c 5 "$WORK/dump")"
[ "$SIG" = "PGDMP" ] || { echo "ECHEC : signature '$SIG' au lieu de PGDMP — dump corrompu." >&2; exit 1; }
echo "[1/4] Signature PGDMP OK ($(wc -c < "$WORK/dump") octets)"

# ---------------------------------------------------------------------------
# 3. Restaurer dans une base jetable
# ---------------------------------------------------------------------------
# Les NOTICE de « DROP ... IF EXISTS » sont du bruit, mais on ne jette pas stderr en bloc :
# une vraie erreur (conteneur absent, base occupée) doit rester visible.
docker exec -i "$LOCAL_CONTAINER" psql -U "$PG_USER" -d postgres -q \
  -c "DROP DATABASE IF EXISTS $RESTORE_DB;" -c "CREATE DATABASE $RESTORE_DB;" \
  >/dev/null 2>"$WORK/create.err"
grep -v '^NOTICE:' "$WORK/create.err" >&2 || true

# On pousse le dump par stdin PUIS on le pose dans le conteneur : pg_restore a besoin de
# pouvoir revenir en arrière dans le fichier, il ne sait pas lire un flux.
cat "$WORK/dump" | docker exec -i "$LOCAL_CONTAINER" sh -c \
  "cat > /tmp/r.dump && pg_restore -U $PG_USER -d $RESTORE_DB /tmp/r.dump 2>/tmp/err.txt; echo \$? > /tmp/code.txt; rm -f /tmp/r.dump"
RC="$(docker exec -i "$LOCAL_CONTAINER" sh -c 'cat /tmp/code.txt; rm -f /tmp/code.txt')"
ERR="$(docker exec -i "$LOCAL_CONTAINER" sh -c 'cat /tmp/err.txt; rm -f /tmp/err.txt')"
if [ "$RC" != "0" ] || [ -n "$ERR" ]; then
  echo "ECHEC : pg_restore code $RC" >&2
  [ -n "$ERR" ] && printf '%s\n' "$ERR" | head -20 >&2
  exit 1
fi
echo "[2/4] pg_restore OK (code 0, aucun avertissement)"

# ---------------------------------------------------------------------------
# 4. Relever l'empreinte du restauré, et celle de la source si elle est joignable
# ---------------------------------------------------------------------------
docker exec -i "$LOCAL_CONTAINER" psql -U "$PG_USER" -d "$RESTORE_DB" -t -A -q \
  < "$WORK/fingerprint.sql" > "$WORK/fp_restore.txt"

TABLES="$(wc -l < "$WORK/fp_restore.txt")"
ROWS="$(sed 's/.* lignes=\([0-9]*\) .*/\1/' "$WORK/fp_restore.txt" | awk '{s+=$1} END {print s+0}')"
echo "[3/4] Restauré : $TABLES tables, $ROWS lignes"

if [ -z "$SOURCE_IS_PROD" ] && [ -z "$COMPARE_PROD" ]; then
  echo "[4/4] Pas de comparaison : la source n'est pas la prod (dump de fichier)."
  echo "      Relancer avec COMPARE_PROD=1 pour confronter quand même le contenu à la prod"
  echo "      (c'est le test qui compte pour un dump venu du hors-site)."
  echo
  echo "OK — le dump se restaure. Contenu NON confronté à une référence."
  exit 0
fi

ssh_prod "cat | docker exec -i $PROD_CONTAINER psql -U $PG_USER -d $PROD_DB -t -A -q" \
  < "$WORK/fingerprint.sql" > "$WORK/fp_prod.txt"

if diff -u "$WORK/fp_prod.txt" "$WORK/fp_restore.txt" > "$WORK/diff.txt"; then
  echo "[4/4] Contenu IDENTIQUE à la prod (lignes + md5, table par table)"
  echo
  echo "OK — restauration prouvée sur $TABLES tables / $ROWS lignes."
  echo "Penser à dater ce test en bas de note interne « sauvegardes »."
else
  echo "[4/4] ECART detecte entre la prod et le restauré :" >&2
  head -40 "$WORK/diff.txt" >&2
  echo >&2
  echo "NB : un écart sur une table qui BOUGE en continu (sessions, notifications) est" >&2
  echo "attendu si la prod a vécu depuis le dump — comparer les dates avant de conclure." >&2
  exit 1
fi
