'use client';
import { useEffect, useRef, useState } from 'react';
import { api, assetUrl, type Sponsor } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { QrCode } from '@/components/ui/QrCode';
import { tournoiPaper } from '@/lib/tournament/tournamentTheme';

/**
 * Les partenaires sur l'écran de salle, en DEUX places qui ne valent pas la même chose :
 *
 *  - la **colonne** (`TvSponsorRail`) pour les partenaires « à la une », visibles en
 *    permanence à côté du tableau ;
 *  - le **bandeau** (`TvSponsorTicker`) pour tous les autres, en bas de l'écran.
 *
 * ⚠️ **Le partage se fait sur `pinned`, pas sur un rang Or/Argent/Bronze.** Le club règle
 * DÉJÀ « partenaire à la une » depuis sa page club ; inventer une seconde hiérarchie
 * obligerait le club à tenir deux réglages qui disent la même chose, et un partenaire
 * pourrait être à la une sur le site et bronze sur la télé sans que rien ne l'explique.
 * Le jour où un vrai barème de rangs arrivera, il n'y aura que la SOURCE du partage à
 * changer — les deux surfaces, elles, sont déjà en place.
 */

/** La question est posée une fois, au montage : un mouvement coupé ne cache jamais un logo. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);
  return reduced;
}

/**
 * Tuile blanche portant un logo — même traitement que les partenaires des pages d'auth.
 *
 * ⚠️ **Blanche dans les deux modes** : un logo de partenaire est fourni pour du blanc, posé sur
 * un fond sombre la moitié des logos disparaît. La tuile reste FINE (`pad`) : beaucoup de logos
 * portent déjà leur propre fond blanc, une tuile épaisse ferait lire une carte dans une carte.
 */
function LogoTile({ s, height, pad, maxWidth = 220 }: { s: Sponsor; height: number; pad: number; maxWidth?: number | string }) {
  return (
    <div
      title={s.name}
      style={{
        background: '#fff', borderRadius: 12, padding: pad,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 1px 2px rgba(20,30,45,0.10)', flexShrink: 0,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={assetUrl(s.logoUrl) ?? ''} alt={s.name}
        style={{ height, maxWidth, objectFit: 'contain', display: 'block' }} />
    </div>
  );
}

/** Les petits libellés de l'écran de salle : lisibles à cinq mètres, jamais en capitales. */
const RAIL_LABEL_SIZE = 16;
/** Rythme de rotation du partenaire à la une quand le club en a plusieurs. */
const FEATURED_SECONDS = 8;

/**
 * La colonne de droite : UNE carte — le QR en haut (c'est lui qui fait sortir le téléphone),
 * un filet, puis le partenaire à la une en grand, qui prend toute la hauteur restante.
 *
 * ⚠️ **Une seule carte, découpée par un filet**, jamais deux cartes empilées : c'était une carte
 * pour le QR, puis une carte par logo, puis un grand vide — le partenaire à la une, l'emplacement
 * le plus cher de l'écran, en était la chose la moins visible.
 * ⚠️ **Plusieurs partenaires à la une se RELAIENT** au même emplacement (fondu lent), au lieu de
 * se partager la hauteur en vignettes : un emplacement vendu se voit en grand. Ils sont tous
 * dans le DOM (opacité seule), donc chacun est annoncé une fois au lecteur d'écran — et sous
 * `prefers-reduced-motion` ils s'empilent au lieu de tourner.
 * ⚠️ Elle n'est montée QUE sur écran large — sur un portable elle mangerait la largeur dont
 * le tableau a besoin, et un tableau comprimé n'affiche plus que des numéros de série.
 */
export function TvSponsorRail({ sponsors, shareUrl }: { sponsors: Sponsor[]; shareUrl: string | null }) {
  const { th } = useTheme();
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const rotating = sponsors.length > 1 && !reduced;

  useEffect(() => {
    if (!rotating) return;
    const h = setInterval(() => setActive((i) => (i + 1) % sponsors.length), FEATURED_SECONDS * 1000);
    return () => clearInterval(h);
  }, [rotating, sponsors.length]);

  if (sponsors.length === 0 && !shareUrl) return null;
  const label = { fontFamily: th.fontUI, fontSize: RAIL_LABEL_SIZE, fontWeight: 600, color: th.textMute } as const;

  return (
    <aside style={{
      width: 280, flexShrink: 0, padding: '20px 20px 20px 0',
      display: 'flex', flexDirection: 'column',
    }}>
      <div style={{
        flex: 1, minHeight: 0, background: th.surface, borderRadius: 18,
        boxShadow: `inset 0 0 0 1px ${th.line}`,
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {shareUrl && (
          <div style={{ padding: '20px 20px 18px', textAlign: 'center' }}>
            <div style={{ ...label, marginBottom: 12 }}>Suivez le tournoi</div>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <QrCode value={shareUrl} size={196} title="Page du tournoi" />
            </div>
            <div style={{ fontFamily: th.fontUI, fontSize: 15, color: th.textMute, marginTop: 12, lineHeight: 1.4 }}>
              Votre match, votre terrain, votre heure.
            </div>
          </div>
        )}

        {sponsors.length > 0 && (
          <div data-testid="tv-featured" style={{
            flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center',
            padding: '18px 20px 20px',
            borderTop: shareUrl ? `1px solid ${th.line}` : undefined,
          }}>
            <div style={{ ...label, textAlign: 'center' }}>{sponsors.length > 1 ? 'Nos partenaires à la une' : 'Notre partenaire à la une'}</div>
            {rotating ? (
              <div style={{ height: 120, position: 'relative', marginTop: 16 }}>
                {sponsors.map((s, i) => (
                  <div key={s.id} style={{
                    position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    opacity: i === active ? 1 : 0, transition: 'opacity 900ms ease',
                  }}>
                    <LogoTile s={s} height={96} pad={8} maxWidth="100%" />
                  </div>
                ))}
              </div>
            ) : (
              <div style={{
                marginTop: 16,
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
              }}>
                {sponsors.map((s) => (
                  <LogoTile key={s.id} s={s} height={sponsors.length > 1 ? 60 : 96} pad={8} maxWidth="100%" />
                ))}
              </div>
            )}
            {rotating && (
              // Où l'on en est dans le relais : sans ça, un logo qui change se lit comme un bug.
              <div aria-hidden style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 12 }}>
                {sponsors.map((s, i) => (
                  <span key={s.id} style={{
                    width: i === active ? 18 : 6, height: 6, borderRadius: 3,
                    background: i === active ? th.textMute : th.line, transition: 'width 400ms ease',
                  }} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * Le bandeau du bas.
 *
 * ⚠️ **Il porte le PAPIER de la section** (`tournoiPaper`), le même que le bandeau du haut :
 * l'écran se lit alors comme un cadre — identité en haut, partenaires en bas — et non comme une
 * bande grise rapportée sous le tableau.
 * ⚠️ **Il ne défile que si les logos NE TIENNENT PAS.** Deux ou trois partenaires répétés en
 * boucle sur 1 920 px faisaient un papier peint « A B A B A B » : ils sont posés, fixes et
 * centrés. Au-delà de la largeur, on mesure une copie et on la répète (`reps`) pour qu'une
 * MOITIÉ couvre la zone, puis on double — la translation de −50 % rend la boucle invisible.
 * ⚠️ **L'écart est porté par chaque groupe (moitié à gauche, moitié à droite)**, jamais par la
 * rangée : un `gap` sur la rangée décale la moitié d'un demi-écart et la boucle saute ; et un
 * écart asymétrique décentrerait la pose fixe.
 * ⚠️ **L'étiquette est FIXE**, hors de la zone qui défile : un mot qui file ne se lit pas.
 * ⚠️ **`prefers-reduced-motion` coupe le défilement**, il ne cache pas les partenaires — un
 * club qui a vendu un emplacement doit le voir affiché, animé ou non.
 * ⚠️ **Vitesse constante en pixels**, pas en durée : à durée fixe, deux partenaires filent et
 * quinze rampent.
 */
const TICKER_GAP = 56;
const TICKER_PX_PER_S = 45;

export function TvSponsorTicker({ sponsors }: { sponsors: Sponsor[] }) {
  const { th } = useTheme();
  const paper = tournoiPaper(th.mode);
  const reduced = useReducedMotion();
  const zoneRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ zone: 0, group: 0 });

  useEffect(() => {
    const zone = zoneRef.current;
    const group = groupRef.current;
    if (!zone || !group) return;
    const measure = () => setSize({ zone: zone.offsetWidth, group: group.offsetWidth });
    measure();
    // Les logos se chargent après le premier rendu : la largeur d'une copie change alors.
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(zone);
    ro.observe(group);
    return () => ro.disconnect();
  }, [sponsors]);

  if (sponsors.length === 0) return null;

  // Tant que rien n'est mesuré, on pose : un bandeau fixe est toujours juste, une boucle
  // lancée à l'aveugle ne l'est pas.
  const overflows = size.group > 0 && size.group > size.zone;
  const scrolling = overflows && !reduced;
  const reps = scrolling ? Math.max(1, Math.ceil(size.zone / size.group)) : 1;
  const groups = Array.from({ length: scrolling ? reps * 2 : 1 }, (_, g) => g);
  const seconds = Math.max(20, Math.round((reps * size.group) / TICKER_PX_PER_S));
  const fade = 'linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent)';

  return (
    <div style={{
      background: paper.background, borderTop: `1px solid ${paper.rule}`,
      display: 'flex', alignItems: 'center', minHeight: 88,
    }}>
      <style>{`
        .tvs-rail { display: flex; width: max-content; }
        .tvs-rail[data-scrolling="true"] { animation: tvs-slide var(--tvs-dur) linear infinite; }
        .tvs-group { display: flex; align-items: center; gap: ${TICKER_GAP}px; padding: 0 ${TICKER_GAP / 2}px; flex-shrink: 0; }
        @keyframes tvs-slide { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @media (prefers-reduced-motion: reduce) { .tvs-rail { animation: none !important; } }
        @media (max-width: 640px) { .tvs-label { display: none !important; } }
      `}</style>
      {/* Masquée sur un écran étroit : elle y mangerait la moitié de la largeur des logos. */}
      <div className="tvs-label" style={{
        flexShrink: 0, padding: '0 26px 0 32px', alignSelf: 'stretch',
        display: 'flex', alignItems: 'center', borderRight: `1px solid ${paper.rule}`,
        fontFamily: th.fontUI, fontSize: 17, fontWeight: 600, color: paper.inkMuted, whiteSpace: 'nowrap',
      }}>
        Nos partenaires
      </div>
      {/* Le fondu n'a de sens qu'en mouvement : posé sur des logos fixes, il estomperait les
          deux du bout. Porté par la zone, pas par le bandeau, pour ne pas effacer son filet. */}
      <div ref={zoneRef} style={{
        flex: 1, minWidth: 0, overflow: 'hidden', padding: '16px 0',
        display: 'flex', justifyContent: scrolling ? 'flex-start' : 'center',
        maskImage: scrolling ? fade : undefined, WebkitMaskImage: scrolling ? fade : undefined,
      }}>
        <div className="tvs-rail" data-scrolling={scrolling} aria-label="Nos partenaires"
          style={{ ['--tvs-dur' as string]: `${seconds}s` }}>
          {groups.map((g) => (
            // Seule la première copie est annoncée : les autres sont décoratives.
            <div key={g} ref={g === 0 ? groupRef : undefined} className="tvs-group" aria-hidden={g > 0 || undefined}>
              {sponsors.map((s) => <LogoTile key={s.id} s={s} height={48} pad={5} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Charge les partenaires actifs du club, triés comme sur le site (à la une d'abord, puis
 * `sortOrder`). Silencieux : un club sans partenaire, ou une lecture qui échoue, ne doit
 * jamais empêcher l'écran d'afficher le tournoi.
 */
export function useTvSponsors(clubSlug: string | null) {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  useEffect(() => {
    if (!clubSlug) return;
    let alive = true;
    api.getClubSponsors(clubSlug)
      .then((list) => { if (alive) setSponsors(list.filter((s) => s.isActive)); })
      .catch(() => { if (alive) setSponsors([]); });
    return () => { alive = false; };
  }, [clubSlug]);

  return {
    pinned: sponsors.filter((s) => s.pinned),
    rest: sponsors.filter((s) => !s.pinned),
  };
}
