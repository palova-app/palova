"""Interprète les checks GitHub du commit à déployer, sans dépendance externe."""
import json
import sys


def verdict(payload, sha):
    # Un homonyme publié par une autre application, ou pour un autre commit, ne vaut pas preuve.
    runs = [
        run for run in payload.get("check_runs", [])
        if run.get("name") == "Parcours navigateur"
        and run.get("head_sha") == sha
        and (run.get("app") or {}).get("slug") == "github-actions"
    ]
    if not runs:
        return "absent"
    # Un nouveau passage encore en file d'attente n'a pas de started_at.
    # Son identifiant est plus récent : il doit remplacer un ancien succès.
    run = max(runs, key=lambda item: item["id"])
    url = run.get("html_url", "")
    if run.get("status") != "completed":
        return "en-cours " + url
    return (run.get("conclusion") or "inconnu") + " " + url


def from_jobs(pages):
    """Pages de `GET /actions/runs/{id}/jobs` → même forme que `check-runs`.

    ⚠️ Depuis le 2026-12-04 : une clé fine-grained ne peut pas recevoir le droit « Checks »
    (absent de la liste de GitHub), donc `check-runs` répond 403. Les jobs d'Actions disent la
    même chose avec le seul droit « Actions : lecture ». Un job d'Actions vient forcément de
    l'application github-actions, d'où le slug posé ici.
    """
    runs = []
    for page in pages:
        for job in page.get("jobs", []):
            runs.append({
                "id": job.get("id"), "name": job.get("name"), "head_sha": job.get("head_sha"),
                "status": job.get("status"), "conclusion": job.get("conclusion"),
                "html_url": job.get("html_url", ""), "app": {"slug": "github-actions"},
            })
    return {"check_runs": runs}


def run_ids(payload):
    """Identifiants des passages d'`/actions/runs?head_sha=…`, séparés par des espaces."""
    return " ".join(str(run["id"]) for run in payload.get("workflow_runs", []))


if __name__ == "__main__":
    if sys.argv[1:] == ["--run-ids"]:
        print(run_ids(json.load(sys.stdin)))
        sys.exit(0)
    try:
        payload = json.load(sys.stdin)
        if "jobs_pages" in payload:
            payload = from_jobs(payload["jobs_pages"])
        print(verdict(payload, sys.argv[1]))
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        print("invalide")
