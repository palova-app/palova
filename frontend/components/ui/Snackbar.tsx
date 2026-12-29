'use client';
import { ReactNode, useEffect } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';

/**
 * Accusé de réception flottant — même gabarit que le toast « Vous avez rejoint la partie »
 * d'`OpenMatchModals` (pilule sombre centrée en bas, tapable pour la fermer tout de suite,
 * `role="status"` pour l'annonce lecteur d'écran), rendu partageable pour les surfaces qui
 * n'ont pas de bandeau où poser leur confirmation.
 *
 * ⚠️ Au-dessus de TOUT (`Z.gate` + 10) : une feuille se ferme au moment où le toast s'ouvre,
 * mais une confirmation cachée derrière un calque ne confirme rien.
 * ⚠️ Le compte à rebours appartient au composant, pas à l'appelant — un `setTimeout` posé
 * dans un `onCreated` ne se nettoie pas quand la page se démonte.
 */
export function Snackbar({ children, onClose, durationMs = 4500 }: {
  children: ReactNode;
  onClose: () => void;
  durationMs?: number;
}) {
  const { th } = useTheme();
  useEffect(() => {
    const t = setTimeout(onClose, durationMs);
    return () => clearTimeout(t);
  }, [onClose, durationMs]);

  return (
    <div role="status" onClick={onClose} style={{
      position: 'fixed', left: '50%', bottom: 'calc(var(--pl-bottom-nav, 0px) + 20px)', transform: 'translateX(-50%)', zIndex: 210,
      width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
      background: th.text, color: th.bg, borderRadius: 12, padding: '12px 16px',
      fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, boxShadow: th.shadow,
    }}>
      <span aria-hidden style={{ color: ACCENTS.emerald, fontSize: 16, fontWeight: 800 }}>✓</span>
      <span style={{ flex: 1 }}>{children}</span>
    </div>
  );
}
