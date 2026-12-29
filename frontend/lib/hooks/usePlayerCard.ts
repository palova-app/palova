'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, PlayerProfile } from '@/lib/api';

/**
 * Chargement d'une fiche joueur : le bilan, la courbe, et l'historique paginé + cherchable.
 *
 * ⚠️ **Partagé par les DEUX écrans qui rendent une fiche** — `/joueurs/:id` (celle d'un autre)
 * et « Mon profil › Niveau » (la mienne). C'est ce qui garantit qu'ils affichent la même chose :
 * même requête, même pagination, même recherche. Les deux avaient déjà divergé une fois
 * (agrégat serveur d'un côté, calcul client de l'autre) ; recopier cette mécanique dans la page
 * de profil aurait rouvert la porte.
 *
 * `userId` à `null` = rien à charger (l'appelant ne connaît pas encore son propre id, ou
 * l'écran n'a pas à interroger le serveur) : aucun appel n'est émis.
 */
export const PLAYER_CARD_PAGE = 10;

export interface PlayerCard {
  profile: PlayerProfile | null;
  loading: boolean;
  error: string | null;
  loadingMore: boolean;
  /** Texte tapé — suit la frappe, sans attendre la requête. */
  search: string;
  onSearch: (value: string) => void;
  onLoadMore: () => void;
}

export function usePlayerCard(userId: string | null, token: string | null): PlayerCard {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [matchesLimit, setMatchesLimit] = useState(PLAYER_CARD_PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  // `search` suit la frappe, `appliedSearch` ne bouge qu'à la pause — le filtrage se fait
  // côté serveur, une requête par caractère serait absurde.
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (limit: number, query: string) => {
    if (!token || !userId) return;
    // ⚠️ Garde anti-course : en tapant, plusieurs requêtes sont en vol et rien ne garantit
    // qu'elles reviennent dans l'ordre — sans ce jeton, la réponse d'une recherche abandonnée
    // pouvait écraser celle de la recherche en cours, et l'écran contredisait le champ.
    const id = ++requestId.current;
    try {
      setError(null);
      const next = await api.getPlayerProfile(userId, token, limit, query);
      if (requestId.current !== id) return;
      setProfile(next);
    } catch (e) {
      if (requestId.current === id) setError((e as Error).message);
    } finally {
      if (requestId.current === id) { setLoading(false); setLoadingMore(false); }
    }
  }, [token, userId]);

  useEffect(() => { load(matchesLimit, appliedSearch); }, [load, matchesLimit, appliedSearch]);

  const onLoadMore = () => { setLoadingMore(true); setMatchesLimit((n) => n + PLAYER_CARD_PAGE); };

  // Une nouvelle recherche repart de la première page : garder une pagination élargie ferait
  // remonter 30 résultats pour un mot qui n'en a que deux.
  const onSearch = (value: string) => { setSearch(value); setMatchesLimit(PLAYER_CARD_PAGE); };

  return { profile, loading, error, loadingMore, search, onSearch, onLoadMore };
}
