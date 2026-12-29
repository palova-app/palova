#!/usr/bin/env bash
# Refuse de laisser partir en prod une version dont les « Parcours navigateur » n'ont pas RÉUSSI
# sur la préprod. Usage : bash deploy/check-e2e.sh <sha>   (code 0 = autorisé)
#
# ⚠️ Jeton ABSENT ou GitHub INJOIGNABLE ⇒ refus aussi : un blocage qui s'ouvre tout seul quand il
#    ne sait pas ne protège rien. Échappatoire unique et explicite : FORCE_DEPLOY=1.
# ⚠️ Le nom « Parcours navigateur » est celui du job dans .github/workflows/ci.yml.
set -euo pipefail

sha="${1:?sha manquant}"
repo="votre-compte/palova"
token_file="${PALOVA_GH_TOKEN_FILE:-/root/.palova-gh-token}"

if [ "${FORCE_DEPLOY:-}" = "1" ]; then
  echo "⚠️  FORCE_DEPLOY=1 : parcours navigateur NON vérifiés pour $sha." >&2
  exit 0
fi

if [ ! -s "$token_file" ]; then
  echo "Refus : jeton GitHub absent ($token_file). Cf. docs/routine-mise-en-ligne.md." >&2
  echo "Pour passer outre en connaissance de cause : FORCE_DEPLOY=1 bash deploy/deploy.sh" >&2
  exit 1
fi

injoignable() {
  echo "Refus : GitHub injoignable, impossible de vérifier les parcours de $sha." >&2
  echo "Pour passer outre en connaissance de cause : FORCE_DEPLOY=1 bash deploy/deploy.sh" >&2
  exit 1
}
gh_get() {
  curl -fsS --max-time 20 \
    -H "Authorization: Bearer $(tr -d '\r\n ' < "$token_file")" \
    -H "Accept: application/vnd.github+json" "$1"
}

script_dir="$(cd "$(dirname "$0")" && pwd)"

# ⚠️ Par l'API Actions et non `check-runs` (2026-12-04) : une clé fine-grained ne peut pas
# recevoir le droit « Checks », seulement « Actions : lecture ». On lit les passages du commit,
# puis leurs jobs, et `check_e2e_verdict.py` les juge comme des checks.
# Lit le verdict courant des parcours de $sha (success / absent / en-cours / échec).
lire_verdict() {
  local runs ids pages="" page id
  runs=$(gh_get "https://api.github.com/repos/$repo/actions/runs?head_sha=$sha&per_page=50") || injoignable
  ids=$(printf '%s' "$runs" | python3 "$script_dir/check_e2e_verdict.py" --run-ids) || injoignable
  for id in $ids; do
    page=$(gh_get "https://api.github.com/repos/$repo/actions/runs/$id/jobs?per_page=100") || injoignable
    pages="${pages:+$pages,}$page"
  done
  printf '%s' "{\"jobs_pages\":[${pages}]}" | python3 "$script_dir/check_e2e_verdict.py" "$sha"
}

# ⚠️ ATTEND au lieu de refuser tant que les parcours n'ont pas fini (2026-12-04) : on lance la
# mise en prod juste après la fusion et on s'en va ; elle part seule dès le feu vert. Un échec
# refuse toujours aussitôt. Délai max : E2E_WAIT_MIN minutes (45 par défaut, 0 = pas d'attente).
fin=$(( $(date +%s) + ${E2E_WAIT_MIN:-45} * 60 ))
while :; do
  verdict=$(lire_verdict) || exit 1
  case "$verdict" in
    absent|en-cours*) [ "$(date +%s)" -lt "$fin" ] || break
      echo "… parcours de ${sha:0:8} pas encore finis, nouvel essai dans 30 s" >&2; sleep 30 ;;
    *) break ;;
  esac
done

case "$verdict" in
  success*)  echo "Parcours navigateur réussis pour $sha."; exit 0 ;;
  absent)    echo "Refus : aucun passage des parcours pour $sha (préprod pas encore déployée ?)." >&2 ;;
  en-cours*) echo "Refus : les parcours de $sha tournent encore — ${verdict#en-cours }" >&2 ;;
  *)         echo "Refus : les parcours de $sha ont échoué (${verdict%% *}) — ${verdict#* }" >&2 ;;
esac
echo "Pour passer outre en connaissance de cause : FORCE_DEPLOY=1 bash deploy/deploy.sh" >&2
exit 1
