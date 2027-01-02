'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ClubDetail, FftSheet, MyPadel, MyProfile } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { FftRankingTable } from '@/components/fftRanking/FftRankingTable';
import { MyFftRanking } from '@/components/fftRanking/MyFftRanking';
import { rankFigures, rankLines } from '@/lib/tournament/declaredRank';
import { LevelSide } from './LevelSide';
import { MyPadelPanel } from './MyPadelPanel';
import { Palmares } from './Palmares';
import { RankCourt, sidePath, type Place, type Side } from './RankCourt';
import { RankSheet } from './RankSheet';

const sideAsked = (): Side => (new URLSearchParams(window.location.search).get('cote') === 'fft' ? 'fft' : 'level');

/**
 * La page Niveau : le terrain, mes chiffres et mes places, puis le côté choisi EN ENTIER, avec
 * son classement directement dessus. Le terrain sert d'interrupteur : la balle passe le filet.
 * `level` / `fft` : ce que le club permet (niveau coupé, club sans padel).
 */
export function LevelPage({ token, club, level, fft }: { token: string; club: ClubDetail | null; level: boolean; fft: boolean }) {
  const { th } = useTheme();
  const [side, setSide] = useState<Side | null>(null);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [licence, setLicence] = useState<string | null>(null);
  const [padel, setPadel] = useState<MyPadel | null>(null);
  const [sheet, setSheet] = useState<FftSheet | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [ready, setReady] = useState(false);
  /** Un niveau réévalué : le terrain relit le sien. */
  const [calibrations, setCalibrations] = useState(0);
  const slug = club?.slug;

  useEffect(() => {
    const read = () => setSide(sideAsked());
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  useEffect(() => {
    let live = true;
    const keep = <T,>(p: Promise<T>, set: (v: T) => void) => p.then((v) => { if (live) set(v); }).catch(() => {});
    Promise.all([
      keep(api.getMyProfile(token), setProfile),
      fft ? keep(api.getMyPadel(token), setPadel) : null,
      fft ? keep(api.getMyFftSheet(token), (r) => setSheet(r.sheet)) : null,
      slug && level ? keep(api.getClubLeaderboard(slug, token, 'padel'), (b) => setPlace({ me: b.me, total: b.entries.length })) : null,
      slug ? keep(api.getMyClubMembership(slug, token), (m) => setLicence(m?.membershipNo || null)) : null,
    ]).then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [token, slug, level, fft]);

  const shown: Side | null = !level ? 'fft' : !fft ? 'level' : side;
  // Arrivée par « Voir tout le classement ».
  useEffect(() => {
    if (ready && shown === 'fft' && window.location.hash === '#france') document.getElementById('france')?.scrollIntoView();
  }, [ready, shown]);

  const mute = { fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0, lineHeight: 1.5 } as const;
  const head = (
    <div>
      <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 26, color: th.text, margin: 0, letterSpacing: -0.4 }}>Mon niveau</h1>
      {profile && <p style={{ ...mute, marginTop: 4 }}>{[`${profile.firstName} ${profile.lastName}`, club?.name, licence && `licence ${licence}`].filter(Boolean).join(', ')}</p>}
    </div>
  );
  if (!ready || !shown) return <>{head}<p style={{ ...mute, marginTop: 16 }} role="status">Chargement de votre niveau…</p></>;

  const choose = (next: Side) => { setSide(next); window.history.pushState(null, '', sidePath(next)); };
  const link = <MyFftRanking withList={false} onChange={() => { api.getMyFftSheet(token).then((r) => setSheet(r.sheet)).catch(() => {}); }} />;
  const down = <div style={dangerBanner(th)}>Votre fiche ne répond pas pour le moment. Réessayez dans un instant.</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {head}
      {fft && <RankCourt key={calibrations} token={token} club={club} level={level} full active={shown} padel={padel ?? undefined} sheet={sheet} place={place} onSide={choose} />}
      <RankSheet figures={fft ? rankFigures(padel?.ranks ?? [], sheet) : []} lines={rankLines(sheet, club && { name: club.name, ...(place ?? { me: null, total: 0 }) })} />

      {shown === 'level' ? (profile ? <LevelSide token={token} club={club} profile={profile} onCalibrated={() => setCalibrations((n) => n + 1)} /> : down) : (
        <>
          {/* Fiche pas encore trouvée : la retrouver passe d'abord. Trouvée : ses chiffres sont en
              haut, il ne reste que « Ce n'est pas moi », tout en bas. */}
          {!sheet && link}
          {padel ? <MyPadelPanel token={token} data={padel} onData={setPadel} official={sheet?.history ?? null} /> : down}
          <Palmares token={token} />
          <section id="france" aria-label="Classement national" style={{ display: 'flex', flexDirection: 'column', gap: 12, scrollMarginTop: 130 }}>
            <h2 style={{ fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 600, letterSpacing: -0.3, color: th.text, margin: '10px 0 0' }}>Classement FFT en France</h2>
            <FftRankingTable token={token} />
          </section>
          {sheet && link}
        </>
      )}
    </div>
  );
}
