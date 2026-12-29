'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { LIVE, figure, heading, liveInk, meta, notionInk, sheet, signatureMark } from '@/lib/tournament/tournamentTheme';
import { CONTROLS_GUTTER } from '@/components/tournament/ChromelessControls';

/** Les étapes du parcours, dans l'ordre où le J/A les traverse. */
export type DrawStep = 'reglages' | 'binomes' | 'tirage' | 'convocations' | 'jourj' | 'resultats';

export interface StepDef {
  key: DrawStep;
  label: string;
  /** Franchie : on peut y revenir. */
  done?: boolean;
  /** Pas encore atteignable — le tableau n'est pas lancé, par exemple. */
  locked?: boolean;
}

/**
 * Un tableau en arbre a autant de colonnes que de tours : chaque pixel de largeur en plus est un
 * nom de binôme qui cesse d'être tronqué. ⚠️ Ce n'est qu'un PLAFOND — depuis le 2026-09-21
 * l'arbre se cale à sa largeur naturelle au lieu de s'étirer dedans.
 * ⚠️ **TOUTES les étapes prennent cette largeur** (2026-09-23) : les formulaires avaient leur
 * colonne de 1100 px, donc en-tête, onglets et contenu sautaient à chaque passage au Jour J.
 */
export const BOARD_W = 1760;

/**
 * **La coquille du cockpit J/A : une feuille, pas un tableau de bord.**
 *
 * Elle portait un bandeau en dégradé bleu→vert, une suréminence en capitales, cinq pastilles et
 * un fil d'étapes numéroté « 01 · 02 · 03 ». Tout ça avant la moindre information utile, et sur
 * l'écran qu'un juge-arbitre garde ouvert huit heures. Il reste le nom du tournoi, ce qu'il est,
 * où on en est, et les cinq étapes.
 *
 * ⚠️ **LE FILET SOUS L'EN-TÊTE EST LA JAUGE D'AVANCEMENT** : sa portion encrée est la part des
 * matchs joués. C'est la même idée que les coudes encrés du tableau — l'encre dit jusqu'où le
 * tournoi est allé — appliquée une seconde fois, au même endroit qu'un trait qu'il fallait de
 * toute façon dessiner. Une barre de progression en plus aurait été un objet de plus.
 *
 * ⚠️ Le ✕ de fermeture est porté par la PAGE hôte, pas par la coquille — les trois routes
 * `…/tableaux` sont en chrome minimal (`isChromelessRoute`, `lib/tournament/markTable.ts`), donc sans
 * `ClubNav` ni pied de page ; c'est la page qui sait vers où sortir.
 *
 * ⚠️ Le fil d'étapes n'invente aucune navigation : une étape `locked` n'est pas un bouton.
 * Griser un bouton qu'on peut quand même viser au clavier serait pire que ne pas le rendre
 * cliquable du tout.
 */
export function DrawShell({
  kickerText, title, facts, steps, active, onStep, error, progress, liveCount, stepsAside, children,
}: {
  /**
   * Un contrôle posé au bout de la ligne des étapes (la bascule Arbre / Liste du Jour J).
   * ⚠️ Il vit LÀ plutôt qu'en tête du tableau : une rangée à lui seul coûtait une ligne
   * entière de hauteur au-dessus de l'arbre, pour deux mots.
   */
  stepsAside?: ReactNode;
  /** Ce qu'est ce tournoi : « P25 · Messieurs ». Posé SOUS le nom, en texte courant. */
  kickerText: string;
  title: string;
  /**
   * Les faits que l'étape courante ne porte pas elle-même. Volontairement peu nombreux.
   * ⚠️ Des CHAÎNES, pas des nœuds : ils sont assemblés en une seule phrase pour que le repli
   * se fasse comme du texte (voir le rendu ci-dessous).
   */
  facts: string[];
  steps: StepDef[];
  active: DrawStep;
  onStep: (s: DrawStep) => void;
  error: string | null;
  /** Part de matchs joués, 0→1. Encre le filet de l'en-tête. `null` = tableau pas encore lancé. */
  progress: number | null;
  /** Matchs sur le court à cet instant. Le seul endroit coloré de l'en-tête. */
  liveCount: number;
  children: ReactNode;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const activeRef = useRef<HTMLElement | null>(null);

  /**
   * Le fil défile sur l'étape courante. ⚠️ Sur téléphone il ne tient pas en entier : à 390 px,
   * « Jour J » s'arrête pile au bord et « Résultats » est hors champ, sans le moindre indice
   * qu'il existe — une étape qu'on ne peut pas deviner est une étape qui n'existe pas.
   *
   * ⚠️ Appel OPTIONNEL (`?.(`) : jsdom n'implémente pas `scrollIntoView`, et sans ça toute suite
   * qui monte le cockpit tombe. Même convention que `PlayerPicker`.
   */
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [active]);

  return (
    <div style={{ minHeight: '100vh', ...sheet(th), display: 'flex', flexDirection: 'column' }}>
      <style>{SHEET_CSS(th.accent, th.surface2)}</style>

      <header style={{ position: 'sticky', top: 0, zIndex: 40, background: th.surface }}>
        {/* ⚠️ `paddingRight` réserve la place des contrôles flottants de la page hôte. Ils sont
            DEUX depuis le 2026-09-22 (jour/nuit + fermer) : la valeur vient de chez eux, sinon
            elle dérive au prochain bouton et le nom du tournoi passe dessous. */}
        <div style={{ maxWidth: BOARD_W, margin: '0 auto', padding: '16px 16px 0', paddingRight: CONTROLS_GUTTER }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
            <h1 style={heading(th, 'sheet')}>{title}</h1>
            {liveCount > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...figure(th, 13), color: liveInk(th.mode) }}>
                <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: LIVE }} />
                {liveCount} sur le court
              </span>
            )}
          </div>
          {/* ⚠️ **UNE SEULE chaîne de texte, pas des éléments côte à côte.** En `flex-wrap`,
              chaque fait portait son propre point médian : au repli, une ligne pouvait donc
              COMMENCER par « · » (vu sur téléphone, trois lignes sur trois), et l'espacement
              du `gap` s'ajoutait à celui du point. Une phrase se replie comme une phrase.
              ⚠️ L'espace avant le séparateur est INSÉCABLE : sans lui, le point médian reste
              libre de passer à la ligne tout seul — exactement le défaut qu'on répare. */}
          <p style={{ ...meta(th, 13.5), margin: '3px 0 0', lineHeight: 1.5 }}>
            {[kickerText, ...facts].join(' · ')}
          </p>
        </div>

        {/* Le filet-jauge. Il sépare l'en-tête des étapes ET dit où en est le tournoi. */}
        <div style={{ maxWidth: BOARD_W, margin: '12px auto 0', padding: '0 16px' }}>
          <div aria-hidden="true" style={{ height: 2, background: th.line, position: 'relative' }}>
            {progress != null && progress > 0 && (
              <div style={{
                position: 'absolute', inset: '0 auto 0 0', width: `${Math.min(100, progress * 100)}%`,
                // ⚠️ La signature, pas l'encre du thème : c'est la seule marque de couleur de
                // l'en-tête, et une jauge en encre pure ne se distingue pas du filet qu'elle
                // remplit. `signatureMark` et non `notionInk` — voir son commentaire.
                background: signatureMark(th.mode, tints.signature), transition: 'width .3s ease',
              }} />
            )}
          </div>
        </div>

        <div style={{
          maxWidth: BOARD_W, margin: '0 auto', padding: '0 16px',
          display: 'flex', alignItems: 'center', gap: 12, borderBottom: `1px solid ${th.line}`,
        }}>
        <nav aria-label="Étapes du tournoi" style={{
          flex: 1, minWidth: 0, display: 'flex', gap: 2, overflowX: 'auto',
        }}>
          {steps.map((s) => {
            const current = s.key === active;
            const style = {
              display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' as const,
              border: 'none', background: 'transparent', padding: '11px 13px 10px',
              fontFamily: th.fontUI, fontSize: 14, fontWeight: current ? 650 : 500,
              // Trois états, sans couleur : l'étape franchie reste pleinement lisible (on l'a
              // faite), celle qui n'est pas encore atteignable s'efface (elle annonce la suite).
              color: current ? th.text : s.locked ? th.textFaint : th.textMute,
              // ⚠️ Le souligné porte la couleur, le LIBELLÉ non : à 14 px, une teinte assombrie
              // pour rester lisible ne se lit plus comme une couleur — elle passe pour du gris
              // foncé. Le trait, lui, est un aplat : c'est là que la couleur se voit.
              boxShadow: current ? `inset 0 -2px 0 0 ${signatureMark(th.mode, tints.signature)}` : 'none',
              WebkitTapHighlightColor: 'transparent',
            };
            // Ref de rappel plutôt qu'un objet : l'étape active est tantôt un `<span>`, tantôt un
            // `<button>`, et une seule ref typée couvre les deux sans cast.
            const markActive = current ? (el: HTMLElement | null) => { activeRef.current = el; } : undefined;
            if (s.locked) {
              return <span key={s.key} ref={markActive} style={style}>{s.label}</span>;
            }
            return (
              <button key={s.key} type="button" onClick={() => onStep(s.key)}
                ref={markActive} className="pl-sheet-step"
                aria-current={current ? 'step' : undefined}
                style={{ ...style, cursor: 'pointer' }}>
                {s.label}
              </button>
            );
          })}
        </nav>
        {stepsAside && <div style={{ flexShrink: 0 }}>{stepsAside}</div>}
        </div>
      </header>

      <main style={{
        flex: 1, width: '100%', margin: '0 auto', padding: '18px 16px 90px',
        maxWidth: BOARD_W,
      }}>
        {error && <DrawAlert>{error}</DrawAlert>}
        {children}
      </main>
    </div>
  );
}

/** Les styles partagés de la feuille — survol et focus, posés une fois pour ne pas re-rendre. */
export function SHEET_CSS(accent: string, hover: string): string {
  return `.pl-sheet-tap{transition:background .14s ease}
.pl-sheet-tap:hover{background:${hover}}
.pl-sheet-tap:focus-visible,.pl-sheet-step:focus-visible{outline:2px solid ${accent};outline-offset:-2px;border-radius:4px}
.pl-sheet-step:hover{color:inherit;background:${hover}}
@media (prefers-reduced-motion: reduce){.pl-sheet-tap{transition:none}}`;
}

/** Bandeau d'alerte — même traitement partout dans le cockpit (erreur, composition périmée). */
export function DrawAlert({ children }: { children: ReactNode }) {
  const { th } = useTheme();
  return (
    <div role="alert" style={{
      fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text,
      // Un bandeau d'alerte garde son aplat : c'est la seule chose de l'écran qui doive
      // interrompre la lecture. Il porte donc le corail du produit, comme partout ailleurs.
      background: th.mode === 'floodlit' ? `${ACCENTS.coral}22` : `${ACCENTS.coral}33`,
      boxShadow: `inset 3px 0 0 0 ${ACCENTS.coral}`,
      padding: '10px 14px', marginBottom: 14,
    }}>{children}</div>
  );
}

/**
 * **Un bloc de la feuille : un titre, un corps, un filet au-dessus.**
 *
 * Il portait un fond de carte, une ombre, un liseré de couleur en bord haut et un titre en
 * capitales tracées. Cinq de ces cartes empilées sur un fond gris, c'était l'écran « tableau de
 * bord générique » que la refonte du 2026-09-21 a défait : sur un tournoi de quatre paires, un
 * panneau teinté occupait toute la largeur pour deux lignes de contenu.
 *
 * ⚠️ **`tint` ne peint plus le bloc** — il ne reste que sur le TITRE, et seulement pour « en ce
 * moment ». Le lavis de fond et le liseré sont partis avec les cartes.
 */
export function DrawPanel({ title, children, tint, right }: {
  title: ReactNode; children: ReactNode; tint?: string;
  /** Gestes qui appartiennent à ce bloc — alignés sur son titre, jamais flottants au-dessus. */
  right?: ReactNode;
}) {
  const { th } = useTheme();
  return (
    <section style={{ marginBottom: 22 }}>
      <div style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12,
        flexWrap: 'wrap', marginBottom: 10,
      }}>
        <h2 style={{ ...heading(th, 'section'), ...(tint ? { color: notionTitleInk(th.mode, tint) } : null) }}>
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

/**
 * L'encre d'un titre de bloc qui porte une notion.
 *
 * ⚠️ **Toujours `notionInk`, jamais la teinte brute.** Il rendait la teinte telle quelle pour
 * tout ce qui n'était pas « en cours » — sans conséquence tant qu'une seule notion s'en servait,
 * faux dès la deuxième : `ready` (`#5b4bd6`) tient 5,3:1 sur un fond clair et tombe sous le
 * seuil sur un fond de nuit. `notionInk` assombrit le jour et ÉCLAIRCIT la nuit, et c'est lui
 * que la garde de contraste mesure sur les huit fonds.
 */
function notionTitleInk(mode: 'daylight' | 'floodlit', tint: string): string {
  return notionInk(mode, tint);
}

/**
 * ⚠️ `HeroChip` a été SUPPRIMÉ. Les faits de l'en-tête étaient cinq pastilles translucides
 * posées sur un dégradé — cinq objets pour cinq mots. Ils passent désormais par la prop `facts`
 * de `DrawShell`, qui les assemble en une seule phrase : on lit une ligne, on ne compte plus
 * des jetons, et le repli se comporte comme du texte.
 */
