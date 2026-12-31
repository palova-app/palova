# Palova — Interface

Le site des joueurs, l'espace de gestion des clubs et l'administration de la plateforme.
Next.js 16 (App Router), React 19, Tailwind CSS 4. L'API est dans [`../backend`](../backend/README.md).

## Démarrer

L'API doit tourner sur http://localhost:3001 (voir [son README](../backend/README.md)). Puis, ici :

```bash
npm install
npm run dev        # http://localhost:3000
```

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | lance le site en développement |
| `npm run dev:fresh` | pareil, en vidant d'abord les fichiers générés |
| `npm test` | lance les tests (Jest) |
| `npx tsc --noEmit` | vérifie les types : **les tests ne le font pas** |
| `npm run lint` | vérifie le style du code |
| `npm run build` | construit la version de production |

## Où trouver quoi

| Dossier | Contenu |
|---|---|
| `app/` | les pages, une par adresse du site |
| `components/` | les morceaux d'écran, rangés par domaine |
| `lib/` | les calculs et règles sans affichage, les appels à l'API |
| `__tests__/` | les tests, rangés comme le code |
| `public/` | images et icônes |
| `proxy.ts` | choisit le club selon l'adresse demandée |

Avant de modifier un domaine, lire son fichier dans `../docs/fonctionnalites/`.
