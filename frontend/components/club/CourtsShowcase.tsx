'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { assetUrl, CourtGalleryItem } from '@/lib/api';
import { coverageType, hasCourtAttributes, LIGHTING_BADGE } from '@/lib/booking/courtType';
import { Chip } from '@/components/ui/atoms';
import { HERO_GRADIENT } from '@/components/agenda/AgendaHero';
import { Icon } from '@/components/ui/Icon';
import { sportHasTeams } from '@/lib/level/level';

// Galerie « Nos installations » de la vitrine /club : chaque terrain actif du club, avec ou
// sans fiche — repli brume bleue (jamais un panneau sombre) si pas de photo.
export function CourtsShowcase({ courts }: { courts: CourtGalleryItem[] }) {
  const { th } = useTheme();
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14 }}>
      {courts.map((c) => {
        const ct = coverageType(c.attributes?.coverage);
        const photo = assetUrl(c.photoUrl);
        return (
          <Link key={c.id} href={`/terrains/${c.id}`} style={{ textDecoration: 'none' }}>
            <div className="pl-lift" style={{ borderRadius: 16, overflow: 'hidden', background: th.surface, boxShadow: th.shadowSoft, cursor: 'pointer' }}>
              <div style={{ position: 'relative', height: 110, ...(photo ? {} : { background: HERO_GRADIENT }) }}>
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  // Repli sans photo : pastille centrée, teintée par la couleur du club. La balle
                  // de 90px calée en coin (décalque du repli de hero) était tranchée sur deux bords
                  // par l'arrondi de la carte — sur des dizaines de terrains sans photo, ce mur de
                  // croissants gris se lisait comme un bug. Un repli répété doit avoir l'air voulu.
                  // Le `paddingTop` centre la pastille SOUS les chips (toujours au moins un : la
                  // couverture a un défaut) — centrée sur la boîte, elle leur collait.
                  <span aria-hidden="true" style={{ position: 'absolute', inset: 0, paddingTop: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                    <span style={{ width: 40, height: 40, borderRadius: 13, background: 'rgba(255,255,255,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {/* Une raquette sur un simulateur de golf serait fausse : drapeau hors sports de raquette. */}
                      <Icon name={sportHasTeams(c.sport?.key) ? 'racket' : 'flag'} size={22} color={th.accentInk} />
                    </span>
                  </span>
                )}
                <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 5 }}>
                  {hasCourtAttributes(c.sport?.key) && <Chip color={ct.color} icon={ct.icon}>{ct.label}</Chip>}
                  {c.attributes?.lighting === true && <Chip color={LIGHTING_BADGE.color} icon={LIGHTING_BADGE.icon}>{LIGHTING_BADGE.label}</Chip>}
                </div>
              </div>
              <div style={{ padding: '10px 12px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 15.5, color: th.text }}>{c.name}</span>
                  <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute }}>{Number(c.price)}€</span>
                </div>
                {c.description && (
                  <p style={{ margin: '4px 0 0', fontFamily: th.fontUI, fontSize: 12, color: th.textMute, lineHeight: 1.4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{c.description}</p>
                )}
                {c.sponsor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, paddingTop: 8, borderTop: `1px solid ${th.line}` }}>
                    <span style={{ background: '#fff', borderRadius: 6, padding: 3, display: 'inline-flex' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={assetUrl(c.sponsor.logoUrl) ?? ''} alt={c.sponsor.name} style={{ height: 16, display: 'block', objectFit: 'contain' }} />
                    </span>
                    <span style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, color: th.textFaint, textTransform: 'uppercase', letterSpacing: 0.3 }}>{c.sponsor.name}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <span aria-hidden="true" style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textFaint }}>→</span>
                </div>
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
