# Aide-mémoire — paramétrer un club en visio

Feuille de route d'un rendez-vous de mise en service, ~60 min.

**Principe : c'est vous qui partagez l'écran et qui saisissez, le club dicte.**
C'est trois fois plus rapide, et il voit son club se construire en direct.

---

## 0. Avant la visio

### Côté Palova (5 min, la veille)

- [ ] Club créé : `/superadmin/clubs/new`
      — ou « Il signe — convertir en vrai club » depuis `/superadmin/prospection` si une démo existe déjà
- [ ] Gérant : compte neuf **ou** rattachement d'un compte Palova existant (il est souvent déjà joueur)
- [ ] Lui envoyer l'adresse de son club `https://<slug>.palova.fr` et son identifiant
- [ ] Vérifier que le site est **en préparation** (non publié) : un club neuf naît comme ça, on publie à la fin du rendez-vous

### Ce que le club prépare (à demander par mail 48 h avant)

| À préparer | Sert à |
|---|---|
| SIRET, raison sociale, forme juridique | socle légal — **bloque la vente en ligne** tant qu'il manque |
| Directeur de la publication, e-mail et téléphone de contact | idem |
| Logo (PNG / JPG / WebP, 2 Mo max) + une photo de couverture | identité visuelle |
| **Horaires d'ouverture jour par jour** | toute la grille de réservation en dépend |
| Liste des terrains : nom, intérieur/extérieur, éclairage, simple/double | ressources |
| Tarif plein et tarif heures creuses, par terrain | prix affichés |
| Ses plages « heures creuses » | tarif réduit |
| Moyens de paiement acceptés au comptoir | caisse |
| IBAN + pièce d'identité du gérant | Stripe, paiement en ligne |
| Ses formules : abonnements, carnets, tarifs | offres |

> S'il n'a rien préparé, faites quand même les §1 à §3 : ça suffit pour que le club vende.
> Le reste se règle très bien après le rendez-vous.

---

## 1. L'assistant de mise en route — `/admin/onboarding` (15 min)

Cinq étapes, chaque validation enregistre tout de suite, l'assistant est ré-ouvrable.
Un téléphone d'aperçu montre le résultat en direct : **montrez-le, c'est le moment « ah, d'accord ».**

1. **Identité** — nom du club, logo, couleur d'accent
2. **Sports** — padel, tennis, badminton… et les durées vendues (padel = 90 min)
3. **Terrains** — combien, quels noms, quel prix
4. **Règles** — deux questions, deux réponses :
   - réserver à l'avance : **7 / 14 / 30 jours** (les abonnés ont automatiquement **le double**)
   - annulation possible : **jusqu'au début / 4 h avant / 24 h avant**
5. **Informations légales** — presque tout est déjà pré-rempli (SIRET, raison sociale récupérée à la création, identité du gérant). Seule la **forme juridique** est vraiment à saisir.
6. **Lancement**

« Configurer plus tard → » est toujours possible : le **guide de démarrage** du tableau de bord
reprend ce qui manque et se coche tout seul.

---

## 2. Réglages du club — `/admin/settings` (20 min)

Sept onglets. Un seul bouton **Enregistrer** en bas, collant : ne quittez pas un onglet sans l'avoir cliqué.

### Identité
Nom · baseline (60 car.) · description · adresse · ville · fuseau horaire ·
logos (icône, bandeau clair, bandeau sombre) · image de couverture ·
ambiance de fond · **couleur d'accent** · police des titres · thème par défaut.

### Sports
Ajouter un sport au club, et cocher les **durées vendues** pour chacun.

### Horaires — *l'onglet le plus important*
Les sept jours du club. Ils décident des créneaux proposés à la réservation.

- ⚠️ **Un jour absent = fermé.** Il n'apparaît pas du tout dans la grille.
- ⚠️ **Semaine vide ≠ club fermé** : tant que rien n'est réglé, un encart orange le dit et propose
  « Ouvrir tous les jours 8h–22h ». Cliquez-le, puis corrigez jour par jour.
- Un terrain peut avoir ses propres horaires (page Ressources) — sinon il suit le club.

### Réservation
- Fenêtre publique (jours) et fenêtre abonnés (jours)
- **Ouverture des nouvelles réservations** : journée à heure fixe / au fil de l'eau / fenêtre glissante,
  avec l'heure publique et l'heure abonnés (0-23)
- Délai d'**annulation** et délai de **changement de joueurs**
- Rembourser automatiquement en cas d'annulation dans les délais (oui/non)
- Rembourser un joueur qui quitte une partie payée (oui/non)

### Tarifs & quotas
Plages **heures creuses** (le tarif creux des terrains ne s'applique que si elles sont posées)
et quotas de réservation par joueur, avec leur période de comptage.

### Caisse & paiement
- **Paiement au club — encaissement en un clic** : un seul bouton « Encaissé » au comptoir,
  au lieu de choisir le moyen. Pratique pour un club qui ne veut pas ventiler.
- Sinon : cocher les moyens du comptoir (espèces, CB, chèque…) et ajouter jusqu'à
  **6 moyens nommés** par le club (24 car.).
- ⚠️ Cette liste est **exhaustive** : ce qui n'y figure pas ne s'encaisse pas.

### Visibilité & joueurs
- **Publication du site** (à faire en fin de rendez-vous, cf. §8)
- Afficher le club dans l'annuaire public
- Publier les tournois dans le calendrier national Palova
- Publier les parties ouvertes sur palova.fr
- **Système de niveau de joueur** : à laisser activé pour un club de padel, à couper sinon —
  il conditionne le classement, les alertes de niveau et l'arbitrage des scores.

---

## 3. Ressources (terrains) — `/admin/courts` (5 min)

Un tableau, une ligne par terrain, glisser-déposer pour l'ordre d'affichage.

| Colonne | Ce qu'on y met |
|---|---|
| Ressource | le nom vu par le joueur (« Piste 1 ») |
| Sport / Surface | si le club a plusieurs sports |
| Couverture | intérieur / extérieur / semi-couvert |
| Éclairage | coché ou non |
| Format | simple / double |
| € plein / € creux | prix du créneau |
| Horaires | « Du club » par défaut ; **Personnaliser** pour un terrain à part |
| **Départs** | tous les combien une partie peut commencer |
| Statut | actif / inactif |

- ⚠️ **Départs** : « à la suite » = les créneaux s'enchaînent (8h, 9h30, 11h… pour 1 h 30).
  Un intervalle plus court laisse démarrer plus souvent **mais les créneaux se chevauchent** :
  en réserver un en condamne d'autres. Ne le changez que si le club le demande expressément.
- ⚠️ Horaires d'un terrain détaché : il déclare **toute sa semaine**, les jours qu'il omet sont fermés.

---

## 4. L'argent (10 min)

### Paiement en ligne — `/admin/payments` *(gérant uniquement)*
Stripe Connect, avec IBAN et pièce d'identité. Le guide à l'écran déroule les étapes.
- ⚠️ **Le socle légal doit être complet** (§5) pour que la vente en ligne s'ouvre.
- Le club peut très bien démarrer **sans** : encaissement au comptoir uniquement.

### Offres & tarifs — `/admin/packages`
- Onglet **Offres** : abonnement (⚡), carnet (🎟), porte-monnaie (💰)
- Onglet **Promotions** : remise en % ou en euros, sur une fenêtre de dates et d'heures, ciblée par terrain

### Abonnement Palova — `/admin/billing`
Ce que le club paie à Palova : palier au nombre de membres actifs sur 90 jours glissants.
À montrer une fois, pour qu'il sache où c'est.

---

## 5. Contenu & mentions — `/admin/pages` (5 min)

Onglets : **Coordonnées légales** · Mentions légales · CGV · Confidentialité · Nos offres · FAQ.

Les six champs bloquants (ils remplissent automatiquement les pages légales) :

- [ ] Raison sociale
- [ ] Forme juridique
- [ ] SIRET
- [ ] Directeur de la publication
- [ ] E-mail de contact
- [ ] Téléphone

Tant qu'il en manque un : **pas de vente en ligne, pas d'annuaire, pas d'indexation**.
Le médiateur de la consommation est éditable ici aussi — obligation légale du club, mais Palova ne bloque pas dessus.

La FAQ a déjà un socle de questions communes tenu à jour par Palova ; le club n'ajoute que ses spécificités.

---

## 6. Page club — `/admin/club` (5 min)

Onglets **Présentation** (photos, texte, services sur place + jusqu'à 6 services nommés par le club),
**Annonces** (le kiosque « À la une »), **Partenaires** (rivière de logos).

Sections de la page d'accueil du club, réordonnables et masquables :
À la une · Ça joue bientôt · Prochains events · Vos réservations ·
Classement du club · Offres du club · Le club · Partenaires.

---

## 7. La communauté (5 min)

### Membres — `/admin/members`
- Pas d'import de fichier : les joueurs **créent leur compte eux-mêmes** en réservant,
  et vous ajoutez à la main ceux qu'il faut (bouton « Ajouter un membre »).
- **Rôles** : Gérant (OWNER) / Administrateur / Staff.
  Le staff voit le comptoir, pas les réglages ni les finances.
- **Facettes**, cumulables avec n'importe quel rôle :
  - Coach — anime des cours
  - Juge-arbitre — pilote des tournois
  - Organisateur d'events — anime les animations du club

### Communication — `/admin/broadcast`
- **Diffusion** : e-mail au fichier membres, avec cloche et push. Type Info club ou Commercial.
- **Emails automatiques** : 18 modèles (confirmation, rappel, annulation…), personnalisables par le club.
  Montrez-en un, ne les reprenez pas tous en visio.

---

## 8. Publier et essayer pour de vrai (5 min) — *ne sautez jamais cette étape*

- [ ] `/admin/settings` → **Visibilité** → publier le site
- [ ] Ouvrir `https://<slug>.palova.fr` **en navigation privée** : c'est ce que voient ses joueurs
- [ ] Réserver un créneau de bout en bout, avec le gérant qui regarde
- [ ] L'encaisser dans **Caisse** (`/admin/encaissement`)
- [ ] L'annuler, vérifier que le créneau redevient libre
- [ ] Vérifier que l'e-mail de confirmation est bien arrivé

---

## 9. À laisser au club en fin de visio

- **Tableau de bord** `/admin` — sa journée, ce qu'il reste à traiter, le guide de démarrage
- **Aide** `/admin/support` — plus de 100 réponses filtrées selon son rôle, puis « Nous écrire » si ça coince
- Son adresse de club et l'adresse d'`/admin`
- Une date de rappel à 10 jours : c'est là que remontent les vraies questions

---

## Pièges à dire à voix haute

1. **Un jour non renseigné dans les horaires est un jour fermé.** Pas « ouvert par défaut ».
2. **Les abonnés réservent deux fois plus tôt** que le public. C'est le privilège qu'ils paient.
3. **Le tarif heures creuses ne s'applique pas** tant que les plages creuses ne sont pas posées.
4. **Départs** : un intervalle plus court que la durée fait se chevaucher les créneaux.
5. **Le socle légal bloque la vente en ligne**, l'annuaire et le référencement. Six champs, deux minutes.
6. **Le site reste privé** tant que personne ne le publie. Le club peut préparer tranquillement.
7. **Publié ≠ référencé** : l'annuaire demande en plus un socle légal complet.
8. **Le niveau de joueur ne concerne que le padel.** Un club de tennis peut le couper.
9. Ce qui n'est pas dans la liste des moyens d'encaissement **ne s'encaisse pas**.

---

## Minutage type (60 min)

| Temps | Séquence |
|---|---|
| 0-5 | Accueil, on ouvre son club ensemble, on montre l'aperçu |
| 5-20 | Assistant de mise en route (§1) |
| 20-40 | Réglages, 7 onglets (§2) + ressources (§3) |
| 40-50 | Argent (§4) et socle légal (§5) |
| 50-55 | Page club, membres (§6, §7) |
| 55-60 | On publie, on réserve pour de vrai, on note ce qui reste (§8, §9) |

Si vous débordez : coupez §6 et §7, jamais §5 ni §8.
