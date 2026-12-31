# Contributing to Palova

Thanks for your interest! Palova is maintained on a volunteer basis: answers may take a few days.
By taking part, you agree to our [code of conduct](CODE_OF_CONDUCT.md).

## Before you start
- **Read [`CLAUDE.md`](CLAUDE.md) and the domain file in [`docs/fonctionnalites/`](docs/fonctionnalites/)**
  you are about to touch. They list the decisions and the traps (the ⚠️ lines). Many of them
  are guarded by tests that will fail if you ignore them.
- For anything bigger than a bug fix, open an issue first to discuss the approach.

## Workflow
1. Fork, create a branch, make your change **with tests**.
2. Run the tests of the part you changed (`npm test` in `backend/` or `frontend/`).
3. Open a pull request. The CI runs everything; it must be green.
4. Sign the [CLA](CLA.md) when the bot asks (one comment, once).

## Conventions
- Code, comments and docs are written in **French** (the project's working language).
  Issues and pull requests can be in English or French.
- Commit messages: `type(scope): description` (`fix(backend): …`, `feat(frontend): …`).
- A new feature is documented in its domain file in `docs/fonctionnalites/`.

---

# Contribuer à Palova (FR)

Lisez `CLAUDE.md` et le fichier de votre domaine dans `docs/fonctionnalites/` avant de coder.
Une branche, des tests, une pull request, la CI au vert, et le [CLA](CLA.md) signé une fois.
Le code et la documentation sont en français. En participant, vous acceptez le
[code de conduite](CODE_OF_CONDUCT.md). Un bug ou une idée ? Ouvrez un ticket, un formulaire vous guide.
