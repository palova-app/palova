# Comprendre la stack Palova, sans être développeur

Ce document explique **comment Palova fonctionne réellement**, de la seconde où
quelqu'un tape l'adresse jusqu'à la ligne écrite en base. Aucun prérequis.

---

## 1. L'image mentale : un restaurant

Toute l'architecture tient dans cette analogie. Le reste du document ne fait que
la détailler.

| Dans Palova | Dans un restaurant | Son travail |
|---|---|---|
| **Caddy** | le portier à l'entrée | accueille tout le monde, vérifie le badge HTTPS, oriente vers la bonne porte |
| **Next.js / React** | la salle et les serveurs | tout ce que le client voit et touche : pages, boutons, formulaires |
| **Express / Node** | la cuisine | personne ne la voit ; c'est là que tout se décide vraiment |
| **PostgreSQL** | les registres et la chambre froide | la mémoire longue : tout ce qui doit survivre à un redémarrage |
| **Redis** | l'ardoise du passe | la mémoire courte : ce qui doit aller très vite et peut s'effacer |
| **Prisma** | le commis qui parle les deux langues | traduit les demandes de la cuisine en langage « registres » |
| **Stripe** | la banque | encaisse l'argent — Palova ne le touche jamais |
| **Les jobs (cron)** | l'équipe de nuit | rappels, ménage, facturation, pendant que personne ne regarde |

**Règle d'or** : la salle ne décide de rien. Un bouton grisé dans l'écran n'est
jamais une sécurité — la cuisine revérifie systématiquement. C'est pour ça que
beaucoup de règles existent **en deux exemplaires** (voir §7).

---

## 2. Les deux moitiés : « le front » et « le back »

C'est LA séparation à comprendre. Ce sont deux programmes distincts, qui
tournent séparément et se parlent par le réseau.

### Le frontend (`frontend/`) — ce qui se voit
Il fabrique les pages. Il tourne **en partie sur le serveur** (pour envoyer une
page déjà écrite, donc rapide et référençable) et **en partie dans le navigateur**
du joueur (pour que les boutons réagissent sans recharger la page).

- 88 pages, 328 composants réutilisables, ~74 000 lignes.
- Technologies : **Next.js 16** (l'organisateur), **React 19** (le dessinateur),
  **Tailwind** (la mise en forme).

### Le backend (`backend/`) — ce qui décide
Il ne dessine rien. Il reçoit des questions, applique les règles, écrit en base,
et répond en **JSON** (un format texte que le front sait relire).

- 25 familles de routes, 97 services métier, ~96 000 lignes.
- Technologies : **Node.js** (le moteur), **Express** (le standard téléphonique),
  **TypeScript** (voir encadré), **Prisma** (l'accès à la base).

> **TypeScript, en une phrase** : du JavaScript où l'on est obligé de dire de
> quelle nature est chaque donnée. Résultat : une bonne partie des fautes sont
> refusées **avant même de lancer le programme**. C'est ce que fait la commande
> `tsc` dont on parle plus bas.

### Pourquoi séparés ?
Parce qu'un jour il y aura une application mobile, ou une caisse tactile, ou un
partenaire qui interroge Palova. Tous parleront au **même** backend. Et parce
qu'on peut multiplier les cuisines sans toucher à la salle.

---

## 3. Le voyage d'un clic : « je réserve mardi 9h »

C'est le trajet complet, dans l'ordre. Neuf étapes.

1. **L'adresse.** Le joueur tape `padel-arena-paris.palova.fr`. Le DNS traduit ce
   nom en adresse IP : celle d'**une seule machine**, louée chez Hetzner, en
   Allemagne.

2. **Le portier.** **Caddy** décroche. Il fournit le HTTPS (le cadenas du
   navigateur) et renouvelle les certificats tout seul. Puis il aiguille :
   `api.palova.fr` → la cuisine ; **tout le reste** → la salle. Il ajoute au
   passage les en-têtes de sécurité et compresse les réponses.

3. **La page.** **Next.js** reconnaît le sous-domaine, va demander au backend
   « c'est quel club, ce slug ? », fabrique le HTML et l'envoie. L'écran
   s'affiche **déjà rempli** — pas de page blanche qui se remplit ensuite.

4. **Le réveil.** Le navigateur charge le JavaScript et **React** « rebranche »
   la page : les boutons deviennent vivants. On appelle ça l'hydratation.

5. **La question.** Le joueur clique sur 9h00. Le navigateur envoie une requête à
   `api.palova.fr/api/…/hold`, avec un **jeton JWT** — une carte d'identité
   signée, obtenue au moment de la connexion, que le serveur peut vérifier sans
   rien relire en base.

6. **Les contrôles.** Côté backend, la requête traverse des **middlewares** : le
   jeton est-il valide ? cette IP n'appelle-t-elle pas 300 fois par minute ?
   Ensuite seulement, la **route** oriente vers le bon **service**.

7. **La décision.** Le service applique les règles : le club est-il ouvert à
   cette heure ? Ce terrain vend-il des créneaux de 90 min ? Puis il pose un
   **verrou dans Redis** (« ce créneau m'appartient pendant 10 minutes ») et
   écrit dans **PostgreSQL** via Prisma.

8. **La réponse.** Un JSON revient, React redessine l'écran. Personne n'a
   rechargé la page.

9. **Les autres.** En parallèle, le serveur **pousse** l'information aux autres
   navigateurs ouverts sur la même grille — c'est le **SSE** (« le serveur
   parle sans qu'on lui demande »). Le créneau se barre chez eux en direct.

**Le point important de tout le document** : à l'étape 7, deux joueurs peuvent
arriver à la même milliseconde. Palova s'en protège **à deux niveaux** — le
verrou Redis dès le début du paiement, et un verrou base de données à la
confirmation. La ceinture et les bretelles, parce qu'une double réservation est
la faute qu'un club ne pardonne pas.

---

## 4. Postgres et Redis : pourquoi deux mémoires

C'est la question que tout le monde pose.

|  | **PostgreSQL** | **Redis** |
|---|---|---|
| Rôle | la vérité | la vitesse |
| Contient | comptes, réservations, matchs, paiements… | verrous, caches, messages entre serveurs |
| Si on l'éteint | catastrophe, tout est perdu | rien de grave, ça se reconstruit |
| Vitesse | rapide | ~100× plus rapide |
| Chez Palova | **76 tables**, 152 migrations | verrous de créneaux, cache 2 s des dispos, bus temps réel |

Redis sert aussi de **téléphone entre serveurs** : le jour où Palova tournera sur
plusieurs processus, c'est lui qui fera que l'événement reçu par l'un parvienne
aux navigateurs connectés à l'autre.

Et **Prisma** dans tout ça ? C'est le fichier `schema.prisma` qui décrit les 76
tables **une seule fois**, en français lisible. À partir de là, Prisma génère le
code d'accès et les **migrations** : les 152 petits fichiers SQL qui font passer
la base d'une version à la suivante, dans l'ordre, sans jamais perdre de données.

---

## 5. Où vit quoi dans le code

Le repo a deux dossiers principaux. Voici la carte.

```
backend/
  src/routes/       « qui répond à quelle adresse »      (25 fichiers)
  src/services/     les règles du métier                 (97 fichiers)
  src/middleware/   les videurs (identité, quotas, cache)
  src/jobs/         les tâches de nuit (rappels, ménage, facturation)
  src/email/        les 18 modèles d'emails
  prisma/schema.prisma   le plan de la base               (76 tables)

frontend/
  app/          une page par dossier ; le chemin du dossier EST l'URL  (88 pages)
  components/   les briques réutilisables                             (328)
  lib/          les calculs purs, partagés, testables tout seuls
```

Deux repères qui font gagner du temps :

- **`app/reserver/page.tsx`** ⇒ l'URL `/reserver`. C'est mécanique, toujours.
- **`lib/`** contient les calculs **sans effet de bord** (« ce créneau
  chevauche-t-il celui-là ? »). C'est le code le plus facile à tester, donc le
  mieux testé.

---

## 6. Deux mondes : ta machine, et la production

### Sur le poste (développement)
Docker fait tourner **Postgres et Redis**, rien d'autre. Les deux programmes,
eux, tournent directement, chacun dans son terminal :

```bash
docker-compose-v1.exe up -d       # la base + Redis
cd backend  && npm run dev        # la cuisine   → localhost:3001
cd frontend && npm run dev        # la salle     → localhost:3000
```

Chaque fichier sauvegardé se recharge tout seul, en une seconde.

### En production
**Une seule machine** chez Hetzner, avec **cinq conteneurs Docker** côte à côte :
Caddy, le frontend, le backend, Postgres, Redis. Un conteneur = une petite boîte
étanche qui contient le programme *et* tout ce dont il a besoin. C'est ce qui
garantit que « ça marche pareil » partout.

Un fichier — `docker-compose.prod.yml` — décrit les cinq boîtes, ce qui les
relie, et les **variables d'environnement** : les réglages et les secrets (clés
Stripe, mot de passe de la base…) qui ne sont **jamais** écrits dans le code.

---

## 7. Comment une modification arrive en ligne

Quatre barrières, dans cet ordre. Aucune n'est facultative.

1. **Les tests, sur le poste.** 276 fichiers de tests backend, 461 côté frontend.
   Ils rejouent les règles : *« un créneau chevauchant doit être refusé »*,
   *« un score forgé ne doit jamais produire un niveau invalide »*.

2. **La CI**, à chaque `push` sur GitHub. Trois vérifications en parallèle :
   le backend (compilation + tests), le frontend (compilation + tests), et les
   **migrations rejouées sur une base vierge** — pour prouver qu'un serveur neuf
   peut se construire à partir de zéro.

3. **La préproduction.** `preprod.palova.fr` se redéploie **toute seule** dès que
   la CI est verte. C'est une copie complète de Palova, où l'on essaie pour de
   vrai, avec des vrais clics.

4. **La production**, et seulement là : `deploy/deploy.sh`, lancé à la main.

> Le raccourci qui coûte cher : sauter l'étape 3. Un test vérifie qu'une règle
> est juste ; il ne vérifie jamais qu'un écran est **utilisable**.

---

## 8. Pourquoi c'est plus subtil qu'il n'y paraît

Trois pièges structurels reviennent partout dans le projet. Les connaître évite
de casser en croyant réparer.

**Les règles jumelles.** Certaines règles existent **en deux exemplaires**, à
deux endroits, et *doivent* rester d'accord. Exemple : « ce terrain est-il ouvert
à 7h ? » sert à la fois à **afficher** la grille et à **accepter** une
réservation. Ne toucher qu'un des deux, et l'on obtient soit un créneau affiché
mais impossible à réserver, soit — bien pire — **un créneau invisible qu'une
requête bricolée peut réserver quand même**.

**Les caches qu'il faut penser à vider.** Les disponibilités sont mises en cache
2 secondes pour tenir la ruée de minuit. Toute écriture qui change une
disponibilité doit *dire* au cache de s'oublier. L'oubli ne fait rien planter —
il affiche juste quelque chose de faux pendant deux secondes. C'est justement ce
qui le rend difficile à voir.

**Le silence.** La panne la plus dangereuse ici n'est pas l'écran d'erreur, c'est
l'alerte qui ne part pas, l'email qui n'est jamais envoyé, le compteur qui
compte à côté. Personne ne s'en plaint — donc personne ne le découvre. D'où les
tests, la préprod, et la supervision qui prévient avant les clubs.

---

## 9. Le glossaire, en une ligne chacun

| Mot | Traduction |
|---|---|
| **API** | la liste des questions qu'on a le droit de poser au backend |
| **JSON** | le format texte dans lequel les deux moitiés se parlent |
| **Route** | une adresse du backend, et le code qui y répond |
| **Middleware** | un contrôle traversé avant d'arriver à la route |
| **Service** | une règle métier, isolée du réseau, donc testable |
| **Migration** | une étape numérotée qui fait évoluer la base sans rien perdre |
| **Seed** | des données de démonstration qu'on injecte pour essayer |
| **Cache** | une réponse gardée sous le coude pour ne pas la recalculer |
| **Job / cron** | une tâche déclenchée par l'heure, pas par un clic |
| **SSE** | le serveur qui pousse une info au navigateur, sans qu'on demande |
| **JWT** | la carte d'identité signée d'un utilisateur connecté |
| **Webhook** | l'inverse d'une API : c'est Stripe qui appelle Palova |
| **Conteneur** | une boîte étanche contenant un programme et tout son nécessaire |
| **CI** | le robot qui vérifie chaque modification sur GitHub |
| **Slug** | le nom court d'un club dans l'URL (`padel-arena-paris`) |

---

## 10. Quand ça casse : par où regarder

Dans cet ordre, du plus fréquent au plus rare.

| Symptôme | Le suspect n° 1 |
|---|---|
| La page s'affiche mais reste vide | le backend ne répond pas — `curl localhost:3001/health` |
| « Route introuvable » (404) sur une adresse qui existe | le backend n'a pas redémarré après la modification |
| Ça marche en local, pas en ligne | une variable d'environnement absente de `.env.prod` |
| La CI tombe en 1 min 30 | ce n'est pas un test : c'est la compilation (`tsc`) |
| L'écran affiche un prix ou une dispo périmés | un cache qu'on a oublié de vider |
| Un email n'est jamais arrivé | le filtre de transport, ou le quota de l'expéditeur |

Et le réflexe qui vaut tous les autres : **`/health`**. Cette adresse teste
réellement Postgres *et* Redis. Si elle répond, le socle est debout, et le
problème est plus haut.

---

## En trois phrases

> Une salle (Next.js) montre les écrans, une cuisine (Node) prend toutes les
> décisions, deux mémoires les servent — Postgres pour ce qui doit durer, Redis
> pour ce qui doit aller vite. Un portier (Caddy) tient l'entrée, cinq boîtes
> Docker tiennent sur une machine en Allemagne, et rien ne part en ligne sans
> avoir passé les tests puis la préproduction.
>
> Tout le reste n'est que du détail — mais beaucoup de détails.
