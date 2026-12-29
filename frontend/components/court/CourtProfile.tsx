'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { assetUrl } from '@/lib/api';
import { coverageType, courtFormat, hasCourtAttributes, SINGLE_COLOR, LIGHTING_BADGE } from '@/lib/booking/courtType';
import { Chip } from '@/components/ui/atoms';
import { HERO_GRADIENT, HERO_INK } from '@/components/agenda/AgendaHero';
import { Icon } from '@/components/ui/Icon';
import { resourceWord } from '@/lib/booking/resourceNoun';

export interface CourtProfileData {
  id: string;
  name: string;
  attributes: { surface?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
  price: string;
  offPeakPrice: string | null;
  photoUrl: string | null;
  description: string | null;
  sponsor: { name: string; logoUrl: string; linkUrl: string | null } | null;
  /** Le mot de la ressource (« terrain », « simulateur »…) — absent = « terrain ». */
  clubSport?: { sport?: { key?: string; resourceNoun?: string } };
}

// Présentation pure d'un terrain : photo (ou repli brume bleue), caractéristiques,
// description, partenaire, prix + CTA. Rendue dans une feuille (Réserver), sur la page
// /terrains/[id] et dans l'aperçu joueur du studio admin — jamais de fetch ici.
export function CourtProfile({ resource, ctaLabel, onCta }: {
  resource: CourtProfileData;
  ctaLabel: string;
  onCta: () => void;
}) {
  const { th } = useTheme();
  const photo = assetUrl(resource.photoUrl);
  const ct = coverageType(resource.attributes?.coverage);
  // Ni couverture ni « Single » sur un simulateur de golf.
  const courtAttrs = hasCourtAttributes(resource.clubSport?.sport?.key);
  const isSingle = courtAttrs && courtFormat(typeof resource.attributes?.format === 'string' ? resource.attributes.format : undefined);
  const ink = photo ? '#fff' : HERO_INK;

  return (
    <div>
      <div style={{ position: 'relative', height: 180, borderRadius: 16, overflow: 'hidden', display: 'flex', alignItems: 'flex-end', ...(photo ? {} : { background: HERO_GRADIENT }) }}>
        {photo && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(178deg, rgba(10,14,24,0.05) 40%, rgba(10,14,24,0.72) 100%)' }} />
          </>
        )}
        {!photo && (
          <span aria-hidden="true" style={{ position: 'absolute', right: -18, top: -22, opacity: 0.14, pointerEvents: 'none' }}>
            <Icon name="ball" size={140} color={HERO_INK} />
          </span>
        )}
        <div style={{ position: 'relative', zIndex: 1, padding: '14px 16px', color: ink }}>
          <div style={{ fontFamily: th.fontDisplay, fontWeight: 800, fontSize: 22, letterSpacing: -0.4, textShadow: photo ? '0 2px 12px rgba(0,0,0,0.35)' : 'none' }}>{resource.name}</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 12 }}>
        {courtAttrs && <Chip color={ct.color} icon={ct.icon}>{ct.label}</Chip>}
        {resource.attributes?.lighting === true && <Chip color={LIGHTING_BADGE.color} icon={LIGHTING_BADGE.icon}>{LIGHTING_BADGE.label}</Chip>}
        {isSingle && <Chip color={SINGLE_COLOR}>Single</Chip>}
        {typeof resource.attributes?.surface === 'string' && resource.attributes.surface && <Chip>{resource.attributes.surface}</Chip>}
      </div>

      {resource.description && (
        <p style={{ margin: '14px 0 0', fontFamily: th.fontUI, fontSize: 14, color: th.text, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{resource.description}</p>
      )}

      {resource.sponsor && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, padding: '10px 12px', borderRadius: 12, background: th.surface2 }}>
          <span style={{ background: '#fff', borderRadius: 8, padding: 6, display: 'inline-flex', flexShrink: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={assetUrl(resource.sponsor.logoUrl) ?? ''} alt={resource.sponsor.name} style={{ height: 24, display: 'block', objectFit: 'contain' }} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 10, fontWeight: 700, color: th.textFaint, textTransform: 'uppercase', letterSpacing: 0.5 }}>{resourceWord(resource.clubSport?.sport?.resourceNoun, { capital: true })} partenaire</div>
            {resource.sponsor.linkUrl ? (
              <a href={resource.sponsor.linkUrl} target="_blank" rel="noreferrer" style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.accentInk, textDecoration: 'none' }}>{resource.sponsor.name}</a>
            ) : (
              <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text }}>{resource.sponsor.name}</span>
            )}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, gap: 12 }}>
        <div>
          <span style={{ fontFamily: th.fontDisplay, fontWeight: 750, fontSize: 22, color: th.text }}>{Number(resource.price)}€</span>
          <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}> / créneau</span>
          {resource.offPeakPrice && <div style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.accentWarm }}>{Number(resource.offPeakPrice)}€ en heures creuses</div>}
        </div>
        <button type="button" onClick={onCta} style={{ border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontWeight: 700, fontSize: 14, padding: '11px 20px', borderRadius: 999 }}>{ctaLabel}</button>
      </div>
    </div>
  );
}
