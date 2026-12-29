'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { NAV_TINTS, tintInk } from '@/lib/theme/theme';
import { DetailPanel } from '@/components/admin/members/memberCardUi';
import { OccupancyHeatmap } from '@/components/admin/stats/OccupancyHeatmap';
import { ChartNote } from '@/components/admin/stats/MiniCharts';
import { fmtAmount } from '@/lib/caisse/accounting';
import { gapLabel, nextDateForWeekday, type OccupancyPayload } from '@/lib/admin/insights';

/**
 * « Où suis-je vide ? » — la carte des trous.
 *
 * ⚠️ **Deux positions de segment, deux lectures.** Le PASSÉ dit le creux structurel (ce qui
 * ne se vend jamais le mardi à 14h) ; le FUTUR dit le creux rattrapable (ce qui est encore
 * vide jeudi à 19h). Ce ne sont pas la même grandeur — un remplissage acquis à J+3 comparé à
 * un taux moyen sur huit semaines se lirait comme une chute. Ne pas les fondre en une carte.
 *
 * ⚠️ **Les creux ne s'affichent que sur le passé** : le futur dit ce qui reste à vendre, pas
 * ce qui ne se vend jamais.
 *
 * ⚠️ **Chaque creux EMMÈNE** au planning, au jour et à l'heure. Sans lien, le gérant voit son
 * trou et n'a nulle part où aller : c'est tout le passage du diagnostic au geste.
 */
export function GapsPanel({ data, now }: { data: OccupancyPayload; now?: Date }) {
  const { th } = useTheme();
  const [vue, setVue] = useState<'past' | 'future'>('past');
  const tint = NAV_TINTS.quotidien;
  const fenetre = vue === 'past' ? data.past : data.future;
  const maintenant = now ?? new Date();

  const seg = (actif: boolean) => ({
    border: 'none', cursor: 'pointer', borderRadius: 999, padding: '5px 11px',
    fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
    background: actif ? `${tint}22` : 'transparent',
    color: actif ? tintInk(th.mode, tint) : th.textMute,
  });

  return (
    <DetailPanel
      title="Où suis-je vide ?"
      tint={tint}
      action={
        <span style={{ display: 'inline-flex', gap: 4 }}>
          <button type="button" style={seg(vue === 'past')} aria-pressed={vue === 'past'}
            onClick={() => setVue('past')}>
            Passé · 8 semaines
          </button>
          <button type="button" style={seg(vue === 'future')} aria-pressed={vue === 'future'}
            onClick={() => setVue('future')}>
            À venir · 14 jours
          </button>
        </span>
      }
    >
      <OccupancyHeatmap cells={fenetre.cells} fromHour={data.fromHour} toHour={data.toHour} />

      {vue === 'past' ? (
        data.gaps.length > 0 ? (
          <>
            <ul style={{ listStyle: 'none', margin: '14px 0 10px', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.gaps.map((g) => (
                <li key={`${g.weekday}-${g.fromHour}`}>
                  <Link
                    href={`/admin/planning?date=${nextDateForWeekday(g.weekday, maintenant)}&hour=${g.fromHour}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                      textDecoration: 'none', borderRadius: 12, padding: '9px 12px',
                      background: th.surface2, color: th.text,
                      fontFamily: th.fontUI, fontSize: 13.5,
                    }}
                  >
                    <b>{gapLabel(g)}</b>
                    <span style={{ color: th.textMute }}>{Math.round(g.rate * 100)} % d’occupation</span>
                    <span style={{
                      marginLeft: 'auto', fontWeight: 700, color: th.due,
                      fontVariantNumeric: 'tabular-nums',
                    }}>
                      {fmtAmount((g.unsoldCentsPerWeek / 100).toFixed(2))} / semaine
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <ChartNote>
              <span>
                Ce que ces créneaux rapporteraient s’ils se vendaient, <b>au tarif affiché</b> —
                promotions non comprises. Tapez un creux pour ouvrir le planning ce jour-là.
              </span>
            </ChartNote>
          </>
        ) : (
          // ⚠️ Un club sans creux ne montre pas une liste vide : il le dit.
          <div style={{ marginTop: 14 }}>
            <ChartNote>Aucun creux marqué sur les huit dernières semaines : votre grille se remplit régulièrement.</ChartNote>
          </div>
        )
      ) : (
        <div style={{ marginTop: 14 }}>
          <ChartNote>
            Le remplissage déjà acquis, jusqu’où vos joueurs peuvent réserver. Il ne se compare
            pas au taux moyen des huit semaines passées : ce sont deux mesures différentes.
          </ChartNote>
        </div>
      )}
    </DetailPanel>
  );
}
