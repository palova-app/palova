'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';

// Étoile de club favori, optimiste — épingle/désépingle une adhésion (préférence d'affichage
// privée, ordonne les listes de clubs). `preventDefault`/`stopPropagation` en défense en
// profondeur : dans ProfileMenu elle vit en sibling du bouton navigant, jamais imbriquée
// dedans (un <button> dans un <button> serait du HTML invalide), mais un futur appelant
// pourrait l'imbriquer sans y penser.
export function FavoriteStar({ clubId, clubName, token, initial, onChange }: {
  clubId: string;
  clubName: string;
  token: string;
  initial: boolean;
  onChange?: (isFavorite: boolean) => void;
}) {
  const { th } = useTheme();
  const [isFavorite, setIsFavorite] = useState(initial);
  const [busy, setBusy] = useState(false);

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const next = !isFavorite;
    setBusy(true);
    setIsFavorite(next); // optimiste
    try {
      const res = await api.setClubFavorite(clubId, next, token);
      setIsFavorite(res.isFavorite);
      onChange?.(res.isFavorite);
    } catch {
      setIsFavorite(!next); // rollback
    } finally {
      setBusy(false);
    }
  };

  const label = isFavorite ? `Retirer ${clubName} de mes favoris` : `Ajouter ${clubName} à mes favoris`;

  return (
    <button type="button" onClick={toggle} disabled={busy} aria-pressed={isFavorite} aria-label={label}
      style={{
        flexShrink: 0, width: 36, height: 36, border: 'none', background: 'transparent', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1,
      }}>
      <Icon name="star" size={19} color={isFavorite ? th.accentInk : th.textFaint} fill={isFavorite ? th.accent : 'none'} />
    </button>
  );
}
