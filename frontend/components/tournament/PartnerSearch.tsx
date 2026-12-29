'use client';
import { useEffect, useState } from 'react';
import { api, ClubMemberSearchResult, MEMBER_LIST_MAX } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { LevelChip } from '@/components/player/LevelChip';
import { Icon } from '@/components/ui/Icon';
import { FriendsQuickRow } from '@/components/social/FriendsQuickRow';

// Annuaire du club : recherche d'un coéquipier par nom (membres actifs uniquement).
export function PartnerSearch({ slug, token, selected, onSelect, onClear, disabled, excludeIds, keepOpenOnSelect, autoFocus }: {
  slug: string;
  token: string;
  selected: ClubMemberSearchResult | null;
  onSelect: (m: ClubMemberSearchResult) => void;
  onClear: () => void;
  disabled?: boolean;
  /** Ids à masquer des résultats (ex. partenaires déjà ajoutés). */
  excludeIds?: string[];
  /** Garde le menu ouvert après une sélection — pour enchaîner les ajouts (multi). */
  keepOpenOnSelect?: boolean;
  /** Focus + ouvre le menu au montage (ex. panneau d'ajout qui vient de s'ouvrir → amis visibles tout de suite). */
  autoFocus?: boolean;
}) {
  const { th } = useTheme();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ClubMemberSearchResult[]>([]);
  const [open, setOpen] = useState(!!autoFocus);

  useEffect(() => {
    if (selected || !open) return;
    const query = q.trim();
    const handle = setTimeout(() => {
      api.searchClubMembers(slug, query, token)
        .then(setResults)
        .catch(() => setResults([]));
    }, query ? 250 : 0);
    return () => clearTimeout(handle);
  }, [q, slug, token, selected, open]);

  const visible = (excludeIds?.length ? results.filter((m) => !excludeIds.includes(m.id)) : results).slice(0, MEMBER_LIST_MAX);

  const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 11, padding: '11px 13px', fontFamily: th.fontUI, fontSize: 14, color: th.text };
  // Champ de recherche « voyant » : loupe à gauche + bordure à l'accent du club + halo au focus.
  const searchFieldStyle: React.CSSProperties = { ...inputStyle, border: `1.5px solid ${th.accent}`, padding: '13px 14px 13px 42px', fontSize: 15, outline: 'none', boxShadow: open ? `0 0 0 3px ${th.accent}22` : 'none', transition: 'box-shadow .15s ease' };

  if (selected) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ ...inputStyle, flex: 1, display: 'flex', alignItems: 'center' }}>{selected.firstName} {selected.lastName}</div>
        <button onClick={onClear} disabled={disabled} style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.textMute, cursor: 'pointer', borderRadius: 11, padding: '10px 14px', fontFamily: th.fontUI, fontSize: 13.5, whiteSpace: 'nowrap' }}>Changer</button>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative' }}>
      <span aria-hidden style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
        <Icon name="search" size={18} color={th.textMute} />
      </span>
      <input value={q} onChange={(e) => setQ(e.target.value)}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        placeholder="Cliquez pour voir les membres, ou tapez un nom…" disabled={disabled} style={searchFieldStyle} />
      {open && (
        // Encart EN PLACE, jamais un menu flottant (2026-08-31) : même forme que le sélecteur
        // de la Caisse — la liste pousse ce qui suit au lieu de le recouvrir. Le geste de
        // sortie appartient à l'hôte (« Annuler » du roster), il n'y a rien à refermer ici.
        // ⚠️ `fadeColor` suit le fond de CET encart : au défaut (th.surface) le fondu du rail
        // d'amis dessinerait une bande claire le long du bord droit (piège des rails de cartes).
        <div style={{ marginTop: 6, maxHeight: 320, overflowY: 'auto', background: th.surface2, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: 10 }}>
          <FriendsQuickRow slug={slug} token={token} excludeIds={excludeIds ?? []} query={q} fadeColor={th.surface2}
            onPick={(f) => { onSelect(f); setQ(''); if (!keepOpenOnSelect) setOpen(false); }} />
          {visible.length === 0
            ? <div style={{ padding: '10px 5px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>Aucun membre trouvé.</div>
            : visible.map((m) => (
                <button key={m.id} onMouseDown={(e) => { e.preventDefault(); onSelect(m); setQ(''); if (!keepOpenOnSelect) setOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer', padding: '10px 5px', fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
                  {m.firstName} {m.lastName}
                  <LevelChip level={m.level} size="xs" />
                </button>
              ))}
        </div>
      )}
    </div>
  );
}
