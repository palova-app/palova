import { getCookie, writeCookie } from '../session/session';
import type { ThemeMode } from './theme';

/**
 * Mémorise le mode jour/nuit CHOISI par le lecteur.
 *
 * ⚠️ Un COOKIE, jamais `localStorage` : le stockage local est cloisonné par ORIGINE, donc
 * `demo.palova.fr` et `palova.fr` n'y partagent rien — le mode nuit posé sur le site d'un
 * club se perdait au premier pas vers la plateforme (ou vers un autre club), qui repartait
 * en jour sans que rien ne l'explique. Le cookie est posé sur la racine du domaine visité
 * (`.palova.fr`) par la logique de domaine de `session.ts` → un choix vaut pour tout le
 * domaine. Strictement fonctionnel, donc exempté de consentement (comme `palova_consent`).
 *
 * ⚠️ En dev (`*.localhost`), le cookie reste hôte-only — Chrome refuse tout cookie partagé
 * entre `*.localhost` : le partage entre sous-domaines ne s'observe qu'en prod, exactement
 * comme pour la session (cf. le pont dev-only de `postAuth`).
 */
export const THEME_COOKIE = 'palova_theme';

/** Ancienne clé `localStorage`, LUE en repli (et migrée au montage par `ThemeProvider`) :
 *  sans elle, tous ceux qui avaient déjà choisi repartiraient au mode par défaut. C'est
 *  aussi la clé qu'écrit la recette de la skill projet `verify` pour forcer le thème. */
export const THEME_LEGACY_KEY = 'palova-theme';

const MAX_AGE = 60 * 60 * 24 * 365; // 1 an

function valid(v: string | null | undefined): ThemeMode | null {
  return v === 'floodlit' || v === 'daylight' ? v : null;
}

/** Le mode choisi, ou `null` si le lecteur n'a jamais tranché — auquel cas c'est le mode
 *  par défaut du club qui doit rester maître. */
export function readThemeMode(): ThemeMode | null {
  if (typeof document === 'undefined') return null;
  const fromCookie = valid(getCookie(THEME_COOKIE));
  if (fromCookie) return fromCookie;
  try {
    return valid(localStorage.getItem(THEME_LEGACY_KEY));
  } catch {
    return null; // stockage indisponible (navigation privée verrouillée)
  }
}

export function writeThemeMode(mode: ThemeMode): void {
  writeCookie(THEME_COOKIE, mode, MAX_AGE);
}
