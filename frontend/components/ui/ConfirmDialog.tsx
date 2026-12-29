'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { dangerBanner, Z } from '@/lib/theme/theme';
import { Btn } from './atoms';
interface ConfirmDialogProps {
  title: string;
  /** Ligne de contexte mise en avant (ex. « Terrain 3 · sam. 15h00 »). */
  detail?: ReactNode;
  /** Explication / conséquence de l'action. */
  message?: ReactNode;
  /**
   * Échec de la tentative précédente. Rendu DANS la modale — un appelant qui poserait ce
   * message dans le corps de page derrière le voile le rendrait invisible tant que la
   * modale reste ouverte (audit superadmin §6.1).
   */
  error?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Désactive les boutons et l'overlay pendant la requête. */
  busy?: boolean;
  /** Désactive le bouton d'action (ex. champ obligatoire vide). */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * Seconde voie de sortie POSITIVE (ex. « Régler au club » à côté de « Payer maintenant »).
   * Distincte de `onCancel`, qui renonce : celle-ci accomplit l'action autrement.
   */
  secondaryLabel?: string;
  onSecondary?: () => void;
}

/**
 * Confirmation thémée — même chrome que les feuilles du cockpit (`DrawScoreSheet`) :
 * CENTRÉE sur desktop, feuille remontant du bas sur mobile (le pouce y est). Elle tombait
 * du haut de l'écran, collée à la barre du navigateur, loin du geste qui l'avait ouverte.
 * Le bouton d'action est en variante `danger` (action destructive).
 *
 * ⚠️ Pas de ✕ ni d'Échap ici : empilée sur un `DialogShell` (qui écoute Échap sur `window`),
 * un Échap fermerait les deux calques d'un coup. « Retour » est la sortie.
 */
export function ConfirmDialog({
  title, detail, message, error, confirmLabel = 'Confirmer', cancelLabel = 'Retour',
  busy = false, confirmDisabled = false, onConfirm, onCancel, secondaryLabel, onSecondary,
}: ConfirmDialogProps) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  return (
    <div onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: Z.confirm, display: 'flex', pointerEvents: 'auto',
        alignItems: isDesktop ? 'center' : 'flex-end', justifyContent: 'center',
        padding: isDesktop ? 20 : 0,
      }}>
      <div onClick={busy ? undefined : onCancel} style={{ position: 'absolute', inset: 0, background: 'rgba(8,14,24,.45)', backdropFilter: 'blur(3px)', animation: 'sp-fade .2s ease' }} />
      <div role="dialog" aria-modal="true" style={{
        position: 'relative', overflow: 'hidden', boxSizing: 'border-box',
        width: '100%', maxWidth: isDesktop ? 460 : '100%', maxHeight: '92dvh', overflowY: 'auto',
        background: th.bg, borderRadius: isDesktop ? 22 : '22px 22px 0 0',
        boxShadow: '0 24px 70px rgba(8,14,24,.35)',
        padding: isDesktop ? '24px 24px 22px' : '10px 18px calc(18px + env(safe-area-inset-bottom))',
        display: 'flex', flexDirection: 'column', gap: 14,
        animation: isDesktop ? 'sp-fade .2s ease' : 'sp-sheet-in .3s cubic-bezier(.2,.8,.2,1)',
      }}>
        {!isDesktop && (
          <div aria-hidden style={{ width: 36, height: 4, borderRadius: 999, background: th.lineStrong, margin: '2px auto 4px' }} />
        )}
        <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 22, color: th.text, letterSpacing: -0.4, lineHeight: 1.2 }}>{title}</div>
        {detail && (
          <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}`, borderRadius: 14, padding: '12px 14px' }}>{detail}</div>
        )}
        {message && (
          <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, lineHeight: 1.5 }}>{message}</div>
        )}
        {error && (
          <div style={dangerBanner(th)}>{error}</div>
        )}
        {secondaryLabel && onSecondary ? (
          // 3 actions : le CTA principal a sa propre rangée pleine largeur ; Retour + secondaire
          // se partagent la rangée du dessous (cf. commit b992ec6a).
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6 }}>
            <Btn variant="danger" onClick={onConfirm} disabled={busy || confirmDisabled} full>{busy ? '…' : confirmLabel}</Btn>
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn variant="surface" onClick={onCancel} disabled={busy} style={{ flex: 1 }}>{cancelLabel}</Btn>
              <Btn variant="ghost" onClick={onSecondary} disabled={busy} style={{ flex: 1 }}>{secondaryLabel}</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
            <Btn variant="surface" onClick={onCancel} disabled={busy} style={{ flex: '0 0 38%' }}>{cancelLabel}</Btn>
            <Btn variant="danger" onClick={onConfirm} disabled={busy || confirmDisabled} style={{ flex: 1 }}>{busy ? '…' : confirmLabel}</Btn>
          </div>
        )}
      </div>
    </div>
  );
}
