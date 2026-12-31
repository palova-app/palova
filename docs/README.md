# Documentation de Palova

Choisissez selon ce que vous voulez faire. *In English: start with the [main README](../README.md);
everything below is in French.*

## Je gère un club
- [Paramétrer un club, pas à pas](aide-memoire-parametrage-club.md) : la feuille de route d'une mise en service d'une heure
- [Changer le nom ou l'adresse du club](alias-sous-domaine.md)
- [Tester l'installation sur téléphone](test-pwa-install.md)

L'aide complète est dans l'application, rubrique « Support » de l'espace de gestion.

## J'installe Palova sur mon serveur
- **[Le guide d'installation](INSTALLER.md)** : serveur, domaine, mails, paiement, sauvegardes, mises à jour
- [Vos textes légaux](../exploitant/LISEZMOI.md)
- [Tester le paiement en ligne avec Stripe](STRIPE-TESTING.md)
- [Ce qui change d'une version à l'autre](../CHANGELOG.md)

## Je découvre le projet
- [Comprendre Palova sans être développeur](comprendre-la-stack.md)
- [Les choix techniques en détail](STACK.md)

## Je développe
Commencez par [CONTRIBUTING](../CONTRIBUTING.md) et [CLAUDE.md](../CLAUDE.md) (contraintes à respecter partout).

- [L'API](../backend/README.md) et [l'interface](../frontend/README.md)
- [Les comptes de test](COMPTES-TEST.md)

**Le fonctionnement, domaine par domaine.** À lire avant de modifier le domaine ; les ⚠️ signalent les pièges.

| Domaine | Fichier |
|---|---|
| Réserver un terrain | [reserver.md](fonctionnalites/reserver.md) |
| Agenda, parties, page d'accueil du joueur | [agenda-parties-mon-palova.md](fonctionnalites/agenda-parties-mon-palova.md) |
| Tournois et animations | [tournois-events.md](fonctionnalites/tournois-events.md) |
| Comptes, amis, messagerie | [comptes-social-messagerie.md](fonctionnalites/comptes-social-messagerie.md) |
| Site du club | [club-house-vitrine.md](fonctionnalites/club-house-vitrine.md) |
| Espace de gestion du club | [admin-club.md](fonctionnalites/admin-club.md) |
| Caisse et paiements | [caisse-paiements.md](fonctionnalites/caisse-paiements.md) |
| Plateforme, légal | [plateforme.md](fonctionnalites/plateforme.md) |
| Règles métier communes | [logique-metier.md](fonctionnalites/logique-metier.md) |
| Bugs déjà résolus | [bugs-resolus.md](fonctionnalites/bugs-resolus.md) |

**Précisions sur l'API**
- [Caisse](caisse-integration-api.md) et [retour aux anciens écrans de caisse](caisse-integration-rollback.md)
- [Recherche au comptoir et suivi d'équipe](api/club-operations.md)
- [Calcul des indicateurs du club](espace-club-indicateurs.md)

## Comment tourne palova.fr
Ces pages décrivent **notre** serveur. Elles peuvent donner des idées ; pour installer le vôtre,
suivez plutôt le [guide d'installation](INSTALLER.md).
- [Déploiement](DEPLOY.md), [sauvegardes](sauvegardes.md), [surveillance](supervision.md)

---
Une « note interne » citée dans un document ou un commentaire est une note de conception non publiée.
