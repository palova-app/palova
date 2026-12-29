'use client';
import { ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { dangerBanner, Z } from '@/lib/theme/theme';
import { lockScroll, unlockScroll } from '@/lib/scrollLock';
import { Icon } from './Icon';
import { ConfirmDialog } from './ConfirmDialog';

export interface DialogShellProps {
  /** Titre affiché ET nom accessible du dialogue. */
  title: string;
  /** Largeur desktop en px (560 · 700 · 720 · 760 · 860). Plein écran sur mobile. */
  width?: number;
  /**
   * Boutons du pied (Enregistrer / Annuler). Rendus HORS du conteneur défilant.
   * Peut être une fonction `(requestClose) => ReactNode` : un bouton d'annulation dans le
   * pied DOIT l'utiliser (jamais `onClose` directement) pour passer par la garde de saisie —
   * sinon c'est le geste d'annulation le plus évident qui jette la saisie sans confirmation.
   */
  footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  /**
   * Échec de l'enregistrement. Rendu dans le pied : posé dans le corps de page, il serait
   * derrière le voile — invisible au moment où il compte (même piège que ConfirmDialog.error).
   */
  error?: ReactNode;
  /** Saisie en cours : la fermeture (✕, voile, Échap) demande alors confirmation. */
  dirty?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function DialogShell({ title, width = 720, footer, error, dirty = false, onClose, children }: DialogShellProps) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);

  // Une seule porte de sortie : ✕, voile et Échap passent tous par la garde.
  const requestClose = useCallback(() => {
    if (dirty) setConfirming(true);
    else onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // La confirmation est sœur du panneau (cf. rendu ci-dessous), donc hors de portée du
      // piège de focus du panneau : sans ce cas, Échap rappelait requestClose() qui, avec
      // `confirming` déjà vrai, ne faisait rien — piège clavier, la souris devenait la seule
      // sortie (WCAG 2.1.2).
      if (confirming) { setConfirming(false); return; }
      requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [requestClose, confirming]);

  useEffect(() => { lockScroll(); return () => unlockScroll(); }, []);

  // Focus sur le PANNEAU, jamais sur le premier champ : sur mobile cela ouvrirait le clavier
  // par-dessus la feuille en cours d'animation. Le focus revient au déclencheur à la fermeture,
  // sinon la navigation clavier repart du haut de page après chaque édition.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  // Piège de focus : Tab ne doit pas emmener derrière le voile. Se suspend tant que la
  // confirmation est ouverte : ses boutons ne sont jamais dans panelRef (elle est sa sœur),
  // donc le piège du panneau les rendait inatteignables au clavier — Tab depuis le dernier
  // focusable du panneau renvoyait perpétuellement au premier au lieu de laisser passer.
  useEffect(() => {
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panelRef.current || confirming) return;
      const f = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (f.length === 0) return;
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panelRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onTab);
    return () => window.removeEventListener('keydown', onTab);
  }, [confirming]);

  const bar = { display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 } as const;
  const footerContent = typeof footer === 'function' ? footer(requestClose) : footer;
  const hasFooter = Boolean(footerContent || error);

  return (
    // ⚠️ `zIndex: Z.dialog` sur ce conteneur crée un CONTEXTE D'EMPILEMENT : la hiérarchie
    // Z.dialog < Z.menu < Z.confirm de lib/theme/theme.ts ne vaut qu'À L'INTÉRIEUR de ce sous-arbre
    // (dialogue + confirmation, qui en hérite en étant son enfant). Vu du reste de la page,
    // tout ce sous-arbre est plafonné à Z.dialog — ne pas croire la hiérarchie globale.
    <div style={{
      position: 'fixed', inset: 0, zIndex: Z.dialog, display: 'flex',
      alignItems: isDesktop ? 'center' : 'stretch', justifyContent: 'center',
      padding: isDesktop ? 20 : 0,
    }}>
      <div data-testid="dialog-overlay" onClick={requestClose}
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', animation: 'sp-fade .2s ease' }} />

      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        style={{
          position: 'relative', display: 'flex', flexDirection: 'column',
          width: isDesktop ? `min(${width}px, 94vw)` : '100%',
          maxHeight: isDesktop ? '90vh' : undefined,
          height: isDesktop ? undefined : '100dvh',
          background: th.surface, borderRadius: isDesktop ? 20 : 0,
          boxShadow: th.shadow, overflow: 'hidden', outline: 'none',
        }}>

        <div style={{ ...bar, justifyContent: 'space-between', padding: '14px 16px', borderBottom: `1px solid ${th.line}` }}>
          <h2 id={titleId} style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 20, margin: 0, color: th.text }}>{title}</h2>
          <button type="button" onClick={requestClose} aria-label="Fermer"
            style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 999, width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Icon name="x" size={17} color={th.text} />
          </button>
        </div>

        <div data-testid="dialog-body" style={{
          flex: 1, overflowY: 'auto',
          // Sans pied ni erreur, aucun bloc de pied n'est rendu donc aucun
          // env(safe-area-inset-bottom) : le corps doit alors le porter lui-même, sinon le
          // bas du contenu passe sous la barre d'accueil sur iOS.
          padding: hasFooter ? '4px 16px 16px' : `4px 16px calc(16px + ${isDesktop ? '0px' : 'env(safe-area-inset-bottom)'})`,
        }}>
          {children}
        </div>

        {hasFooter && (
          <div style={{
            flexShrink: 0, borderTop: `1px solid ${th.line}`, background: th.surface,
            padding: `12px 16px calc(12px + ${isDesktop ? '0px' : 'env(safe-area-inset-bottom)'})`,
            display: 'flex', flexDirection: 'column', gap: 10,
          }}>
            {error && <div role="alert" style={dangerBanner(th)}>{error}</div>}
            {footerContent && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{footerContent}</div>}
          </div>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title="Abandonner les modifications ?"
          message="Les changements non enregistrés seront perdus."
          confirmLabel="Abandonner"
          cancelLabel="Continuer la saisie"
          onConfirm={() => { setConfirming(false); onClose(); }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
