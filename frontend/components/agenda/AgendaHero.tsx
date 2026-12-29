'use client';
import { createContext, useContext } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';
import { deadlineCountdown } from '@/lib/tournament/tournament';

// Dégradé « brume bleue » : hero clair, pastel, texte encre — remplace
// l'ancien dégradé sombre bleu Palova → bleu nuit (jugé trop lourd).
/** Dégradé signature des heros (fiches tournoi/event, club-house). */
export const HERO_GRADIENT = `linear-gradient(115deg, #e3edf9, #c8daf0)`;

/** Encre fixe pour le texte sur HERO_GRADIENT (le dégradé est clair dans les 2 thèmes,
 *  donc le texte NE doit PAS suivre th.text qui vire au clair en thème sombre). */
export const HERO_INK = '#181510';
export const HERO_INK_MUTED = 'rgba(24,21,14,0.65)';

/**
 * **Toutes les encres d'un hero, prises ENSEMBLE.**
 *
 * Le hero écrivait ses neuf couleurs en dur, ce qui allait tant que son fond l'était aussi. La
 * section tournoi ayant gagné un papier de NUIT le 2026-09-22, il lui faut les encres qui vont
 * avec — et la règle qui tenait la version claire tient toujours : **si le fond est fixe,
 * l'encre doit être fixe aussi, et les deux se choisissent ensemble.**
 *
 * ⚠️ **`HERO_PAPER` est le défaut, et il reprend EXACTEMENT les valeurs d'avant.** L'agenda, les
 * events, le club-house et les trois aperçus d'admin ne passent rien : ils rendent au pixel près
 * ce qu'ils rendaient. C'est ce qui rend ce changement sûr.
 */
export interface HeroPaper {
  ink: string;
  inkMuted: string;
  /** Le petit libellé en capitales. ⚠️ Plus soutenu qu'`inkMuted` : à 11 px et en capitales, 0,65 se lit mal. */
  label: string;
  /** Fond d'une pastille ordinaire. */
  pill: string;
  /** Fond d'une pastille « forte » (la catégorie), et son encre — elle s'inverse. */
  pillStrong: string;
  pillStrongInk: string;
  /** Piste creuse de la jauge, et son liseré. */
  track: string;
  trackEdge: string;
  /** Le filet au-dessus de la bande de faits. */
  rule: string;
}

/**
 * Le hero clair d'origine — valeurs inchangées, c'est le défaut de tout le monde.
 *
 * ⚠️ **Les chaînes sont RECOPIÉES, jamais dérivées de `HERO_INK`.** Piège mesuré : `HERO_INK`
 * vaut `#181510`, soit (24, 21, **16**), alors que tous les `rgba` voisins sont écrits
 * (24, 21, **14**). Un point d'écart sur le bleu, invisible à l'œil — mais dériver les alphas de
 * l'encre ne reproduirait pas les mêmes chaînes CSS, et la promesse « pas un pixel » tomberait.
 */
export const HERO_PAPER: HeroPaper = {
  ink: HERO_INK,
  inkMuted: HERO_INK_MUTED,
  label: 'rgba(24,21,14,0.74)',
  pill: 'rgba(24,21,14,0.06)',
  pillStrong: '#fff',
  pillStrongInk: HERO_INK,
  track: 'rgba(24,21,14,0.14)',
  trackEdge: 'rgba(24,21,14,0.22)',
  rule: 'rgba(24,21,14,0.16)',
};

/**
 * ⚠️ **Un contexte plutôt qu'une prop de plus sur `HeroPill`** : la pastille est exportée et
 * montée ailleurs (`OpeningCountdown`), et lui ajouter une prop obligatoire l'aurait cassé. Le
 * défaut du contexte EST le hero clair, donc tout appelant qui ne fournit rien est inchangé.
 */
const HeroPaperContext = createContext<HeroPaper>(HERO_PAPER);

// Briques partagées par les fiches tournoi et event (et leurs heros).

// Pastille sur fond dégradé : couleurs fixes (le composant Chip lit le thème
// et deviendrait illisible en mode clair sur le dégradé). `urgent` = fond coral.
export function HeroPill({ children, strong, urgent }: { children: React.ReactNode; strong?: boolean; urgent?: boolean }) {
  const { th } = useTheme();
  const p = useContext(HeroPaperContext);
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: th.fontUI, fontWeight: 700,
      fontSize: 13, letterSpacing: 0.3, padding: '5px 11px', borderRadius: 999, whiteSpace: 'nowrap',
      background: urgent ? ACCENTS.coral : strong ? p.pillStrong : p.pill,
      color: urgent ? '#fff' : strong ? p.pillStrongInk : p.ink,
    }}>
      {children}
    </span>
  );
}

export interface AgendaHeroProps {
  pills: { label: string; strong?: boolean }[];
  title: string;
  subtitle: string;
  deadline: string;            // ISO — clôture des inscriptions (compte à rebours)
  now: Date | null;            // null avant le mount (hydration-safe)
  ratio: number | null;        // remplissage 0..1, null = pas de jauge
  counter: string;             // « 7/12 binômes » / « 9/16 inscrits »
  places: { text: string; urgent: boolean } | null;  // null = badge masqué
  meta?: MetaCard[];           // bande de faits intégrée en pied de hero (remplace MetaCardsRow)
  /**
   * Dégradé de fond. Défaut : la brume bleue de l'agenda. Le TOURNOI passe le sien — il porte
   * sa propre identité depuis le 2026-09-20, les events gardent celle de l'agenda.
   * ⚠️ Il doit rester CLAIR dans les deux modes : l'encre posée dessus est fixe et sombre.
   */
  gradient?: string;
  /** Couleur de la jauge de remplissage — suit le dégradé quand la section a sa palette. */
  fill?: string;
  /**
   * Les encres posées sur ce dégradé. Défaut : `HERO_PAPER`, c'est-à-dire exactement ce qui
   * était écrit en dur avant le 2026-09-22 — un appelant qui ne passe rien est inchangé.
   * ⚠️ **Se fournit avec `gradient`, jamais sans** : les deux forment une paire.
   */
  paper?: HeroPaper;
}

/** Le countdown brut (« Plus que 6 h », « J-24 ») ne dit pas avant QUOI —
 *  dans le hero on explicite : « Clôture dans 6 h » / « Clôture J-24 ». */
function heroCountdownLabel(text: string): string {
  return text.startsWith('J-') ? `Clôture ${text}` : text.replace(/^Plus que\b/, 'Clôture dans');
}

// Hero immersif : dégradé « brume bleue » clair (texte encre), compte à
// rebours, jauge de remplissage animée, places restantes — l'urgence est
// portée par les touches coral, pas par le fond. `now` null au premier
// rendu : pas de countdown, jauge à 0 — le remplissage s'anime au mount via
// la transition CSS. `meta` intègre les faits (horaire, clôture, prix…) en
// pied de hero, derrière un filet — un seul bloc au lieu de deux.
export function AgendaHero({ pills, title, subtitle, deadline, now, ratio, counter, places, meta, gradient, fill, paper }: AgendaHeroProps) {
  const { th } = useTheme();
  const countdown = now ? deadlineCountdown(deadline, now) : null;
  const p = paper ?? HERO_PAPER;

  return (
    <HeroPaperContext.Provider value={p}>
    <div style={{ padding: '12px 20px 0' }}>
      <div data-testid="agenda-hero" style={{ background: gradient ?? HERO_GRADIENT, borderRadius: 18, padding: '20px 22px 18px', color: p.ink }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {pills.map((pill) => <HeroPill key={pill.label} strong={pill.strong}>{pill.label}</HeroPill>)}
          <span style={{ flex: 1 }} />
          {countdown && <HeroPill urgent={countdown.urgent}><Icon name="clock" size={13} color={countdown.urgent ? '#fff' : p.ink} />{heroCountdownLabel(countdown.text)}</HeroPill>}
        </div>
        <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 30, letterSpacing: -0.6, marginTop: 10, lineHeight: 1.1 }}>{title}</div>
        <div style={{ fontFamily: th.fontUI, fontSize: 14.5, opacity: 0.72, marginTop: 4 }}>{subtitle}</div>

        <div style={{ marginTop: 14 }}>
          {ratio != null && (
            <div style={{ height: 6, borderRadius: 999, background: p.track, boxShadow: `inset 0 0 0 1px ${p.trackEdge}`, overflow: 'hidden' }}>
              <div data-testid="hero-fill" style={{ height: '100%', borderRadius: 999, background: fill ?? ACCENTS.blue, width: now ? `${Math.round(ratio * 100)}%` : 0, transition: 'width .8s ease' }} />
            </div>
          )}
          {/* Compteur et places restantes fusionnés sur une seule ligne (fini le badge à droite). */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: ratio != null ? 8 : 0, flexWrap: 'wrap' }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>{counter}</span>
            {places && (
              <>
                <span aria-hidden="true" style={{ opacity: 0.45 }}>·</span>
                <span style={{
                  fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700,
                  ...(places.urgent ? { color: ACCENTS.coral } : { opacity: 0.7 }),
                }}>{places.text}</span>
              </>
            )}
          </div>
        </div>

        {meta && meta.length > 0 && (
          <div style={{ marginTop: 13, paddingTop: 12, borderTop: `1px solid ${p.rule}`, display: 'flex', flexWrap: 'wrap', columnGap: 22, rowGap: 8 }}>
            {meta.map((m) => (
              // Une tuile porteuse de coordonnées prend TOUTE la largeur et autorise le retour
              // à la ligne : sur 390 px, serrée entre ses voisines, elle coupait le numéro en
              // « 06 12 / 34 56 / 78 ». Avec sa propre ligne, la césure tombe entre les moyens
              // et non au milieu de l'un d'eux.
              <span key={m.label} style={{
                display: 'inline-flex', alignItems: 'baseline', gap: 6,
                // ⚠️ **Jamais `nowrap` sur la tuile entière** : mesuré à 390 px, « HORAIRE
                // dim. 27 sept. 20h30 → lun. 28 sept. 20h30 » fait 374 px dans un hero qui en
                // offre 306 — l'heure de fin était purement et simplement COUPÉE, sans le
                // moindre débordement de page pour le signaler. La valeur se replie donc à
                // l'espace ; c'est le LIBELLÉ qui reste insécable, pour qu'il ne se détache
                // jamais de ce qu'il nomme.
                whiteSpace: 'normal', flexWrap: 'wrap', maxWidth: '100%',
                ...(m.links?.length ? { flexBasis: '100%' } : {}),
              }}>
                <Icon name={m.icon} size={14} color={p.inkMuted} style={{ alignSelf: 'center', flexShrink: 0 }} />
                {/* Libellé en petites capitales : encre plus soutenue que HERO_INK_MUTED —
                    à cette taille et en capitales, 0,65 d'opacité se lisait mal. */}
                <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: p.label, whiteSpace: 'nowrap' }}>{m.label}</span>
                <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: p.ink }}>{m.value}</span>
                {m.action && (
                  <button type="button" onClick={m.action.onClick}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: p.ink, textDecoration: 'underline', textUnderlineOffset: 2 }}>
                    {m.action.label}
                  </button>
                )}
                {m.links?.map((l) => (
                  <a key={l.href} href={l.href}
                    style={{
                      fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: p.ink,
                      textDecoration: 'underline', textUnderlineOffset: 2, maxWidth: '100%',
                      ...(l.nowrap ? { whiteSpace: 'nowrap' } : { overflowWrap: 'anywhere' }),
                    }}>
                    {l.label}
                  </a>
                ))}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
    </HeroPaperContext.Provider>
  );
}

export interface MetaCard {
  icon: IconName;
  label: string;
  value: string;
  action?: { label: string; onClick: () => void };   // petit bouton après la valeur (bande méta du hero seulement)
  // Coordonnées cliquables (tel:/mailto:), cumulables entre elles et avec l'action.
  // `nowrap` : coordonnée qu'il vaut mieux laisser déborder que couper (un numéro de téléphone).
  links?: { href: string; label: string; nowrap?: boolean }[];
}

// Rangée de cartes méta icônées sous le hero (début, clôture, prix, juge-arbitre…).
// Jusqu'à 3 cartes : tiers égaux sans scroll horizontal — sur mobile ~110 px par
// carte (les valeurs — formats courts — wrappent sur 2-3 lignes), sur desktop
// ~255 px. Au-delà, `.agenda-meta-row` (globals.css) les passe à 2 par ligne
// sous 700 px : à 4 de front il ne resterait ~75 px par carte et les libellés
// déborderaient sous la carte voisine. La classe n'est posée qu'au-delà de 3
// cartes → le cas à 3 garde exactement le rendu d'origine (--meta-basis absente
// → repli 0px, soit l'ancien `flex: 1 1 0`).
export function MetaCardsRow({ cards }: { cards: MetaCard[] }) {
  const { th } = useTheme();
  return (
    <div className={cards.length > 3 ? 'agenda-meta-row' : undefined} style={{ display: 'flex', gap: 6, padding: '10px 20px 0' }}>
      {cards.map((c) => (
        <div key={c.label} style={{ flex: '1 1 var(--meta-basis, 0px)', minWidth: 0, background: th.surface, borderRadius: 14, padding: '10px 11px', boxShadow: `inset 0 0 0 1px ${th.line}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
            <Icon name={c.icon} size={13} color={th.textMute} style={{ flexShrink: 0 }} />{c.label}
          </div>
          <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text, marginTop: 5, lineHeight: 1.35 }}>{c.value}</div>
        </div>
      ))}
    </div>
  );
}
