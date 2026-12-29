'use client';
import { useState } from 'react';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn } from '@/components/ui/atoms';

/**
 * Écran d'attente des pages de club, quand il n'y a pas encore de club à afficher :
 * chargement, PANNE de l'API, ou club réellement inexistant.
 *
 * ⚠️ La panne et le club inexistant ne disent pas la même chose. Les trois écrans
 * (accueil du club, Réserver, Parties) annonçaient « Club introuvable. » dans les deux cas :
 * une coupure d'API de quelques secondes — un backend qui redémarre, un réseau mobile qui
 * saute — affirmait donc au visiteur que le club n'existe pas, sur un écran vide et sans
 * rien à réessayer. C'est `ClubProvider.failed` qui les sépare (cf. `isMissingClub`).
 */
export function ClubFallback() {
  const { loading, failed, refresh } = useClub();
  const { th } = useTheme();
  const [retrying, setRetrying] = useState(false);

  const center: React.CSSProperties = {
    minHeight: '100vh', background: th.bg, display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 14, padding: '0 24px',
    textAlign: 'center', fontFamily: th.fontUI,
  };

  if (loading) return <div style={{ ...center, color: th.textFaint }}>Chargement…</div>;

  if (failed) {
    const retry = async () => {
      setRetrying(true);
      try { await refresh(); } finally { setRetrying(false); }
    };
    return (
      <div style={center}>
        <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 22, color: th.text, letterSpacing: -0.2 }}>
          Connexion perdue
        </div>
        <div style={{ fontSize: 14, color: th.textMute, lineHeight: 1.5, maxWidth: 320 }}>
          Le club n’a pas répondu. Vérifiez votre connexion, puis réessayez.
        </div>
        <Btn icon="repeat" onClick={retry} disabled={retrying}>
          {retrying ? 'Nouvelle tentative…' : 'Réessayer'}
        </Btn>
      </div>
    );
  }

  return <div style={{ ...center, color: th.textMute }}>Club introuvable.</div>;
}
