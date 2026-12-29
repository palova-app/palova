'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ClubDetail } from '@/lib/api';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { BackgroundTint, TitleFontKey, ThemeMode } from '@/lib/theme/theme';

interface ClubContextValue {
  slug: string | null;
  club: ClubDetail | null;
  loading: boolean;
  /** L'API n'a pas répondu (réseau, 5xx, backend en redémarrage) — À DISTINGUER de `club: null`,
   *  qui veut dire « ce club n'existe pas ». Cf. `isMissingClub`. */
  failed: boolean;
  refresh: () => void;
}
const ClubContext = createContext<ClubContextValue>({ slug: null, club: null, loading: false, failed: false, refresh: () => {} });

/**
 * Seul un 404/410 dit « ce club n'existe pas ». Tout le reste — `fetch` qui échoue, 500,
 * passerelle muette — est une PANNE.
 *
 * ⚠️ Sans cette distinction, tout échec retombait sur `club: null` et les écrans du club
 * annonçaient « Club introuvable. » : une coupure d'API de quelques secondes disait au
 * visiteur que le club n'existe pas, sur un écran vide et sans rien à réessayer.
 */
function isMissingClub(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return status === 404 || status === 410;
}

/** Reçoit le slug (lu par le layout serveur depuis l'en-tête x-club-slug),
 *  fetch le club et brande tout le sous-arbre. Slug null = plateforme. */
export function ClubProvider({ slug, children }: { slug: string | null; children: React.ReactNode }) {
  const [club, setClub] = useState<ClubDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(!!slug);
  const [failed, setFailed] = useState(false);

  // Recharge le club depuis l'API. Exposé via le contexte (refresh) pour que les
  // changements de réglages du back-office (paiement en ligne, tarifs, fenêtres…) se
  // reflètent dans le reste de l'app sans rechargement de page — le provider étant monté
  // à la racine, son effet de montage ne re-fetch jamais autrement (deps [slug] stable).
  // En cas d'échec transitoire d'un refresh manuel on garde le club courant (pas de blanc).
  // ⚠️ C'est AUSSI le « Réessayer » de l'écran de panne : un échec doit donc y laisser
  // `failed` à vrai, sinon le bouton transformerait la panne en « Club introuvable ».
  const refresh = useCallback(async () => {
    if (!slug) return;
    try {
      setClub(await api.getClub(slug));
      setFailed(false);
    } catch (err) {
      if (isMissingClub(err)) { setClub(null); setFailed(false); }
      // Panne : on garde le club courant s'il y en avait un (pas de blanc), et l'écran de
      // panne reste tel quel s'il n'y en avait pas.
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) { setClub(null); setLoading(false); setFailed(false); return; }
    let cancelled = false;
    setLoading(true);
    api.getClub(slug)
      .then((c) => { if (!cancelled) { setClub(c); setFailed(false); } })
      .catch((err) => { if (!cancelled) { setClub(null); setFailed(!isMissingClub(err)); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug]);

  return (
    <ClubContext.Provider value={{ slug, club, loading, failed, refresh }}>
      <ThemeProvider
        accent={club?.accentColor}
        defaultMode={club?.defaultThemeMode as ThemeMode | undefined}
        tint={club?.backgroundTint as BackgroundTint | undefined}
        titleFont={club?.titleFont as TitleFontKey | undefined}
      >
        {children}
      </ThemeProvider>
    </ClubContext.Provider>
  );
}

export function useClub(): ClubContextValue { return useContext(ClubContext); }
