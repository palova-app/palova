'use client';
import { useEffect, useState } from 'react';
import { Announcement } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { clubPanelWash } from '@/lib/session/authShell';
import { useScrollRail } from '@/lib/hooks/useScrollRail';
import { RailArrows } from '@/components/ui/RailArrows';
import { PosterLightbox } from '@/components/clubhouse/AnnouncementDetail';
import { KioskSlide } from '@/components/clubhouse/KioskSlide';

// `.kio-rail` : le défileur du kiosque, mêmes ingrédients que les rails de cartes du
// club-house (scroll natif + snap, cf. AgendaRail) mais UNE diapo par page — le kiosque
// est la vitrine du club, on ne le découpe pas en cartes. La grille en une rangée aligne
// toutes les diapos sur la plus haute : la hauteur ne saute plus d'une annonce à l'autre.
// Gouttière latérale d'une diapo quand les flèches sont là : 8 (inset de RailArrows)
// + 38 (son diamètre) + 8 de respiration. Sous 700px les flèches disparaissent (règle
// commune à tous les rails du club-house, cf. `.ag-arrows`) → la gouttière repasse à 22.
// Flèches et paddings responsives par CSS uniquement : en inline ils gagneraient sur la
// media query.
const KIOSK_CSS = `
.kio-rail{display:grid;grid-auto-flow:column;grid-auto-columns:100%;scroll-snap-type:x mandatory}
.kio-rail>*{scroll-snap-align:start}
.kio-slide{padding:26px 22px 24px;min-height:210px}
.kio-slide.kio-multi{padding:34px 54px 24px}
.kio-scene{display:flex;gap:22px;align-items:center}
@keyframes kio-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.kio-seg{position:relative;flex:1;height:4px;border-radius:2px;border:none;padding:0;cursor:pointer;background:rgba(24,21,16,0.22);overflow:hidden}
.kio-seg>span{display:block;height:100%;background:#181510;transform-origin:left center;transform:scaleX(0)}
.kio-seg[data-on="1"]>span{animation:kio-fill var(--kio-dur,6s) linear forwards}
.kio-seg[data-on="1"][data-still="1"]>span{animation:none;transform:scaleX(1)}
.kio-paused .kio-seg>span{animation-play-state:paused}
@media(max-width:699.98px){.kio-arrows{display:none}.kio-slide.kio-multi{padding-left:22px;padding-right:22px}}
@media(max-width:560px){.kio-scene{flex-direction:column;align-items:flex-start}.kio-poster{align-self:center}}
@media(prefers-reduced-motion:reduce){.kio-seg[data-on="1"]>span{animation:none;transform:scaleX(1)}}
`;

// Le Kiosque « À la une » : les annonces du club, une diapo pleine largeur à la fois.
// On les BALAIE comme toutes les autres régions du club-house (scroll natif + snap,
// flèches `RailArrows` bleu accent identiques aux rails d'events/parties), et elles
// défilent aussi toutes seules (façon stories, respecte prefers-reduced-motion), avec
// segments de progression cliquables. Toutes les diapos (avec ou sans affiche) partagent
// le même fond : un lavis clair teinté par la couleur d'accent du club (`clubPanelWash`,
// réutilisé des pages d'auth) — coloré et à l'identité du club, jamais dépendant des
// couleurs (parfois sombres) de l'affiche uploadée, encre fixe HERO_INK toujours lisible.
// Le lavis est porté par le CADRE, pas par chaque diapo : sinon le dégradé se réamorce à
// chaque diapo et on voit une couture en plein balayage.
// Une annonce n'a jamais qu'UNE action, jamais deux : l'affiche en héros si elle s'affiche
// (clic → lightbox), sinon le lien externe si l'annonce en porte un sûr, sinon aucune — voir
// `KioskSlide` pour l'arbitrage (`clickTarget`). Un balayage, lui, n'ouvre rien : le navigateur
// supprime le `click` quand le geste a fait défiler.
// Aucune annonce → repli même lavis, fin (nom du club + accroche). `now` null (avant
// hydratation) → pas de compte à rebours. `intervalSeconds` = vitesse d'auto-défilement
// réglée par le club (0 = manuel, pas de défilement auto ; défaut 6 s).
export function AnnouncementKiosk({ clubName, slides, now, intervalSeconds = 6 }: {
  clubName: string; slides: Announcement[]; now: Date | null; intervalSeconds?: number;
}) {
  const { th } = useTheme();
  const [paused, setPaused] = useState(false);
  const [detail, setDetail] = useState<Announcement | null>(null);
  const { railRef, edges, activeIndex, scrollToIndex } = useScrollRail([slides.length]);

  // Nouveau jeu d'annonces (fetch) → on repart de la première.
  useEffect(() => { railRef.current?.scrollTo({ left: 0, behavior: 'auto' }); }, [slides.length, railRef]);

  // Défilement auto : un pas par intervalle. `activeIndex` est dans les dépendances, donc
  // le compte à rebours repart de zéro dès que la diapo change — y compris quand c'est
  // l'utilisateur qui balaie (le chrono ne lui reprend jamais la main sous les doigts).
  // Dernière diapo → retour au début en saut sec, pour ne pas traverser tout le rail.
  useEffect(() => {
    if (slides.length <= 1 || paused || intervalSeconds <= 0) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setTimeout(() => {
      const next = activeIndex + 1;
      if (next >= slides.length) scrollToIndex(0, 'auto');
      else scrollToIndex(next);
    }, intervalSeconds * 1000);
    return () => clearTimeout(t);
    // scrollToIndex est recréé à chaque rendu : l'inclure relancerait le chrono en boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides.length, paused, intervalSeconds, activeIndex]);

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDetail(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail]);

  const shell = (children: React.ReactNode) => <div style={{ padding: '28px 20px 0' }}>{children}</div>;

  const wash = clubPanelWash(th.accent);

  // Repli : aucune annonce active → bandeau lavis fin.
  if (slides.length === 0) {
    return shell(
      <div data-testid="clubhouse-kiosk" style={{ background: wash, borderRadius: 22, padding: '26px 22px', color: HERO_INK }}>
        <div style={{ fontFamily: th.fontBrand, fontSize: 14, letterSpacing: 0.6, color: HERO_INK_MUTED }}>{clubName}</div>
        <div style={{ fontFamily: th.fontTitle, fontWeight: 600, fontSize: 27, lineHeight: 1.12, letterSpacing: -0.5, marginTop: 8 }}>
          Réservez, jouez, retrouvez-vous.
        </div>
      </div>,
    );
  }

  const multi = slides.length > 1;
  const safeIndex = Math.min(activeIndex, slides.length - 1);

  return shell(
    <>
      <style>{KIOSK_CSS}</style>
      <div
        data-testid="clubhouse-kiosk"
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
        // Le survol ne protège pas sur mobile : sans ça, le chrono pousserait la diapo
        // sous le doigt en plein balayage.
        onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)}
        className={paused ? 'kio-paused' : undefined}
        style={{ position: 'relative', borderRadius: 22, overflow: 'hidden', background: wash }}
      >
        <div ref={railRef} className="sp-scroll-x kio-rail">
          {slides.map((a) => (
            <KioskSlide key={a.id} announcement={a} clubName={clubName} now={now} multi={multi} onOpen={() => setDetail(a)} />
          ))}
        </div>

        {/* Progression + flèches : frères du défileur (ils ne défilent pas avec lui, et
            leur clic n'ouvre pas le détail). Le segment actif se REMPLIT sur la durée de
            l'intervalle (langage stories) au lieu d'un aplat — `key={safeIndex}` remonte
            l'élément à chaque diapo pour que le remplissage reparte de zéro, y compris quand
            c'est l'utilisateur qui balaie. Figé avec le chrono via `.kio-paused` sur le cadre :
            il ne doit jamais mentir sur le temps restant. */}
        {multi && (
          <div style={{ position: 'absolute', top: 12, left: 16, right: 16, display: 'flex', gap: 5, zIndex: 2 }}>
            {slides.map((s, i) => (
              <button key={s.id} type="button" className="kio-seg"
                aria-label={`Annonce ${i + 1} sur ${slides.length}`}
                aria-current={i === safeIndex ? 'true' : undefined}
                data-on={i === safeIndex ? '1' : undefined}
                data-still={intervalSeconds <= 0 ? '1' : undefined}
                onClick={() => scrollToIndex(i)}
                style={{ '--kio-dur': `${intervalSeconds}s` } as React.CSSProperties}>
                <span key={safeIndex} />
              </button>
            ))}
          </div>
        )}
        {multi && (
          <span className="kio-arrows">
            <RailArrows
              edges={edges}
              onPrev={() => scrollToIndex(safeIndex - 1)}
              onNext={() => scrollToIndex(safeIndex + 1)}
              prevLabel="Annonce précédente"
              nextLabel="Annonce suivante"
              fadeFrom={null}
            />
          </span>
        )}
      </div>

      {/* `onOpen` (setDetail) n'est jamais câblé que sur le traitement « affiche » côté
          KioskSlide : `detail.imageUrl` est donc toujours renseigné ici. `PosterLightbox`
          réaffiche `detail.linkUrl` s'il existe (l'affiche gagne le clic, pas le lien). */}
      {detail && <PosterLightbox announcement={detail} onClose={() => setDetail(null)} />}
    </>,
  );
}
