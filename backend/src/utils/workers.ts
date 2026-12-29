import os from 'node:os';

/**
 * Combien de process servent les requêtes.
 *
 * **1 par défaut, volontairement** : tant que la mesure ne le réclame pas, un seul process est
 * plus simple à observer et à déboguer, et le tir du 2026-08-06 montre que la marge est là
 * (cf. `loadtest/RESULTATS-2026-08-06.md`). Tout est prêt pour en ouvrir plusieurs — bus
 * temps réel, présence partagée, verrou des tâches planifiées — il ne reste que ce réglage.
 *
 * `WORKERS=auto` prend le nombre de cœurs. Sur 2 vCPU, attendre ~+30 % seulement : Postgres et
 * Caddy occupent déjà 0,6 cœur.
 */
export function nombreDeWorkers(brut = process.env.WORKERS, coeurs = os.cpus().length): number {
  if (!brut) return 1;
  const v = brut.trim().toLowerCase();
  if (v === 'auto') return Math.max(1, coeurs);
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < 1) return 1;      // valeur illisible → on ne change rien
  return Math.min(n, Math.max(1, coeurs * 2));      // garde-fou : jamais plus du double des cœurs
}
