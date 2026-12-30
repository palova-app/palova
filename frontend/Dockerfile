# Frontend Next.js 16 — image de production.
FROM node:22-bookworm

WORKDIR /app

# Variables publiques (gelées au moment du build) — fournies par docker-compose en build args.
# Multi-domaines : NEXT_PUBLIC_ROOT_DOMAINS = liste CSV (1re = canonique). Le domaine
# de cookie est calculé au runtime selon l'hôte → plus de NEXT_PUBLIC_COOKIE_DOMAIN.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_ROOT_DOMAINS
ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_GLITCHTIP_DSN
ARG NEXT_PUBLIC_GA_ID
ARG NEXT_PUBLIC_OPERATOR_NAME
ARG NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL
ARG NEXT_PUBLIC_SOURCE_CODE_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_ROOT_DOMAINS=$NEXT_PUBLIC_ROOT_DOMAINS \
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_GLITCHTIP_DSN=$NEXT_PUBLIC_GLITCHTIP_DSN \
    NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID \
    NEXT_PUBLIC_OPERATOR_NAME=$NEXT_PUBLIC_OPERATOR_NAME \
    NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL=$NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL \
    NEXT_PUBLIC_SOURCE_CODE_URL=$NEXT_PUBLIC_SOURCE_CODE_URL

COPY package*.json ./
RUN npm ci

# Le .dockerignore exclut .env* (sinon .env.local écraserait les NEXT_PUBLIC_* ci-dessus).
COPY . .
# Node plafonne sa mémoire à la moitié de celle de la machine ; la construction en demande près de
# 2 Go et s'arrêterait sur un petit serveur, même avec de la mémoire d'échange. Construction seulement.
RUN NODE_OPTIONS=--max-old-space-size=3072 npm run build

ENV NODE_ENV=production
EXPOSE 3000

# SITE_USER / SITE_PASS (verrou Basic Auth) sont lus à l'exécution par proxy.ts → env runtime.
CMD ["npm", "run", "start"]
