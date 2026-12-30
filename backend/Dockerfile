# Backend Express 5 + Prisma 7 (Postgres) + ioredis — image de production.
# Debian (bookworm) plutôt qu'Alpine : OpenSSL/glibc bien supportés par Prisma et bcrypt.
FROM node:22-bookworm

WORKDIR /app

# Polices pour le rendu SVG→PNG des cartes OG (sharp/librsvg) : DejaVu comme repli universel
# (emoji, alphabets non latins) — sans elle le texte ne se rasterise pas du tout — et
# `fontconfig` pour `fc-cache`. Geist, la police du site, est versionnée dans assets/fonts et
# installée plus bas, une fois le code copié.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core fontconfig \
  && rm -rf /var/lib/apt/lists/*

# Dépendances (on garde les devDeps : typescript + CLI prisma pour le build, ts-node pour le seed).
COPY package*.json ./
RUN npm ci

# Code source (le .dockerignore exclut node_modules, dist, .env…)
COPY . .

# Geist installée dans le système : fontconfig la trouve sans configuration au runtime.
# ⚠️ C'est CETTE ligne qui fait que les cartes sortent à la police du site en production — le
# repli `registerBundledFonts()` ne sert qu'au développement (et pas sur Windows, cf. son
# commentaire). Un repli est SILENCIEUX : la carte partirait « presque bien ».
RUN mkdir -p /usr/share/fonts/truetype/geist \
  && cp assets/fonts/*.ttf /usr/share/fonts/truetype/geist/ \
  && fc-cache -f

# Génère le client Prisma puis compile TypeScript → dist/
# Node plafonne sa mémoire à la moitié de celle de la machine ; la construction en demande près de
# 2 Go et s'arrêterait sur un petit serveur, même avec de la mémoire d'échange. Construction seulement.
RUN npx prisma generate && NODE_OPTIONS=--max-old-space-size=3072 npm run build

ENV NODE_ENV=production
EXPOSE 3001

# Au démarrage : applique les migrations (prisma.config.ts lit DATABASE_URL) puis lance le serveur.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/app.js"]
