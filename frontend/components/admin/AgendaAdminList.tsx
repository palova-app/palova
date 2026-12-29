'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AgendaGroup } from '@/lib/admin/adminAgenda';
import { groupAccentColor } from '@/components/admin/AgendaAdminCard';

interface Props<T> {
  groups: AgendaGroup<T>[];
  renderCard: (item: T) => ReactNode;
  itemKey: (item: T) => string;
  emptyLabel: string;
  ready: boolean; // l'horloge `now` est connue → on peut classer/afficher
  /** 2 = grille 2 colonnes ≥ 900px (page Tournois) ; défaut 1 = liste empilée (Events). */
  columns?: 1 | 2;
  /**
   * Le chargement a échoué : ce qu'on annonce à la place de `emptyLabel`.
   *
   * ⚠️ « Aucun tournoi. » sur une panne réseau est un MENSONGE, pas une dégradation : le
   * gérant lit que ses 23 tournois ont disparu (constaté au balayage du 2026-08-10). Les
   * deux états — rien à montrer, et rien reçu — doivent se distinguer à l'écran.
   */
  loadError?: string | null;
  /** Relance le chargement. Sans lui, l'échec n'offre que le rechargement de la page. */
  onRetry?: () => void;
}

// Rend les sections de statut (point coloré + label + compteur) puis les cartes.
export function AgendaAdminList<T>({ groups, renderCard, itemKey, emptyLabel, ready, columns = 1, loadError, onRetry }: Props<T>) {
  const { th } = useTheme();
  if (loadError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontFamily: th.fontUI, color: th.text }}>
        <span>{loadError}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            style={{
              font: 'inherit', fontWeight: 700, cursor: 'pointer', color: th.accentInk,
              background: 'none', border: 'none', padding: 0, textDecoration: 'underline',
            }}
          >
            Réessayer
          </button>
        )}
      </div>
    );
  }
  if (!ready) return null;
  if (groups.length === 0) return <div style={{ fontFamily: th.fontUI, color: th.textMute }}>{emptyLabel}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {groups.map((g) => (
        <section key={g.key}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 2px 10px' }}>
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: groupAccentColor(th, g.key) }} />
            <b style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: th.text }}>{g.label}</b>
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textFaint }}>· {g.items.length}</span>
          </div>
          {columns === 2 ? (
            <div className="admin-cards-2col">
              {g.items.map((it) => <div key={itemKey(it)}>{renderCard(it)}</div>)}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {g.items.map((it) => <div key={itemKey(it)}>{renderCard(it)}</div>)}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
