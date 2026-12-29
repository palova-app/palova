#!/usr/bin/env bash
# Le club E2E est créé ENSUITE : attendre le site plateforme, même au premier passage.
set -euo pipefail
deadline=$((SECONDS + 180))
while (( SECONDS < deadline )); do
  remaining=$((deadline - SECONDS))
  attempt=$((remaining < 10 ? remaining : 10))
  if timeout "$attempt" docker exec palova-backend-1 node -e "fetch('http://localhost:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    remaining=$((deadline - SECONDS))
    if (( remaining > 0 )) && curl -fsS -o /dev/null --max-time "$((remaining < 10 ? remaining : 10))" https://preprod.palova.fr/login; then
      echo "préprod prête"
      exit 0
    fi
  fi
  remaining=$((deadline - SECONDS))
  (( remaining > 0 )) && sleep "$((remaining < 5 ? remaining : 5))"
done
echo "la préprod ne répond pas après 3 minutes" >&2
exit 1
