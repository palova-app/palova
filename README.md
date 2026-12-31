# Palova

**Open-source booking and club-management platform for padel (and other racket-sport) clubs.**
Players book courts in real time, join open matches, enter tournaments and pay online;
clubs run their whole business from one back-office.

*Plateforme libre de réservation et de gestion de clubs de padel (et autres sports de raquette). Version française plus bas.*

License: **[AGPL-3.0](LICENSE)** · Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md) · Security: [SECURITY.md](SECURITY.md) · What's new: [CHANGELOG.md](CHANGELOG.md)

<p align="center">
  <img src="frontend/public/vitrine/site.webp" alt="A club's own site: news, open matches, booking" width="820">
</p>

<p align="center">
  <img src="frontend/public/vitrine/ouverture.webp" alt="Booking a court, with the opening countdown" width="250">
  <img src="frontend/public/vitrine/parties.webp" alt="An open match with one spot left" width="250">
  <img src="frontend/public/vitrine/fiche.webp" alt="Player card: results, form and rating" width="250">
</p>

<p align="center">
  <img src="frontend/public/vitrine/caisse.webp" alt="Back-office: the point of sale" width="820">
</p>

<p align="center"><em>Screens from the demo club (fictional players). The interface is in French.</em></p>

**[Try the demo](https://demo.palova.fr)** (in French, no sign-up; the manager side is read-only) · [Take the tour](https://palova.fr/pour-les-clubs)

---

## What it does

**For players**
- Real-time court booking, with **zero double-booking** (Redis interval lock + PostgreSQL serializable transaction) and live availability (SSE)
- Open matches with level matching, a rating system (Glicko-style), score entry and validation
- Tournaments, events and lessons, waiting lists
- Online payment and split payment between players (Stripe Connect), wallet and packages
- Friends, favourites, messaging, a personal agenda, installable PWA

**For clubs**
- Multi-club, multi-sport, white-label: each club gets its own sub-domain, logo, colours and public showcase page
- Planning, members (subscribers with wider booking windows), pricing (peak/off-peak), quotas
- Point of sale and cash register, refunds, accounting exports
- Tournament management (registrations, referee contact), events, lessons, announcements, sponsors
- Email templates, broadcasts, opt-out handling

**For the platform operator**
- Super-admin: clubs, statistics, platform fees and club subscriptions
- Personalised demo clubs, reset every night

## Stack
- **Backend:** Node.js, Express 5, Prisma 7 (PostgreSQL), Redis, Stripe, TypeScript — `backend/`
- **Frontend:** Next.js 16, React 19, Tailwind CSS 4 — `frontend/`
- **Tests:** Jest on both sides (~960 test files), Playwright end-to-end journeys — `e2e/`
- **Deployment:** Docker Compose + Caddy on a single small VM — `docker-compose.prod.yml`, `deploy/`

## Two ways to use it

- **With us:** we host Palova and set your club up with you, €0 per month. [Tell us about your club](https://palova.fr/pour-les-clubs#pilote).
- **On your own server:** the same software, free, run by you. This option is new: no club has installed it yet.

[Compare both](https://palova.fr/pour-les-clubs/deux-facons) (in French).

## Install it for your club

One Ubuntu server, one domain, one command: **[installation guide](docs/INSTALLER.md)** (in French).
It covers DNS, the guided installer, the first club, e-mail, optional Stripe, backups and updates.

## Quick start (development)

Requirements: Docker, Node.js 22+.

```bash
# 1. PostgreSQL + Redis
docker compose up -d

# 2. Backend (http://localhost:3001)
cd backend
cp .env.example .env              # ready to use with the containers above
npm install
npx prisma migrate deploy && npx prisma generate
npm run db:seed                   # demo club; sign in with test@palova.fr / password123
npm run dev

# 3. Frontend (http://localhost:3000), in another terminal
cd frontend
npm install
npm run dev
```

More detail: [`backend/README.md`](backend/README.md) (API, data model, business rules) and [`docs/STACK.md`](docs/STACK.md).

## Documentation

**[Documentation index](docs/README.md)**, sorted by reader: club, self-hoster, developer.
Before changing any code, read:
- **[`CLAUDE.md`](CLAUDE.md)** — constraints and cross-cutting invariants (also used by AI coding assistants)
- **[`docs/fonctionnalites/`](docs/fonctionnalites/)** — one file per domain: what each feature does, the decisions behind it and its traps (⚠️)
- Some comments mention a "note interne": an internal design note, not published here

Documentation and code comments are in **French**.

## Status

**Beta.** Palova was built in 2026; an online demo is running, but no club uses it day to day yet,
and online payment has only been tested with Stripe test keys. It is now released as open source and
maintained on a volunteer basis. **We are looking for 2 or 3 pilot clubs** in France: free, set up
together with us. [Tell us about your club](https://palova.fr/pour-les-clubs#pilote).

The AGPL-3.0 requires anyone who runs a modified version as an online service to publish their
changes. **A commercial licence is available** for those who cannot: contact the maintainer.

The *Palova* name and logo are not covered by the code licence.

---

# Palova (FR)

**Plateforme libre de réservation et de gestion pour clubs de padel et de sports de raquette.**
Réservation en temps réel sans double-réservation, parties ouvertes et niveaux, tournois,
cours et animations, paiement en ligne et partagé (Stripe Connect), caisse, site vitrine par
club, back-office complet, super-admin et démos personnalisées.

À voir en ligne : [la démo](https://demo.palova.fr), ouverte à tous sans inscription (espace gérant en lecture seule), et [la présentation de Palova](https://palova.fr/pour-les-clubs).

- Licence : **[AGPL-3.0](LICENSE)**. Une licence commerciale est possible pour qui ne peut pas publier ses modifications.
- **Deux façons de l’utiliser** : nous l’hébergeons et nous montons votre club avec vous (0 € par mois), ou vous l’installez vous-même. [Comparer](https://palova.fr/pour-les-clubs/deux-facons).
- **Installer Palova sur votre serveur : [le guide](docs/INSTALLER.md)** (un serveur, un domaine, une commande).
- **[Toute la documentation](docs/README.md)**, rangée par lecteur : club, installateur, développeur.
- [Ce qui change à chaque version](CHANGELOG.md).
- Développer : voir *Quick start* ci-dessus.
- Avant de coder : lire [`CLAUDE.md`](CLAUDE.md) et le fichier du domaine dans [`docs/fonctionnalites/`](docs/fonctionnalites/).
- **Version bêta** : une démo est en ligne, mais aucun club ne l’utilise encore au quotidien, et le paiement en ligne n’a été essayé qu’avec les clés de test de Stripe.
- **Nous cherchons 2 ou 3 clubs pilotes** : c’est gratuit, et nous montons votre club avec vous. [Présentez-nous votre club](https://palova.fr/pour-les-clubs#pilote).

Le nom et le logo *Palova* ne sont pas couverts par la licence du code.
