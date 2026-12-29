'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { InstallState } from '@/lib/install';

/**
 * Tutoriel d'installation manuelle — Safari iOS (pas de prompt natif) et Android quand Chrome
 * met `beforeinstallprompt` en sourdine (typiquement après une désinstallation).
 *
 * ⚠️ Rendu UNIQUE de ce geste : il vivait en dur dans ProfileMenu, et `PushNudge` en a besoin
 * pour l'ancrage iPhone (le push y exige un site sur l'écran d'accueil). Deux copies
 * expliqueraient bientôt deux gestes différents.
 */
export function InstallHelpDialog({ state, onClose }: { state: InstallState; onClose: () => void }) {
  const { th } = useTheme();
  return (
    <div role="dialog" aria-label="Installer l'application" style={{
      position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div style={{ width: 340, maxWidth: '100%', background: th.surface, border: `1px solid ${th.line}`, borderRadius: 16, padding: 20, fontFamily: th.fontUI, color: th.text }}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Installer l'application</div>
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {state === 'android-manual' ? (
            <>
              <li>Ouvrez le <strong>menu de Chrome</strong> (⋮, en haut à droite)</li>
              <li>Choisissez <strong>« Installer l'application »</strong> (ou « Ajouter à l'écran d'accueil »)</li>
              <li>Validez avec <strong>Installer</strong></li>
            </>
          ) : (
            <>
              <li>Ouvrez le menu <strong>Partager</strong> de Safari</li>
              <li>Choisissez <strong>« Sur l'écran d'accueil »</strong></li>
              <li>Validez avec <strong>Ajouter</strong></li>
            </>
          )}
        </ol>
        <button onClick={onClose} style={{
          marginTop: 14, width: '100%', padding: '10px 0', borderRadius: 10, border: 'none', cursor: 'pointer',
          background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontWeight: 700, fontSize: 14,
        }}>Compris</button>
      </div>
    </div>
  );
}
