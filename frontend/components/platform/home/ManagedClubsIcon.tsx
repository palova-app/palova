'use client';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, ManagedClub } from '@/lib/api';
import { goToClubAdmin } from '@/lib/session/postAuth';
import { Icon } from '@/components/ui/Icon';

/**
 * Accès au back-office depuis l'en-tête de palova.fr — même icône (grille), même place et même
 * geste que le raccourci « Espace club » d'un hôte club (`ClubNav`, où `ProfileMenu` rappelle en
 * commentaire que ce raccourci vit dans l'en-tête et nulle part ailleurs).
 *
 * Remplace la carte « GESTION » pleine largeur qui ouvrait la page : 120 px de bandeau apricot
 * au-dessus du hero, pour un seul lien, sur une page dont le sujet est de JOUER. La carte
 * (`ManagedClubsCard`) survit dans l'archive figée `/archive/accueil-connecte`.
 *
 * ⚠️ Navigation par `goToClubAdmin`, jamais par une ancre : en dev, les cookies `*.localhost`
 * ne se partagent pas entre sous-domaines, et c'est le pont de session qui porte le jeton.
 */
export function ManagedClubsIcon({ token }: { token: string }) {
  const { th } = useTheme();
  const [clubs, setClubs] = useState<ManagedClub[] | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { api.getMyClubs(token).then(setClubs).catch(() => setClubs([])); }, [token]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!clubs || clubs.length === 0) return null;

  const btn: React.CSSProperties = {
    width: 38, height: 38, borderRadius: '50%', border: 'none', padding: 0, cursor: 'pointer',
    background: th.surface2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  };

  // Un seul club : pas de menu à ouvrir pour un seul choix — le bouton EST le raccourci, et son
  // nom accessible porte le club (12 boutons homonymes, c'est le piège des listes d'actions).
  if (clubs.length === 1) {
    const c = clubs[0];
    return (
      <button onClick={() => goToClubAdmin(c.slug, token, c.clubId)}
        aria-label={`Espace club — ${c.name}`} title={`Espace club — ${c.name}`} style={btn}>
        <Icon name="grid" size={19} color={th.text} />
      </button>
    );
  }

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button onClick={() => setOpen((o) => !o)} aria-label="Espace club" title="Espace club"
        aria-haspopup="menu" aria-expanded={open} style={btn}>
        <Icon name="grid" size={19} color={th.text} />
      </button>
      {open && (
        <div role="menu" aria-label="Espace club" style={{
          position: 'absolute', top: 46, right: 0, minWidth: 220, zIndex: 60,
          background: th.surface, border: `1px solid ${th.line}`, borderRadius: 14,
          boxShadow: th.shadowSoft, overflow: 'hidden', padding: '6px 0',
        }}>
          {clubs.map((c) => (
            <button key={c.clubId} role="menuitem"
              onClick={() => { setOpen(false); goToClubAdmin(c.slug, token, c.clubId); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, width: '100%', border: 'none',
                background: 'transparent', cursor: 'pointer', textAlign: 'left', padding: '9px 14px',
                fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text,
              }}>
              <Icon name="grid" size={15} color={th.textMute} />Espace club — {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
