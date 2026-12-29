import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "check_e2e_verdict", Path(__file__).resolve().parents[1] / "check_e2e_verdict.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
SHA = "a" * 40


def run(identifier=1, **overrides):
    result = {
        "id": identifier, "name": "Parcours navigateur", "head_sha": SHA,
        "app": {"slug": "github-actions"}, "status": "completed",
        "conclusion": "success", "html_url": "https://github.com/votre-compte/palova/actions/runs/1",
    }
    result.update(overrides)
    return result


class VerdictTests(unittest.TestCase):
    def check(self, runs):
        return module.verdict({"check_runs": runs}, SHA)

    def test_absent(self):
        self.assertEqual(self.check([]), "absent")

    def test_success(self):
        self.assertTrue(self.check([run()]).startswith("success "))

    def test_failed(self):
        self.assertTrue(self.check([run(conclusion="failure")]).startswith("failure "))

    def test_skipped_is_not_success(self):
        self.assertTrue(self.check([run(conclusion="skipped")]).startswith("skipped "))

    def test_cancelled_is_not_success(self):
        self.assertTrue(self.check([run(conclusion="cancelled")]).startswith("cancelled "))

    def test_unknown_conclusion(self):
        self.assertTrue(self.check([run(conclusion=None)]).startswith("inconnu "))

    def test_latest_failure_overrides_success(self):
        self.assertTrue(self.check([run(1), run(2, conclusion="failure")]).startswith("failure "))

    def test_latest_queued_run_overrides_success(self):
        self.assertTrue(self.check([run(1), run(2, status="queued", started_at=None, conclusion=None)]).startswith("en-cours "))

    def test_wrong_commit(self):
        self.assertEqual(self.check([run(head_sha="b" * 40)]), "absent")

    def test_other_application(self):
        self.assertEqual(self.check([run(app={"slug": "another-app"})]), "absent")

    def test_other_name(self):
        self.assertEqual(self.check([run(name="Backend")]), "absent")


def job(identifier=1, **overrides):
    result = {
        "id": identifier, "name": "Parcours navigateur", "head_sha": SHA, "status": "completed",
        "conclusion": "success", "html_url": "https://github.com/votre-compte/palova/actions/runs/1/job/1",
    }
    result.update(overrides)
    return result


# Clé fine-grained = pas de droit « Checks » : la prod lit les jobs d'Actions (2026-12-04).
class JobsTests(unittest.TestCase):
    def check(self, *pages):
        return module.verdict(module.from_jobs([{"jobs": p} for p in pages]), SHA)

    def test_no_run(self):
        self.assertEqual(self.check(), "absent")

    def test_success_among_other_jobs(self):
        self.assertTrue(self.check([job(1, name="Backend"), job(2)]).startswith("success "))

    def test_failure(self):
        self.assertTrue(self.check([job(conclusion="failure")]).startswith("failure "))

    def test_newest_run_wins_across_pages(self):
        verdict = self.check([job(1)], [job(9, status="queued", conclusion=None)])
        self.assertTrue(verdict.startswith("en-cours "))

    def test_other_commit(self):
        self.assertEqual(self.check([job(head_sha="b" * 40)]), "absent")


if __name__ == "__main__":
    unittest.main()
