# Journal des versions / Changelog

Ce qui change pour les joueurs, les clubs et ceux qui installent Palova. La version la plus récente
est en haut. *What changes for players, clubs and self-hosters, newest first (in French).*

Les numéros suivent le principe `majeur.mineur.correctif` ([semver.org](https://semver.org/lang/fr/)).
Tant que Palova est en `0.x`, un changement de `mineur` peut demander une action de votre part : elle
est alors écrite sous **À faire en mettant à jour**.

`deploy/mettre-a-jour.sh` installe toujours la dernière version du code publié, qui peut être un peu
en avance sur la dernière version numérotée.

## 0.1.0 — 2026-12-31

Première version numérotée. **Bêta** : aucun club n'utilise encore Palova au quotidien.

### Pour les joueurs
- Réservation en temps réel, sans double réservation possible.
- Parties ouvertes, niveaux, saisie et validation des scores.
- Tournois, animations et cours, avec listes d'attente.
- Paiement en ligne, partagé ou non, et carnets.
- Amis, favoris, messagerie, agenda, application installable sur le téléphone.

### Pour les clubs
- Site du club à ses couleurs, sur sa propre adresse.
- Planning, membres, abonnements, tarifs, caisse, remboursements, exports comptables.
- Gestion des tournois ; les joueurs sont prévenus d'un changement d'horaire.
- Mails personnalisables et messages aux membres.
- Code de porte pour les clubs sans accueil, éteint par défaut.

### Pour ceux qui installent
- Installation guidée sur un serveur Ubuntu : `deploy/installer.sh`.
- Mise à jour en une commande, sauvegarde automatique chaque nuit.

### Limites connues
- Le paiement en ligne n'a été essayé qu'avec les clés de test de Stripe.
- L'interface et la documentation sont en français.
- Le nom et le logo Palova ne se changent pas sans modifier le code.
