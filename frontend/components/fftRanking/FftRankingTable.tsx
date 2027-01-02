'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { FftEntryView, FftListRow, FftRankingList } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { Btn, Field, Segmented, SelectField } from '@/components/ui/atoms';
import { fftLeagueLabel, fftMonthLabel } from '@/lib/tournament/fftRanking';
import { FftTrend } from './FftTrend';

type Sex = 'MALE' | 'FEMALE';
type Filters = { sex: Sex; month: string; league: string; page: number };
const nb = (n: number) => n.toLocaleString('fr-FR');
/** « +2823 » → « ▲ +2 823 » : la flèche double la couleur. */
const evoText = (e: string) => {
  const n = Number(e.slice(1));
  if (!/^[+-]\d+$/.test(e)) return '—';
  return e[0] === '+' ? `▲ +${nb(n)}` : `▼ −${nb(n)}`;
};

/**
 * Le classement FFT de toute la France, à filtrer.
 * Club et points n'apparaissent que si la source les donne. ⚠️ Ne pas renvoyer les points d'un
 * fichier où ils ne suivent pas le rang.
 */
export function FftRankingTable({ token }: { token: string }) {
  const { th } = useTheme();
  const wide = useIsDesktop(760);
  // `null` = on ne sait pas encore quelle liste ouvrir (celle du joueur) : rien n'est demandé avant.
  const [filters, setFilters] = useState<Filters | null>(null);
  const [q, setQ] = useState('');
  const query = useDebouncedValue(q.trim(), 300);
  const [me, setMe] = useState<FftEntryView | null>(null);
  const [mySex, setMySex] = useState<Sex>('MALE');
  const [data, setData] = useState<FftRankingList | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    let live = true;
    Promise.all([api.getMyProfile(token).catch(() => null), api.getMyFftRanking(token).catch(() => null)]).then(([p, r]) => {
      if (!live) return;
      const sex: Sex = p?.sex === 'FEMALE' ? 'FEMALE' : 'MALE';
      setMySex(sex);
      if (r?.state.kind === 'LINKED') setMe(r.state.entry);
      setFilters({ sex, month: '', league: '', page: 1 });
    });
    return () => { live = false; };
  }, [token]);

  useEffect(() => {
    if (!filters) return;
    const n = ++asked.current; // une réponse lente ne doit pas écraser la suivante
    api.getFftRankingList({ ...filters, q: query }, token)
      .then((d) => { if (n === asked.current) { setData(d); setFailed(null); } })
      .catch((e) => { if (n === asked.current) setFailed((e as Error).message); });
  }, [filters, query, token]);

  const text = { fontFamily: th.fontUI, fontSize: 14, color: th.text } as const;
  const mute = { ...text, fontSize: 13.5, color: th.textMute, margin: 0, lineHeight: 1.5 } as const;
  // Le compte de démo est ouvert à tous : il ne lit pas une liste de vraies personnes.
  if (failed === 'FFT_LIST_NOT_IN_DEMO') return <p style={mute}>Le classement national n’est pas montré dans la démo.</p>;
  if (failed) return <div style={dangerBanner(th)}>Le classement ne répond pas pour le moment. Réessayez dans un instant.</div>;
  if (!filters || !data) return <p style={mute} role="status">Chargement du classement…</p>;
  if (data.months.length === 0) return <p style={mute}>Le classement national n’est pas encore disponible dans Palova.</p>;

  const set = (patch: Partial<Filters>) => setFilters({ ...filters, page: 1, ...patch });
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const from = (data.page - 1) * data.pageSize + 1;
  const isMe = (r: FftListRow) => !!me && r.lastName === me.lastName && r.firstName === me.firstName && r.league === me.league;
  const showMe = () => { if (me) { setQ(`${me.lastName} ${me.firstName}`); set({ sex: mySex, league: '', month: '' }); } };

  const withClub = data.rows.some((r) => r.club);
  const withPoints = data.rows.some((r) => r.points != null);
  const place = (r: FftListRow) => (withClub ? r.club || '—' : fftLeagueLabel(r.league));

  const th_ = { ...text, fontSize: 12, fontWeight: 600, color: th.textMute, textAlign: 'left', padding: '12px 10px', whiteSpace: 'nowrap', borderBottom: `1px solid ${th.line}` } as const;
  const td = { ...text, padding: '12px 10px', borderBottom: `1px solid ${th.line}`, verticalAlign: 'middle' } as const;
  const num = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;
  const evo = (e: string) => (
    <span style={{ ...num, fontSize: 13.5, fontWeight: 600, color: e.startsWith('+') ? th.successInk : e.startsWith('-') ? th.danger : th.textMute }}>
      {evoText(e)}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...cardStyle(th), padding: 16, display: 'grid', gap: 12, alignItems: 'end', gridTemplateColumns: wide ? '190px 1fr 1fr 1.4fr' : '1fr' }}>
        <div>
          <Segmented<Sex> value={filters.sex} onChange={(sex) => set({ sex, month: '', league: '' })}
            options={[{ value: 'MALE', label: 'Hommes' }, { value: 'FEMALE', label: 'Femmes' }]} />
        </div>
        <SelectField label="Mois" value={filters.month || data.month || ''} onChange={(month) => set({ month })}>
          {data.months.map((m) => <option key={m} value={m}>{fftMonthLabel(m)}</option>)}
        </SelectField>
        <SelectField label="Ligue" value={filters.league} onChange={(league) => set({ league })}>
          <option value="">France entière</option>
          {data.leagues.map((l) => <option key={l} value={l}>{fftLeagueLabel(l)}</option>)}
        </SelectField>
        <div>
          <Field label="Nom du joueur" value={q} onChange={(v) => { setQ(v); set({}); }} placeholder="Nom ou prénom" icon="search" />
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <p style={mute} role="status">
          {data.total === 0 ? 'Aucun joueur ne correspond.'
            : `${nb(from)} à ${nb(from + data.rows.length - 1)} sur ${nb(data.total)} joueur${data.total > 1 ? 's' : ''}, classement ${/^[ao]/.test(fftMonthLabel(data.month!)) ? 'd’' : 'de '}${fftMonthLabel(data.month!)}`}
        </p>
        {me && <Btn variant="surface" onClick={showMe} style={{ height: 38, fontSize: 13.5 }}>Voir ma place</Btn>}
      </div>

      {data.rows.length > 0 && (
        <div style={{ ...cardStyle(th), padding: wide ? '4px 12px' : '4px 6px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th scope="col" style={th_}>Rang</th>
                {wide && <th scope="col" style={th_}>Évolution</th>}
                <th scope="col" style={th_}>Joueur</th>
                {wide && <th scope="col" style={th_}>{withClub ? 'Club' : 'Ligue'}</th>}
                {wide && withPoints && <th scope="col" style={{ ...th_, textAlign: 'right' }}>Points</th>}
                {wide && <th scope="col" style={{ ...th_, textAlign: 'right' }}>Tournois</th>}
                <th scope="col" style={th_}>Tendance</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => {
                const mine = isMe(r);
                return (
                  <tr key={`${data.page}-${i}`} style={{ background: mine ? th.surface2 : undefined }}>
                    <td style={{ ...td, ...num, fontWeight: 700, fontSize: 15.5 }}>
                      {nb(r.rank)}
                      {!wide && <div>{evo(r.evolution)}</div>}
                    </td>
                    {wide && <td style={td}>{evo(r.evolution)}</td>}
                    <td style={{ ...td, fontWeight: 600 }}>
                      {r.firstName} {r.lastName}{mine && <span style={{ color: th.textMute, fontWeight: 600 }}> · vous</span>}
                      {!wide && <div style={{ ...mute, fontWeight: 400, fontSize: 12.5 }}>{place(r)} · {withPoints && r.points != null ? `${nb(r.points)} pts · ` : ''}{r.tournaments} tournoi{r.tournaments > 1 ? 's' : ''}</div>}
                    </td>
                    {wide && <td style={{ ...td, color: th.textMute }}>{place(r)}</td>}
                    {wide && withPoints && <td style={{ ...td, ...num, textAlign: 'right', fontWeight: 600 }}>{r.points == null ? '—' : nb(r.points)}</td>}
                    {wide && <td style={{ ...td, ...num, textAlign: 'right' }}>{r.tournaments}</td>}
                    <td style={td}><FftTrend history={r.history} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages du classement" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <Btn variant="surface" disabled={data.page <= 1} onClick={() => set({ page: data.page - 1 })} style={{ height: 40, fontSize: 13.5 }}>Précédents</Btn>
          <span style={{ ...mute, ...num }}>Page {nb(data.page)} sur {nb(pages)}</span>
          <Btn variant="surface" disabled={data.page >= pages} onClick={() => set({ page: data.page + 1 })} style={{ height: 40, fontSize: 13.5 }}>Suivants</Btn>
        </nav>
      )}
      <p style={{ ...mute, fontSize: 12.5 }}>Courbe : le rang mois par mois. Quand elle monte, le joueur progresse.</p>
    </div>
  );
}
