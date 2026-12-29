'use client';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Announcement, AnnouncementKind, assetUrl } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { deadlineCountdown } from '@/lib/tournament/tournament';
import { Icon } from '@/components/ui/Icon';
import { ACCENTS, blend, inkOn, readableAccent } from '@/lib/theme/theme';
import { HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { isSafeHttpUrl } from '@/lib/safeLink';
import { actionLabel, coverFor, stub, treatmentFor } from '@/lib/club/announcementCover';
import { AnnouncementCover } from '@/components/clubhouse/AnnouncementCover';
import { cardShadow, railCardShadow } from '@/lib/theme/theme';

// Une diapo du kiosque. Le traitement (couverture générée / affiche / billet) vient de
// `treatmentFor` : cette diapo l'applique, elle ne le choisit pas.
// Fond transparent : le lavis est porté par le CADRE (sinon couture visible en plein balayage).
//
// Une seule action SUR LA DIAPO, jamais deux : l'affiche si elle s'affiche (clic → lightbox),
// sinon le lien externe directement (clic → nouvel onglet), sinon aucune — pas de feuille de
// secours pour relire un corps tronqué (décision d'Emil, 2026-07-30 : « non cliquable, aucune
// exception »). Si l'affiche gagne ET qu'un vrai lien existe (typiquement une offre), le lien
// reste atteignable DANS la lightbox (`PosterLightbox`) — il ne doit jamais disparaître.

const KIND_LABEL: Partial<Record<AnnouncementKind, string>> = {
  OFFER: 'Offre', TOURNAMENT: 'Tournoi', EVENT: 'Event',
};

// Neutralise quotes/parenthèses : une URL hostile ne peut pas sortir du url('…') CSS.
const cssSafe = (url: string | null | undefined) => url?.replace(/['"\\()]/g, '') ?? null;

export function KioskSlide({ announcement: a, clubName, now, multi, onOpen }: {
  announcement: Announcement; clubName: string; now: Date | null; multi: boolean; onOpen: () => void;
}) {
  const { th } = useTheme();
  const img = cssSafe(assetUrl(a.imageUrl));
  const treatment = treatmentFor(a);
  const cover = coverFor(a);
  const countdown = now && a.validUntil ? deadlineCountdown(a.validUntil, now) : null;

  // Une affiche qui ne charge pas ne doit pas laisser un cadre vide : on retombe sur la
  // couverture générée. `fills` = l'affiche remplit déjà le cadre (à 8 % près) → plein cadre
  // direct, sinon flou d'extension pour ne rien recadrer.
  const [posterFailed, setPosterFailed] = useState(false);
  const [fills, setFills] = useState(false);
  const showPoster = treatment === 'poster' && !posterFailed;
  const showTicket = treatment === 'ticket';
  const showCover = !showPoster && !showTicket;

  // L'affiche gagne toujours quand elle s'affiche réellement ; sinon le lien, s'il est sûr ;
  // sinon rien. Une affiche en échec de chargement retombe donc sur le lien s'il existe.
  const linkOk = isSafeHttpUrl(a.linkUrl);
  const clickTarget: 'image' | 'link' | null = showPoster ? 'image' : linkOk ? 'link' : null;

  const ink = showPoster ? '#fff' : HERO_INK;
  const inkMuted = showPoster ? 'rgba(255,255,255,0.86)' : HERO_INK_MUTED;
  const titleShadow = showPoster ? '0 2px 18px rgba(0,0,0,0.35)' : undefined;

  const chips = (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      {KIND_LABEL[a.kind] && (
        <span style={{
          display: 'inline-block', fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 1,
          textTransform: 'uppercase', color: ink,
          background: showPoster ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.62)', borderRadius: 99,
          padding: '5px 11px',
          boxShadow: showPoster ? 'inset 0 0 0 1px rgba(255,255,255,0.35)' : 'inset 0 0 0 1.2px rgba(24,21,14,0.10)',
          backdropFilter: showPoster ? 'blur(6px)' : undefined,
        }}>{KIND_LABEL[a.kind]}</span>
      )}
      {a.pinned && (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: th.fontUI, fontSize: 11,
          fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: '#8a6a20',
          background: '#fff', borderRadius: 99, padding: '5px 11px',
          boxShadow: 'inset 0 0 0 1.2px rgba(212,165,63,0.55)',
        }}>★ À ne pas manquer</span>
      )}
      {countdown && (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: th.fontUI, fontSize: 12,
          fontWeight: 700, color: '#fff', background: ACCENTS.coral, borderRadius: 99, padding: '4px 11px',
        }}>
          <Icon name="clock" size={12} color="#fff" />{countdown.text}
        </span>
      )}
    </div>
  );

  // Indice visuel de l'action : la diapo ENTIÈRE est déjà le lien (racine <a> plus bas), donc ce
  // n'est plus un `<a>` imbriqué (invalide en HTML) mais un simple `<span>` décoratif.
  const actionHint = clickTarget === 'link' ? (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 18, background: th.accent,
      color: inkOn(th.accent), fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700,
      padding: '11px 20px', borderRadius: 999,
      boxShadow: `0 6px 16px ${th.accent}73`,
    }}>
      {actionLabel(a.kind)} →
    </span>
  ) : null;

  const textCol = (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontFamily: th.fontBrand, fontSize: 11, letterSpacing: 2.4, textTransform: 'uppercase', color: inkMuted }}>{clubName} · à la une</div>
      <div style={{ marginTop: 9 }}>{chips}</div>
      <div style={{ fontFamily: th.fontTitle, fontWeight: 700, fontSize: 'clamp(28px, 8vw, 34px)', lineHeight: 1.1, letterSpacing: -0.6, marginTop: 9, color: ink, textShadow: titleShadow }}>
        {a.title}
      </div>
      {a.body && (
        <p style={{ fontFamily: th.fontUI, fontSize: 14, color: inkMuted, lineHeight: 1.5, margin: '8px 0 0', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {a.body}
        </p>
      )}
      {actionHint}
    </div>
  );

  const inner: ReactNode = (
    <>
      {/* Sans affiche ni date à mettre sur un talon, OU affiche en échec : la couverture générée
          derrière le texte — jamais de cadre vide. Halo : le motif ne doit jamais disputer la
          lisibilité au titre. */}
      {showCover && <AnnouncementCover cover={cover} />}
      {showCover && (
        <span aria-hidden="true" style={{
          position: 'absolute', left: -90, top: -140, width: 340, height: 340, borderRadius: '50%', zIndex: 1,
          background: 'radial-gradient(circle, rgba(255,255,255,0.85), rgba(255,255,255,0) 68%)',
        }} />
      )}

      {showPoster && (
        <>
          {/* Fond : la même image, floutée et légèrement agrandie (sinon le flou laisse un
              bord transparent). Elle donne ses couleurs au cadre sans que rien soit coupé. */}
          {!fills && (
            <span data-poster-blur aria-hidden="true" style={{
              position: 'absolute', inset: 0, zIndex: 0,
              backgroundImage: `url('${img}')`, backgroundSize: 'cover', backgroundPosition: 'center',
              filter: 'blur(30px)', transform: 'scale(1.1)',
            }} />
          )}
          <span data-poster style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={img ?? ''}
              alt=""
              onError={() => setPosterFailed(true)}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (!el.naturalWidth || !el.naturalHeight) return;
                const parent = el.parentElement!;
                const frame = parent.clientWidth / Math.max(1, parent.clientHeight);
                const ratio = el.naturalWidth / el.naturalHeight;
                setFills(frame > 0 && Math.abs(ratio - frame) / frame < 0.08);
              }}
              style={{ width: '100%', height: '100%', objectFit: fills ? 'cover' : 'contain', display: 'block' }}
            />
          </span>
          {/* Voile de lisibilité, repris à l'identique de ClubShowcase. */}
          <span aria-hidden="true" style={{
            position: 'absolute', inset: 0, zIndex: 2,
            background: 'linear-gradient(178deg, rgba(10,14,24,0.02) 32%, rgba(10,14,24,0.74) 90%)',
          }} />
        </>
      )}

      {showTicket ? (
        <Ticket announcement={a} clubName={clubName} actionHint={actionHint} />
      ) : (
        <div style={{ position: 'relative', zIndex: 3 }}>
          {textCol}
        </div>
      )}
    </>
  );

  // Gouttière (padding) dans KIOSK_CSS : elle suit le point de rupture des flèches. Contenu centré
  // verticalement : toutes les diapos ont la hauteur de la plus haute (grille en une rangée), une
  // annonce courte flotterait sinon en haut d'un grand vide.
  const className = multi ? 'kio-slide kio-multi' : 'kio-slide';
  const style: CSSProperties = {
    position: 'relative', cursor: clickTarget ? 'pointer' : 'default',
    color: HERO_INK, display: 'flex', flexDirection: 'column', justifyContent: 'center',
    textDecoration: 'none',
  };

  if (clickTarget === 'image') {
    return (
      <div
        role="button" tabIndex={0}
        aria-label={`Ouvrir l'annonce : ${a.title}`}
        onClick={onOpen}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
        className={className} style={style}
      >
        {inner}
      </div>
    );
  }

  if (clickTarget === 'link') {
    return (
      <a
        href={a.linkUrl!} target="_blank" rel="noreferrer"
        aria-label={`${actionLabel(a.kind)} : ${a.title}`}
        className={className} style={style}
      >
        {inner}
      </a>
    );
  }

  return (
    <div className={className} style={style}>
      {inner}
    </div>
  );
}

/** Jour / nombre / mois abrégés, en français, pour le talon. */
function stubParts(iso: string) {
  const d = new Date(iso);
  const fmt = (opt: Intl.DateTimeFormatOptions) => d.toLocaleDateString('fr-FR', { timeZone: 'UTC', ...opt });
  return {
    weekday: fmt({ weekday: 'short' }).replace('.', ''),
    day: fmt({ day: 'numeric' }),
    month: fmt({ month: 'short' }).replace('.', ''),
  };
}

// Le billet : talon perforé + corps. Réservé aux annonces qui PORTENT une date (cf. `stub`) —
// un billet sans talon n'est pas un billet.
//
// ⚠️ L'ombre est une ombre de RAIL : le défileur du kiosque est un scroller horizontal, il
// tranche l'ombre de ses enfants à ras de sa padding-box. Une ombre profonde (34 px de flou)
// deviendrait un aplat gris à bord franc dans la gouttière.
function Ticket({ announcement: a, clubName, actionHint }: { announcement: Announcement; clubName: string; actionHint: ReactNode }) {
  const { th } = useTheme();
  const s = stub(a)!;
  const parts = stubParts(s.iso);
  // Papier BLANC dans les deux thèmes : `th.accentInk`, éclairci la nuit, y serait illisible.
  const stubInk = readableAccent(th.accent, 'daylight', ['#ffffff', blend(th.accent, '#ffffff', 0.12)]);
  const stubTint = `color-mix(in srgb, ${th.accent} 12%, #fff)`;

  return (
    <div data-ticket style={{
      position: 'relative', display: 'flex', width: '100%', background: '#fff', borderRadius: 16,
      boxShadow: cardShadow(railCardShadow(th)), overflow: 'hidden', zIndex: 2,
    }}>
      <div style={{
        flex: '0 0 96px', background: stubTint, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', padding: '18px 0', color: stubInk,
      }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 1.6, textTransform: 'uppercase', opacity: 0.75 }}>
          {s.sense === 'on' ? 'le' : "jusqu'au"}
        </span>
        <span style={{ fontFamily: th.fontMono, fontSize: 38, fontWeight: 700, lineHeight: 1, letterSpacing: -2, margin: '2px 0' }}>
          {parts.day}
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 1.6, textTransform: 'uppercase', opacity: 0.75 }}>
          {parts.month}
        </span>
      </div>
      <span aria-hidden="true" style={{ position: 'absolute', left: 96, top: 0, bottom: 0, borderLeft: '2px dashed rgba(24,21,14,0.16)' }} />
      <div style={{ flex: 1, minWidth: 0, padding: '18px 20px' }}>
        <div style={{ fontFamily: th.fontBrand, fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', color: HERO_INK_MUTED }}>
          {clubName} · à la une
        </div>
        <div style={{ fontFamily: th.fontTitle, fontWeight: 700, fontSize: 'clamp(19px, 5.4vw, 23px)', letterSpacing: -0.5, lineHeight: 1.1, margin: '8px 0 0', color: HERO_INK }}>
          {a.title}
        </div>
        {a.body && (
          <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: HERO_INK_MUTED, lineHeight: 1.45, margin: '6px 0 0', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {a.body}
          </p>
        )}
        {actionHint}
      </div>
    </div>
  );
}
