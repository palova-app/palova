#!/bin/bash
# Test de restauration MENSUEL, sur la VM de prod elle-meme (cron /etc/cron.d/palova-test-restauration).
# Restaure la derniere sauvegarde dans un Postgres JETABLE (conteneur sans port expose, supprime a la
# fin), puis compare le nombre de lignes table par table a la base en ligne (lecture seule).
# Ecrit UNE ligne de resultat dans /var/log/palova-restore-test.log, lue par etat-prod.sh.
#
# Ce test prouve que le fichier se restaure et n'est pas tronque. Il ne remplace pas
# deploy/restore-test.sh lance depuis le poste, qui prouve qu'il se restaure AILLEURS.
#
# Variables : BACKUP_DIR (/root/backups), LIVE (conteneur postgres en ligne, detecte), LOG.
set -uo pipefail
BACKUP_DIR="${BACKUP_DIR:-/root/backups}"
LOG="${LOG:-/var/log/palova-restore-test.log}"
LIVE="${LIVE:-$(docker ps --format '{{.Names}}' | grep -m1 postgres)}"
TMP=pg-restore-test
IMG=$(docker inspect --format '{{.Config.Image}}' "$LIVE" 2>/dev/null || echo postgres:16-alpine)
now() { date '+%Y-%m-%d %H:%M'; }
fin() { echo "$(now) $1" >> "$LOG"; echo "$1"; docker rm -f -v "$TMP" >/dev/null 2>&1; exit "${2:-0}"; }

dump=$(ls -t "$BACKUP_DIR"/palova-*.dump 2>/dev/null | head -1)
[ -n "$dump" ] || fin "ECHEC : aucune sauvegarde trouvee dans $BACKUP_DIR" 1
[ "$(head -c 5 "$dump")" = "PGDMP" ] || fin "ECHEC : $(basename "$dump") n'est pas un dump valide (signature)" 1

docker rm -f -v "$TMP" >/dev/null 2>&1
docker run -d --name "$TMP" --network none --cpus 1 --memory 1g -e POSTGRES_USER=palovauser -e POSTGRES_PASSWORD=jetable \
  -e POSTGRES_DB=palova_restore "$IMG" >/dev/null || fin "ECHEC : impossible de lancer le Postgres jetable" 1
for i in $(seq 1 30); do docker exec "$TMP" pg_isready -U palovauser -d palova_restore >/dev/null 2>&1 && break; sleep 2; done

err=$(docker exec -i "$TMP" pg_restore -U palovauser -d palova_restore --no-owner --no-privileges < "$dump" 2>&1 >/dev/null)
rc=$?
[ $rc -eq 0 ] && [ -z "$err" ] || fin "ECHEC : pg_restore code $rc sur $(basename "$dump") : $(echo "$err" | head -2 | tr '\n' ' ')" 1

COUNT="SELECT relname, n FROM (SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint AS n
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname = 'public') x ORDER BY 1;"
restaure=$(docker exec -i "$TMP" psql -U palovauser -d palova_restore -At -F ' ' -c "$COUNT")
enligne=$(docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' "$LIVE" psql -U palovauser -d palova -At -F ' ' -c "$COUNT")
tables=$(echo "$restaure" | grep -c .)
lignes=$(echo "$restaure" | awk '{s+=$2} END{print s+0}')
[ "$tables" -gt 0 ] && [ "$lignes" -gt 0 ] || fin "ECHEC : base restauree vide ($tables tables, $lignes lignes)" 1
manquantes=$(join -v2 <(echo "$restaure" | cut -d' ' -f1) <(echo "$enligne" | cut -d' ' -f1) | wc -l)
ecarts=$(join <(echo "$restaure") <(echo "$enligne") | awk '$2!=$3' | wc -l)

msg="OK : $(basename "$dump") restauree, $tables tables / $lignes lignes"
[ "$manquantes" -gt 0 ] && fin "ECHEC : $manquantes table(s) de la prod absentes de la sauvegarde ($msg)" 1
fin "$msg ; $ecarts table(s) ont bouge depuis la sauvegarde (activite normale)"
