'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { NAV_TINTS, tintInk } from '@/lib/theme/theme';
import { AccordionItem } from '@/components/content/AccordionItem';
import { Icon } from '@/components/ui/Icon';

export interface HelpBrowserEntry {
  id: string;
  category: string;
  question: string;
  answer: string;
}

/** Recherche insensible aux accents et à la casse. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Au-delà de ce nombre de réponses REÇUES (après filtre de rôle, avant recherche), les
 *  rubriques se replient par défaut — en dessous, tout reste déplié comme avant. Le seuil
 *  se lit sur `entries.length` (ce que le composant reçoit), pas sur `total` : « Tout voir »
 *  (94) se replie, un filtre de rôle qui ne garde que 7 réponses reste déplié. */
const COLLAPSE_THRESHOLD = 25;

/**
 * Teintes de repérage des rubriques, prises DANS L'ORDRE de `categories` — jamais d'un
 * hachage du libellé (deux rubriques voisines tomberaient sur la même couleur) ni d'un
 * réglage par surface (les rubriques de la FAQ d'un club sont écrites par le club).
 * Une rubrique garde donc sa teinte quand un filtre externe réduit la liste : HelpCenter
 * filtre par rôle sans réordonner HELP_CATEGORIES.
 *
 * Les 5 teintes de NAV_TINTS sont celles des sections de la barre admin, et l'ordre les
 * place sur la rubrique dont elles sont la section (Planning, Membres, Tournois…) : les
 * deux listes de titres colorés se lisent alors comme un même produit. Ce n'est PAS une
 * promesse tenable partout (« Caisse, offres » vit à cheval sur deux sections).
 *
 * ⚠️ La teinte repère une rubrique DANS SA LISTE, elle ne code pas un sujet : /admin/support
 * empile deux corpus (l'aide du club, puis celle de ses joueurs) et « Cours & coachs », qui
 * existe dans les deux, y porte deux couleurs. Assumé — l'alternative (teinte hachée depuis
 * le libellé) poserait deux rubriques voisines de la même couleur, ce qui casse le repérage
 * pour de bon là où celui-ci ne le gêne qu'entre deux blocs distants.
 * ⚠️ Toute teinte ajoutée doit passer `__tests__/helpTints.test.ts` (4,5:1 dans les 2 modes).
 */
export const HELP_TINTS = [
  '#e07a5f',               // terracotta   — « Démarrer & rôles »
  NAV_TINTS.quotidien,     // bleu         — « Planning & réservations »
  NAV_TINTS.finances,      // vert         — « Caisse, offres & abonnements »
  NAV_TINTS.communaute,    // turquoise    — « Membres & communauté »
  NAV_TINTS.jeu,           // or           — « Tournois & juge-arbitrage »
  '#c96fa8',               // magenta      — « Events & animations »
  '#8fb040',               // olive        — « Cours & coachs »
  '#3fa9c9',               // cyan         — « Page club & communication »
  NAV_TINTS.configuration, // violet       — « Réglages, légal & facturation »
] as const;

/**
 * Rendu commun d'un navigateur d'aide : recherche (sans accents), groupement par
 * rubrique — repliée au-delà de COLLAPSE_THRESHOLD réponses reçues —, compteur,
 * accordéon, ancres #id. Aucune notion de rôle — c'est ce qui lui permet de servir
 * aussi bien /aide (aide joueur, pas de rôles) que HelpCenter (aide back-office, qui
 * ajoute pastilles de rôle et liens profonds par-dessus).
 */
export function HelpBrowser({
  entries, categories, badgeOf, footerOf, showCount = false, total, emptyMessage,
}: {
  entries: HelpBrowserEntry[];
  categories: readonly string[];
  badgeOf?: (entry: HelpBrowserEntry) => string | undefined;
  footerOf?: (entry: HelpBrowserEntry) => React.ReactNode;
  /** Affiche le compteur même sans recherche active (ex. un filtre externe est posé). */
  showCount?: boolean;
  /** Dénominateur du compteur — le corpus total avant tout filtre. Défaut : entries.length. */
  total?: number;
  emptyMessage?: string;
}) {
  const { th } = useTheme();
  const [query, setQuery] = useState('');
  const [anchor, setAnchor] = useState<string | null>(null);
  const [openCats, setOpenCats] = useState<Set<string>>(() => new Set());

  // Ouverture par ancre (#id) : un email de support peut pointer une réponse précise —
  // sa rubrique doit s'ouvrir avec elle, sinon le lien profond mène à une rubrique fermée.
  useEffect(() => {
    const id = window.location.hash.replace('#', '');
    if (!id) return;
    setAnchor(id);
    const cat = entries.find((e) => e.id === id)?.category;
    if (cat) setOpenCats((prev) => new Set(prev).add(cat));
    // L'item n'est monté qu'au commit suivant : on défile après le rendu.
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'center' }), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searching = query.trim().length > 0;
  const shown = useMemo(() => {
    if (!searching) return entries;
    const q = fold(query.trim());
    return entries.filter((e) => fold(e.question).includes(q) || fold(e.answer).includes(q));
  }, [entries, query, searching]);

  // Une recherche APLATIT les rubriques : on cherche une réponse, pas un rayon.
  const groups = useMemo(() => {
    if (searching) return [{ cat: null as string | null, items: shown }];
    return categories
      .map((cat) => ({ cat: cat as string | null, items: shown.filter((e) => e.category === cat) }))
      .filter((g) => g.items.length > 0);
  }, [shown, searching, categories]);

  // Plusieurs rubriques peuvent rester ouvertes ensemble : un accordéon exclusif
  // referait glisser la page sous le doigt en refermant celle du dessus.
  const collapsible = entries.length > COLLAPSE_THRESHOLD;
  const toggleCat = (cat: string) => setOpenCats((prev) => {
    const next = new Set(prev);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    return next;
  });

  const displayCount = searching || showCount;

  const tintOf = (cat: string) => {
    const i = categories.indexOf(cat);
    return HELP_TINTS[(i < 0 ? 0 : i) % HELP_TINTS.length];
  };
  // Titre teinté : assombri en mode clair (lisible), couleur d'origine en sombre — même
  // traitement que les titres de section de la barre admin.
  const inkOfTint = (tint: string) => tintInk(th.mode, tint);
  // Bandeau de la rubrique : c'est LA navigation de la page (9 rubriques repliées), il doit
  // se voir tapable. Le lavis reste le même ouvert ou fermé — le chevron dit déjà l'état.
  const rubricRow = (tint: string): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 9, width: '100%', boxSizing: 'border-box',
    padding: '7px 11px', borderRadius: 11,
    background: `${tint}${th.mode === 'floodlit' ? '1c' : '16'}`,
    fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, letterSpacing: 0.5,
    textTransform: 'uppercase', color: inkOfTint(tint),
  });

  /** Point + libellé, communs aux deux variantes de titre de rubrique. Le compteur n'a de
   *  sens que sur la variante repliable : déplié, ce qu'il annonce est juste en dessous. */
  const rubricLabel = (cat: string, tint: string, count?: number) => (
    <>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: tint, flexShrink: 0 }} />
      <span style={{ flex: 1 }}>{cat}</span>
      {count !== undefined && (
        <span style={{
          flexShrink: 0, borderRadius: 999, padding: '1px 8px', background: `${tint}2e`,
          fontVariantNumeric: 'tabular-nums',
        }}>{count}</span>
      )}
    </>
  );

  const input: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
    border: `1px solid ${th.line}`, background: th.bg, color: th.text, fontFamily: th.fontUI, fontSize: 14.5,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <input
          aria-label="Rechercher dans l’aide"
          placeholder="Rechercher une réponse…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ ...input, maxWidth: 420 }}
        />
        {displayCount && (
          <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint }}>
            {shown.length} {shown.length > 1 ? 'réponses' : 'réponse'} sur {total ?? entries.length}
          </span>
        )}
      </div>

      {shown.length === 0 ? (
        <p style={{ fontFamily: th.fontUI, fontSize: 14.5, color: th.textMute }}>
          {emptyMessage ?? 'Aucune réponse ne correspond.'}
        </p>
      ) : (
        groups.map((g) => {
          const open = !collapsible || !g.cat || openCats.has(g.cat);
          const tint = g.cat ? tintOf(g.cat) : th.accent;
          return (
            <section key={g.cat ?? 'resultats'} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {g.cat && (
                collapsible ? (
                  <h3 style={{ margin: '10px 0 2px' }}>
                    <button
                      type="button"
                      onClick={() => toggleCat(g.cat!)}
                      aria-expanded={open}
                      style={{ ...rubricRow(tint), border: 'none', cursor: 'pointer', textAlign: 'left' }}
                    >
                      <span aria-hidden style={{ flexShrink: 0, display: 'flex', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                        <Icon name="chevR" size={14} color={inkOfTint(tint)} />
                      </span>
                      {rubricLabel(g.cat, tint, g.items.length)}
                    </button>
                  </h3>
                ) : (
                  <h3 style={{ ...rubricRow(tint), margin: '10px 0 2px' }}>
                    {rubricLabel(g.cat, tint)}
                  </h3>
                )
              )}
              {open && g.items.map((e) => (
                <AccordionItem
                  key={e.id}
                  id={e.id}
                  question={e.question}
                  answer={e.answer}
                  badge={badgeOf?.(e)}
                  defaultOpen={anchor === e.id}
                  footer={footerOf?.(e)}
                  tint={g.cat ? tint : undefined}
                />
              ))}
            </section>
          );
        })
      )}
    </div>
  );
}
