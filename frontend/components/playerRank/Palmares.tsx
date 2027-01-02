'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { PadelResult } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { Segmented } from '@/components/ui/atoms';
import { clubUrl } from '@/lib/access/clubUrl';
import { placeLabel } from '@/lib/tournament/declaredRank';

type View = 'year' | 'best' | 'all';
const BEST = 12;

/** Mes tournois et ma place. ⚠️ Seulement ceux joués dans Palova, et c'est écrit : aucune source
 *  ne donne les autres. */
export function Palmares({ token }: { token: string }) {
  const { th } = useTheme();
  const [data, setData] = useState<PadelResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>('year');
  // Douze mois glissants, comptés au chargement (jamais pendant le rendu).
  const [since, setSince] = useState('');
  useEffect(() => {
    let live = true;
    api.getMyPadelResults(token).then((r) => {
      if (!live) return;
      const d = new Date(); d.setFullYear(d.getFullYear() - 1);
      setSince(d.toISOString()); setData(r);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [token]);

  const text = { fontFamily: th.fontUI, fontSize: 14.5, color: th.text, margin: 0, lineHeight: 1.45 } as const;
  const mute = { ...text, fontSize: 13.5, color: th.textMute } as const;
  const year = (data ?? []).filter((r) => r.date >= since);
  // Un résultat compte un an au classement : les meilleurs se cherchent parmi ceux-là.
  const best = year.filter((r) => r.points != null).sort((a, b) => b.points! - a.points!).slice(0, BEST);
  const shown = view === 'year' ? year : view === 'best' ? best : data ?? [];

  return (
    <section aria-label="Mon palmarès" style={{ ...cardStyle(th), padding: 22, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <style>{`
        .pm-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; align-items: center; padding: 13px 0; border-top: 1px solid ${th.line}; text-decoration: none; }
        .pm-row:hover .pm-name { text-decoration: underline; text-underline-offset: 3px; }
        .pm-row:focus-visible { outline: 2px solid ${th.accent}; outline-offset: 2px; border-radius: 4px; }
      `}</style>
      <h2 style={{ ...text, fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 600, letterSpacing: -0.3 }}>Mon palmarès</h2>
      {failed ? <p style={mute}>Vos résultats ne répondent pas pour le moment. Réessayez dans un instant.</p>
        : !data ? <p style={mute} role="status">Chargement de vos résultats…</p>
          : data.length === 0 ? <p style={mute}>Vos tournois joués dans Palova s’afficheront ici, avec votre place, votre partenaire et les points.</p> : (
            <>
              <Segmented<View> value={view} onChange={setView} options={[
                { value: 'year', label: `12 mois (${year.length})` }, { value: 'best', label: 'Meilleurs' }, { value: 'all', label: `Tous (${data.length})` },
              ]} />
              {shown.length === 0 ? <p style={mute}>Aucun tournoi à montrer ici.</p> : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {shown.map((r) => (
                    <li key={r.tournamentId}>
                      <a className="pm-row" href={clubUrl(r.club.slug, `/tournois/${r.tournamentId}`)}>
                        <span style={{ minWidth: 0 }}>
                          <span className="pm-name" style={{ ...text, display: 'block', fontWeight: 600 }}>{r.category}, {r.name}</span>
                          <span style={{ ...mute, display: 'block' }}>
                            {new Date(r.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Paris' })}, avec {r.partner}
                          </span>
                        </span>
                        <span style={{ ...mute, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          <strong style={{ display: 'block', fontFamily: th.fontDisplay, fontSize: 20, lineHeight: 1.2, color: th.text }}>{placeLabel(r.place)}{r.teams ? <span style={{ ...mute, fontWeight: 400 }}> sur {r.teams}</span> : null}</strong>
                          {r.points != null && `+${r.points.toLocaleString('fr-FR')} points`}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <p style={{ ...mute, fontSize: 13 }}>Seuls les tournois joués dans Palova figurent ici.</p>
            </>
          )}
    </section>
  );
}
