'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { makeTheme, BackgroundTint, TitleFontKey, Theme, ThemeMode } from './theme';
import { readThemeMode, writeThemeMode } from './themeMode';

interface ThemeContextValue {
  th: Theme;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children, accent, defaultMode, tint, titleFont }: { children: React.ReactNode; accent?: string; defaultMode?: ThemeMode; tint?: BackgroundTint; titleFont?: TitleFontKey }) {
  // Default to daylight/paper Palova (or club's defaultMode). Real value is read
  // from the shared cookie after mount to avoid SSR/client mismatch.
  const [mode, setModeState] = useState<ThemeMode>(defaultMode ?? 'daylight');

  useEffect(() => {
    const saved = readThemeMode();
    if (!saved) return; // jamais choisi → le mode par défaut du club reste maître
    setModeState(saved);
    // Réécrit systématiquement : c'est ce qui MIGRE un choix historique encore rangé dans
    // le `localStorage` de cette origine vers le cookie partagé (sinon il ne partirait
    // jamais d'ici, et la plateforme resterait en jour).
    writeThemeMode(saved);
  }, []);

  const setMode = (m: ThemeMode) => {
    setModeState(m);
    writeThemeMode(m);
  };

  // Branding par club : accent + ambiance de fond. Défauts (bleu Palova / sable) si non fournis.
  const th = useMemo(() => makeTheme(mode, { accent, neon: true, tint, titleFont }), [mode, accent, tint, titleFont]);

  // Paint the document background so areas outside the app shell match the theme.
  useEffect(() => {
    document.body.style.background = th.bg;
    document.body.style.color = th.text;
  }, [th]);

  const value = useMemo<ThemeContextValue>(
    () => ({ th, mode, setMode, toggle: () => setMode(mode === 'floodlit' ? 'daylight' : 'floodlit') }),
    [th, mode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}

/**
 * **Un thème réécrit pour une partie de l'arbre.** Sert à la page joueur d'un tournoi
 * (`paperTheme`) : ses composants partagés se posent sur le papier sans être modifiés.
 *
 * ⚠️ `transform` doit être STABLE (une fonction de module) : il entre dans les dépendances
 * du `useMemo`, et une fonction recréée à chaque rendu referait le thème à chaque rendu.
 * ⚠️ Ne repeint PAS `document.body` : c'est le rôle du fournisseur racine, et deux effets
 * qui écrivent le même style se disputeraient à chaque changement de mode.
 */
export function ThemeOverride({ transform, children }: {
  transform: (th: Theme) => Theme;
  children: React.ReactNode;
}) {
  const parent = useTheme();
  const value = useMemo<ThemeContextValue>(
    () => ({ ...parent, th: transform(parent.th) }),
    [parent, transform],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
