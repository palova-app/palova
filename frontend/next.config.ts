import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Montage d'essai `palova.test` (scripts/palova-test.ps1) : sans cette liste, le serveur de
  // dev refuse ses propres ressources aux sous-domaines de test. Sans effet en production.
  allowedDevOrigins: ['palova.test', '*.palova.test', 'palova2.test', '*.palova2.test'],
  // `/api/*` de la page part au backend, pour que le cookie de session HttpOnly parte tout
  // seul (spec 2026-09-30). En prod Caddy l'intercepte AVANT Next : cette réécriture ne sert
  // qu'en dev. Les routes du système de fichiers (app/api/vitrine) passent avant elle.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/:path*` }];
  },
};

export default nextConfig;
