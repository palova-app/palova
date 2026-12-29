'use client';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { lockScroll, unlockScroll } from '@/lib/scrollLock';

// Dialogues centrés, avec défilement intérieur sur les petits écrans.
export function SheetShell({
  onClose,
  label,
  children,
  appearance = 'default',
}: {
  onClose: () => void;
  /** aria-label du dialogue. */
  label: string;
  children: React.ReactNode;
  /** Same geometry and surface as the reservation dialog. */
  appearance?: 'default' | 'reservation';
}) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  const reservation = appearance === 'reservation';
  const panelRef = useRef<HTMLDivElement>(null);
  // ⚠️ Le déclencheur se lit AU RENDU, pas dans l'effet : un champ `autoFocus` du contenu a
  // déjà pris le focus quand l'effet tourne, et on retiendrait ce champ au lieu du bouton.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null));

  useEffect(() => {
    lockScroll();
    // ⚠️ Ne jamais reprendre le focus à un champ `autoFocus` du contenu (recherche de membre à
    // la caisse, ajout d'un joueur) : on ne focalise le panneau que si rien dedans ne l'a.
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();
    return () => {
      unlockScroll();
      if (opener?.isConnected) opener.focus();
    };
  }, [opener]);

  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const panel = e.currentTarget;
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]',
    )).filter((element) => element.tabIndex >= 0
      && !element.matches(':disabled, input[type="hidden"]')
      && !element.closest('[hidden], [inert], [aria-hidden="true"]')
      && getComputedStyle(element).display !== 'none'
      && getComputedStyle(element).visibility !== 'hidden');
    if (focusable.length === 0) {
      e.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || active === panel)) {
      e.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: 16,
        boxSizing: 'border-box',
        alignItems: 'center',
      }}
    >
      <div
        data-overlay
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          background: 'rgba(0,0,0,0.45)',
          backdropFilter: 'blur(2px)',
          animation: 'sp-fade .25s ease',
        }}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={trapTab}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={{
          position: 'relative',
          width: reservation ? '100%' : isDesktop ? 'min(420px, 92vw)' : '100%',
          maxWidth: reservation ? 480 : undefined,
          boxSizing: 'border-box',
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          background: th.bgElev,
          borderRadius: reservation ? 28 : 18,
          boxShadow: reservation ? '0 14px 50px rgba(0,0,0,0.34)' : '0 -8px 40px rgba(0,0,0,0.3)',
          animation: 'sp-fade .2s ease',
          padding: reservation ? '0' : '8px 14px 14px',
          outline: 'none',
          color: th.text,
          fontFamily: th.fontUI,
          fontSize: 13,
        }}
      >
        {children}
      </div>
    </div>
  );
}
