'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import type { GroupChatView } from '@/lib/api';

// Bouton d'entrée du groupe de discussion — n'affiche rien tant que le groupe
// n'existe pas (créé à la clôture des inscriptions, cf. spec). Une fois fermé
// par le staff/J-A, reste visible (lecture seule) avec la mention "Fermé".
// Pastille (même gabarit que les pills de ShareActions) pour s'insérer dans
// le fil d'Ariane de la fiche tournoi/event, plutôt qu'un bloc à part sous
// la liste des inscrits.
export function GroupChatEntryButton({ view, onOpen }: { view: GroupChatView; onOpen: () => void }) {
  const { th } = useTheme();
  if (!view.exists) return null;
  // Pastille teintée accent (même formule que Chip tone="accent") : plus visible/lisible
  // qu'un simple contour, sans peser autant qu'un Btn primary plein.
  const fg = th.mode === 'floodlit' ? th.accent : th.ink;
  const bg = th.mode === 'floodlit' ? `${th.accent}1f` : `${th.accent}55`;
  return (
    <button type="button" onClick={onOpen} style={{
      cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7,
      border: 'none', background: bg, color: fg, borderRadius: 999,
      padding: '8px 14px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
    }}>
      <Icon name="chat" size={15} color={fg} />
      Groupe de discussion
      {view.closed && (
        <span style={{ color: th.textFaint, fontWeight: 500 }}>
          · Fermé{view.closedByName ? ` par ${view.closedByName}` : ''}
        </span>
      )}
    </button>
  );
}
