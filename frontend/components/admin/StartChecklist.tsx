'use client';
import { useEffect, useState } from 'react';
import { api, OnboardingStatus } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { buildChecklist, checklistProgress, ONBOARDING_HIDDEN_KEY } from '@/lib/admin/onboarding';

/**
 * Carte « Guide de démarrage » du dashboard admin — ce qui reste APRÈS le wizard.
 *
 * Dérivée de l'état réel (onboarding-status) : se coche toute seule, disparaît quand tout est
 * fait, masquable par appareil (localStorage). Ne rend rien tant qu'elle n'est pas sûre d'être
 * utile.
 *
 * ⚠️ Elle ne porte plus de lien « Rouvrir le guide de démarrage » : deux objets ne peuvent pas
 * porter le même nom. Le jalon conditionnel « Terminer la mise en route » de `buildChecklist`
 * le remplace, et disparaît dès que le wizard est achevé.
 */
export function StartChecklist({ clubId, token }: { clubId: string; token: string }) {
  const { th } = useTheme();
  const [hidden, setHidden] = useState<boolean | null>(null); // null = pas encore lu (hydration-safe)
  const [status, setStatus] = useState<OnboardingStatus | null>(null);

  useEffect(() => {
    setStatus(null); // ne jamais afficher le statut d'un autre club pendant le refetch
    setHidden(window.localStorage.getItem(ONBOARDING_HIDDEN_KEY(clubId)) === 'hidden');
  }, [clubId]);

  useEffect(() => {
    if (hidden !== false) return;
    let alive = true;
    api.adminGetOnboardingStatus(clubId, token)
      .then((s) => { if (alive) setStatus(s); })
      .catch(() => { if (alive) setStatus(null); });
    return () => { alive = false; };
  }, [hidden, clubId, token]);

  if (hidden !== false || !status) return null;
  const items = buildChecklist(status);
  const { done, total } = checklistProgress(items);
  if (done === total) return null;

  const dismiss = () => {
    window.localStorage.setItem(ONBOARDING_HIDDEN_KEY(clubId), 'hidden');
    setHidden(true);
  };

  const accent = th.accent;
  const R = 24;
  const C = 2 * Math.PI * R;

  return (
    // Aux jetons du thème, comme StatCard et NavCard du même tableau de bord : la carte était
    // un aplat sombre au milieu d'un admin clair, et ne suivait pas le thème de l'utilisateur.
    <div style={{
      background: th.surface, borderRadius: 16,
      padding: '18px 20px', marginBottom: 18, position: 'relative',
      boxShadow: `inset 0 0 0 1px ${th.line}`,
    }}>
      <button type="button" onClick={dismiss} aria-label="Masquer le guide de démarrage"
        style={{ position: 'absolute', top: 10, right: 12, background: 'transparent', border: 'none', color: th.textFaint, fontSize: 15, cursor: 'pointer', padding: 4 }}>
        ✕
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', width: 58, height: 58, flexShrink: 0 }}>
          <svg width={58} height={58} viewBox="0 0 58 58" aria-hidden>
            <circle cx={29} cy={29} r={R} fill="none" stroke={th.line} strokeWidth={6} />
            <circle cx={29} cy={29} r={R} fill="none" stroke={accent} strokeWidth={6} strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={C * (1 - done / total)} transform="rotate(-90 29 29)" />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: th.text, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 800 }}>
            {done}/{total}
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ color: th.text, fontFamily: th.fontDisplay, fontSize: 18, fontWeight: 600 }}>Votre club prend forme 🚀</div>
          <div style={{ color: th.textMute, fontFamily: th.fontUI, fontSize: 12.5, marginTop: 3 }}>
            Encore {total - done} étape{total - done > 1 ? 's' : ''} pour finir de configurer votre club.
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 7, marginTop: 14 }}>
        {items.map((it) => it.done ? (
          <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 8, background: `${accent}14`, borderRadius: 9, padding: '8px 10px' }}>
            <span aria-hidden style={{ color: th.accentInk, fontSize: 12 }}>✓</span>
            <span style={{ color: th.textFaint, fontFamily: th.fontUI, fontSize: 12.5, textDecoration: 'line-through' }}>{it.label}</span>
            {/* cue lecteur d'écran : le barré visuel ne s'entend pas */}
            <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>(fait)</span>
          </div>
        ) : (
          <a key={it.key} href={it.href ?? '#'} style={{
            display: 'flex', alignItems: 'center', gap: 8, background: th.surface2,
            border: `1px solid ${th.line}`, borderRadius: 9, padding: '8px 10px', textDecoration: 'none',
          }}>
            <span aria-hidden style={{ color: th.textFaint, fontSize: 12 }}>○</span>
            <span style={{ color: th.text, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{it.label}</span>
            <span aria-hidden style={{ marginLeft: 'auto', color: th.accentInk, fontSize: 12 }}>→</span>
          </a>
        ))}
      </div>
    </div>
  );
}
