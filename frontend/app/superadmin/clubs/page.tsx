'use client';
import { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, PlatformClub } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ChangeSlugDialog } from '@/components/superadmin/ChangeSlugDialog';
import { Chip } from '@/components/ui/atoms';
import { FacetChip } from '@/components/ui/FacetChip';
import { formatDate } from '@/lib/platform/platformBilling';
import { playerLabel } from '@/lib/names';

// Nombre de lignes rendues avant de replier le reste derrière « Charger plus » — pas de
// pagination serveur sur cette table (recherche client seule), même mécanique que
// « Passées »/Mon agenda.
const CLUBS_PAGE_SIZE = 20;

// Vues de triage : ce qu'un super-admin vient réellement chercher dans cette liste
// (les clubs qui demandent une action), pas un filtre exhaustif par énumération.
type View = 'all' | 'suspended';
const MATCHES_VIEW: Record<View, (c: PlatformClub) => boolean> = {
  all: () => true,
  suspended: (c) => c.status === 'SUSPENDED',
};

type SortKey = 'created' | 'name' | 'adherents' | 'resources';
// Premier clic sur une colonne : le sens qui répond à la question qu'on se pose
// (« les plus récents », « les plus gros »), pas systématiquement croissant.
const SORT_FIRST_DIR: Record<SortKey, 'asc' | 'desc'> = {
  created: 'desc', name: 'asc', adherents: 'desc', resources: 'desc',
};

function compareBy(key: SortKey, a: PlatformClub, b: PlatformClub): number {
  switch (key) {
    case 'name': return a.name.localeCompare(b.name, 'fr');
    case 'adherents': return a.counts.adherents - b.counts.adherents;
    case 'resources': return a.counts.resources - b.counts.resources;
    case 'created': return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  }
}

export default function SuperAdminClubs() {
  const { th } = useTheme();
  const { token } = useAuth();
  const [clubs, setClubs] = useState<PlatformClub[]>([]);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<PlatformClub | null>(null);   // club dont on confirme le changement de statut
  const [slugTarget, setSlugTarget] = useState<PlatformClub | null>(null); // club dont on change l'alias
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(CLUBS_PAGE_SIZE);
  const [view, setView] = useState<View>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'created', dir: 'desc' });
  // Surlignage de la ligne survolée : sur 8 colonnes, suivre une ligne de l'œil est la vraie
  // tâche de lecture. Un zébrage `surface2` avait été essayé — invisible dans ce thème
  // (surface2 ≈ bgElev), il promettait un repère qu'il ne rendait pas.
  const [hovered, setHovered] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!token) return;
    setLoadError(null);
    api.platformClubs(token).then(setClubs).catch(() => setLoadError('Impossible de charger les clubs. Réessayez.'));
  }, [token]);

  useEffect(load, [load]);

  // Recherche d'abord : les compteurs des vues de triage comptent DANS la recherche courante
  // (une chip annonce ce qu'on obtiendra en cliquant, pas un total hors contexte).
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clubs;
    return clubs.filter((c) =>
      c.name.toLowerCase().includes(q)
      || c.slug.toLowerCase().includes(q)
      || (c.city ?? '').toLowerCase().includes(q)
      || (c.owners[0]?.email ?? '').toLowerCase().includes(q));
  }, [clubs, query]);

  const filtered = useMemo(() => {
    const kept = searched.filter(MATCHES_VIEW[view]);
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...kept].sort((a, b) => sign * compareBy(sort.key, a, b));
  }, [searched, view, sort]);

  const visible = filtered.slice(0, visibleCount);

  // Une nouvelle recherche (ou un changement de vue) repart de la première page — sinon
  // « page 3 » d'une recherche à 4 résultats resterait bloquée sur un état incohérent.
  // La remise à zéro vit dans le GESTE, pas dans un useEffect : synchroniser deux états
  // React l'un sur l'autre via un effet déclenche un rendu en cascade (react-hooks/
  // set-state-in-effect), et c'est bien l'événement qui porte l'intention ici.
  function changeQuery(next: string) { setQuery(next); setVisibleCount(CLUBS_PAGE_SIZE); }
  function changeView(next: View) { setView(next); setVisibleCount(CLUBS_PAGE_SIZE); }

  function toggleSort(key: SortKey) {
    setSort((s) => s.key === key
      ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: SORT_FIRST_DIR[key] });
  }

  async function applyStatus() {
    if (!pending || !token) return;
    const next = pending.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusy(true); setError(null);
    try {
      await api.platformSetClubStatus(pending.id, next, token);
      setPending(null);
      load();
    } catch {
      setError('Échec de la mise à jour du statut. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const cell: React.CSSProperties = {
    padding: '13px 16px', borderBottom: `1px solid ${th.line}`, fontSize: 14, color: th.text, verticalAlign: 'middle',
  };
  const head: React.CSSProperties = { ...cell, color: th.textMute, fontWeight: 700, fontSize: 12.5, textTransform: 'uppercase', letterSpacing: 0.4, padding: '11px 16px' };
  // Chiffres en mono + tabular-nums : les colonnes de comptage s'alignent à la virgule près,
  // c'est ce qui rend la comparaison visuelle possible sur 20 lignes.
  const count: React.CSSProperties = { ...cell, textAlign: 'right' };
  const countNum: React.CSSProperties = { fontFamily: th.fontMono, fontSize: 14.5, color: th.text, fontVariantNumeric: 'tabular-nums' };
  const actionBtn: React.CSSProperties = {
    border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
    borderRadius: 9, padding: '6px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
  };

  // En-tête cliquable : le <th> porte aria-sort (lu par les lecteurs d'écran), le bouton
  // porte le geste. La flèche est décorative — l'état est déjà dans aria-sort.
  function sortHead(key: SortKey, label: string, align: 'left' | 'right') {
    const active = sort.key === key;
    return (
      <th
        style={{ ...head, textAlign: align, padding: 0 }}
        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button type="button" onClick={() => toggleSort(key)} style={{
          width: '100%', border: 'none', background: 'transparent', cursor: 'pointer',
          font: 'inherit', color: active ? th.text : th.textMute, letterSpacing: 'inherit',
          textTransform: 'inherit', padding: '11px 16px',
          display: 'flex', alignItems: 'center', gap: 5,
          justifyContent: align === 'right' ? 'flex-end' : 'flex-start',
        }}>
          {label}
          <span aria-hidden style={{ opacity: active ? 1 : 0.3, fontSize: 10 }}>
            {active && sort.dir === 'asc' ? '▲' : '▼'}
          </span>
        </button>
      </th>
    );
  }

  const views: { key: View; label: string; tint: string }[] = [
    { key: 'all', label: 'Tous', tint: th.accent },
    { key: 'suspended', label: 'Suspendus', tint: th.textMute },
  ];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 16 }}>
        <h1 style={{ fontFamily: th.fontDisplay, fontSize: 28, fontWeight: 700, color: th.text, margin: 0 }}>Clubs</h1>
        <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textFaint }}>{filtered.length}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <input
          value={query}
          onChange={(e) => changeQuery(e.target.value)}
          placeholder="Rechercher un club (nom, alias, ville, gérant)…"
          style={{
            flex: '1 1 280px', maxWidth: 420, padding: '10px 14px',
            borderRadius: 11, border: `1px solid ${th.line}`, background: th.bgElev,
            color: th.text, fontFamily: th.fontUI, fontSize: 14, outline: 'none',
          }}
        />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {views.map((v) => (
            <FacetChip
              key={v.key}
              label={v.label}
              count={searched.filter(MATCHES_VIEW[v.key]).length}
              active={view === v.key}
              onClick={() => changeView(v.key)}
              tint={v.tint}
            />
          ))}
        </div>
      </div>
      {error && (
        <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>
      )}
      <div style={{ background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
        {/* Largeurs explicites : en répartition auto, le tableau étranglait la colonne Club
            (« Rennes / Padel / Breizh » sur 3 lignes) alors que les colonnes de chiffres
            avaient du mou. 1205 = la largeur sous laquelle cette table de 8 colonnes n'est
            plus lisible — en dessous elle défile dans son conteneur, elle ne s'écrase pas. */}
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1205, tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: 230 }} />
            <col style={{ width: 175 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 95 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 230 }} />
          </colgroup>
          <thead><tr>
            {sortHead('name', 'Club', 'left')}
            <th style={{ ...head, textAlign: 'left' }}>Gérant</th>
            {sortHead('created', 'Créé le', 'left')}
            {sortHead('adherents', 'Adhérents', 'right')}
            {sortHead('resources', 'Terrains', 'right')}
            <th style={{ ...head, textAlign: 'left' }}>Statut</th>
            <th style={{ ...head, textAlign: 'right' }}>Actions</th>
          </tr></thead>
          <tbody>
            {visible.map((c) => (
              <tr
                key={c.id}
                onMouseEnter={() => setHovered(c.id)}
                onMouseLeave={() => setHovered((h) => (h === c.id ? null : h))}
                style={{ background: hovered === c.id ? th.surface2 : 'transparent' }}
              >
                <td style={cell}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <Link href={`/superadmin/clubs/${c.id}`} style={{
                      color: th.text, textDecoration: 'none', fontWeight: 700,
                      // Le nom reste sur une ligne (quitte à être coupé) : c'est le repère de
                      // lecture de la ligne. Le slug/ville en dessous, lui, peut passer à la ligne.
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                    }} title={c.name}>
                      {c.name}
                    </Link>
                    <span style={{ color: th.textFaint, fontSize: 12.5 }}>{c.slug}{c.city ? ` · ${c.city}` : ''}</span>
                    {c.aliases.length > 0 && (
                      <span style={{ color: th.textFaint, fontSize: 11.5 }}>Alias : {c.aliases.join(', ')}</span>
                    )}
                  </div>
                </td>
                <td style={cell}>
                  {c.owners[0] ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontWeight: 600 }}>{playerLabel(c.owners[0])}</span>
                      <span style={{ color: th.textFaint, fontSize: 12.5 }}>{c.owners[0].email}</span>
                      {c.owners.length > 1 && (
                        <span style={{ color: th.textFaint, fontSize: 11.5 }}>+{c.owners.length - 1} autre{c.owners.length > 2 ? 's' : ''}</span>
                      )}
                    </div>
                  ) : <span style={{ color: th.textFaint }}>—</span>}
                </td>
                <td style={{ ...cell, whiteSpace: 'nowrap', color: th.textMute, fontSize: 13 }}>
                  {formatDate(c.createdAt)}
                </td>
                <td style={count}><span style={countNum}>{c.counts.adherents}</span></td>
                <td style={count}><span style={countNum}>{c.counts.resources}</span></td>
                <td style={cell}>
                  <Chip color={c.status === 'ACTIVE' ? th.accent : th.textFaint}>
                    {c.status === 'ACTIVE' ? 'Actif' : 'Suspendu'}
                  </Chip>
                </td>
                <td style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button onClick={() => setSlugTarget(c)} style={actionBtn}>
                      Changer l&apos;alias
                    </button>
                    <button onClick={() => setPending(c)} style={c.status === 'ACTIVE'
                      ? { ...actionBtn, borderColor: th.danger, color: th.danger }
                      : actionBtn}>
                      {c.status === 'ACTIVE' ? 'Suspendre' : 'Réactiver'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} style={{ ...cell, borderBottom: 'none', textAlign: 'center', padding: '40px 16px', color: loadError ? th.danger : th.textMute }}>
                  {loadError
                    ? loadError
                    : clubs.length === 0
                      ? 'Aucun club sur la plateforme pour le moment.'
                      : view !== 'all'
                        ? 'Aucun club dans cette vue.'
                        : 'Aucun club ne correspond à cette recherche.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
      {filtered.length > visibleCount && (
        <button type="button" onClick={() => setVisibleCount((v) => v + CLUBS_PAGE_SIZE)} style={{
          marginTop: 12, width: '100%', padding: '10px 0', borderRadius: 10,
          border: `1px solid ${th.line}`, background: th.bgElev, color: th.text, cursor: 'pointer',
          fontFamily: th.fontUI, fontWeight: 600,
        }}>Charger plus</button>
      )}

      {pending && (
        <ConfirmDialog
          title={pending.status === 'ACTIVE' ? `Suspendre ${pending.name} ?` : `Réactiver ${pending.name} ?`}
          message={pending.status === 'ACTIVE'
            ? "Le club disparaîtra de l'annuaire public et sa page ne sera plus accessible."
            : "Le club redeviendra visible dans l'annuaire et sa page sera de nouveau accessible."}
          confirmLabel={pending.status === 'ACTIVE' ? 'Suspendre' : 'Réactiver'}
          busy={busy}
          error={error}
          onConfirm={applyStatus}
          onCancel={() => setPending(null)}
        />
      )}

      {slugTarget && (
        <ChangeSlugDialog
          club={slugTarget}
          onDone={() => { setSlugTarget(null); load(); }}
          onCancel={() => setSlugTarget(null)}
        />
      )}
    </div>
  );
}
