'use client';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { ClubDetail, FftSheet, LeaderboardMe, MyPadel, MyRating } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { clubBand } from '@/lib/theme/clubBand';
import { clubHasPadel } from '@/lib/booking/sport';
import { fftMonthLabel, fftRankLabel } from '@/lib/tournament/fftRanking';
import { clubPlace, mergeRanks, rankChange } from '@/lib/tournament/declaredRank';

/** LA page du niveau : tout le niveau Palova et tout le rang FFT. */
export const LEVEL_PATH = '/me/niveau';

export type Side = 'level' | 'fft';
export const sidePath = (side: Side) => (side === 'fft' ? `${LEVEL_PATH}?cote=fft` : LEVEL_PATH);
export type Place = { me: LeaderboardMe | null; total: number };

/**
 * « Le terrain » : mon niveau Palova d'un côté du filet, mon rang FFT de l'autre.
 *
 * ⚠️ LE lien unique vers la page Niveau (Club-house, /parties, accueil de palova.fr, et en tête
 * de /classement et de la page elle-même, où il fait passer d'un côté à l'autre). Ne pas refaire une rangée de lien à
 * côté : le joueur reconnaît le terrain d'une page à l'autre, c'est ce qui le rend trouvable.
 *
 * ⚠️ Sans licence, pas de rang FFT : le côté droit disparaît, sauf avec `full`.
 * ⚠️ À réserver aux connectés par l'appelant.
 */
export function RankCourt({ token, club = null, level = true, full = false, active, padel, sheet, place: givenPlace, onSide, style }: {
  token: string;
  club?: ClubDetail | null;
  /** Le club a coupé ou masqué son classement : pas de côté « niveau ». */
  level?: boolean;
  /** Montrer le côté FFT même sans licence connue. */
  full?: boolean;
  /** Le côté de la page où l'on est : la balle s'y pose. */
  active?: Side;
  /** Fiche déjà chargée par la page : le terrain suit alors chaque saisie. */
  padel?: MyPadel;
  /** Chiffres officiels et place au club déjà chargés par la page (`null` = il n'y en a pas). */
  sheet?: FftSheet | null;
  place?: Place | null;
  /** Sur la page Niveau : changer de côté sans recharger. */
  onSide?: (side: Side) => void;
  /** Espacement, porté ici pour ne laisser aucun vide quand il n'y a rien à montrer. */
  style?: CSSProperties;
}) {
  const { th } = useTheme();
  const showLevel = level && (!club || (club.levelSystemEnabled !== false && clubHasPadel(club)));
  const slug = showLevel ? club?.slug : undefined;
  const [own, setOwn] = useState<MyPadel | null>(null);
  const [ownSheet, setOwnSheet] = useState<FftSheet | null>(null);
  const [rating, setRating] = useState<MyRating | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [settled, setSettled] = useState(false);
  const given = !!padel;
  const placeGiven = givenPlace !== undefined;

  useEffect(() => {
    let live = true;
    // Chaque chiffre est facultatif : en panne, son côté garde son lien.
    const quiet = <T,>(call: () => Promise<T>, set: (v: T) => void) =>
      Promise.resolve().then(call).then((v) => { if (live && v) set(v); }).catch(() => {});
    Promise.all([
      // Ensemble : le rang déclaré ne doit pas s'afficher puis céder la place à l'officiel.
      given ? null : Promise.allSettled([Promise.resolve().then(() => api.getMyPadel(token)), Promise.resolve().then(() => api.getMyFftSheet(token))]).then(([mine, off]) => {
        if (!live) return;
        if (off.status === 'fulfilled') setOwnSheet(off.value.sheet);
        if (mine.status === 'fulfilled') setOwn(mine.value);
      }),
      showLevel ? quiet(() => api.getMyRating(token), setRating) : null,
      slug && !placeGiven ? quiet(() => api.getClubLeaderboard(slug, token, 'padel'), (b) => setPlace({ me: b.me, total: b.entries.length })) : null,
    ]).then(() => { if (live) setSettled(true); });
    return () => { live = false; };
  }, [token, given, placeGiven, showLevel, slug]);

  const data = padel ?? own;
  const official = sheet !== undefined ? sheet : ownSheet;
  const clubRank = placeGiven ? givenPlace : place;
  const showFft = full || !!official || !!data?.licensed;
  // Le terrain vide attend ses chiffres ; sans côté garanti, on attend de savoir.
  if (!showLevel && !showFft) return null;

  const ranks = mergeRanks(data?.ranks ?? [], official?.history ?? []);
  const last = official ? { month: official.month, rank: official.rank } : ranks[ranks.length - 1];
  const before = ranks[ranks.length - 2];
  const change = last && before ? rankChange(before.rank, last.rank) : null;
  const unrated = !!rating && rating.level == null;
  const late = !official && !!last && !!data && last.month !== data.current.month;

  const { band, bandTop } = clubBand({ ...th, mode: 'floodlit' });
  const text = { fontFamily: th.fontUI, color: '#fff' } as const;
  const half = (side: Side, label: string, value: ReactNode, detail: string) => (
    <Link key={side} href={sidePath(side)} className={`rc-half rc-${side}`} aria-current={active === side ? 'page' : undefined}
      onClick={onSide && ((e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); onSide(side); } })}>
      <span style={{ ...text, fontSize: 14, fontWeight: 600 }}>{label}</span>
      <span className="rc-value" style={{ ...text, fontFamily: th.fontDisplay }}>{value}</span>
      <span style={{ ...text, fontSize: 13.5, lineHeight: 1.35, opacity: 0.92 }}>{detail}</span>
    </Link>
  );

  const both = showLevel && showFft;
  const rest = both ? (active === 'level' ? 'rc-on-level' : active === 'fft' ? 'rc-on-fft' : '') : 'rc-single';
  return (
    <div style={style}>
      <nav aria-label="Mon niveau et mon rang" className={`rc ${rest}`}
        style={{ background: `linear-gradient(160deg, ${bandTop}, ${band})`, boxShadow: `inset 0 0 0 2px rgba(255,255,255,0.3), 0 14px 30px rgba(12,24,36,${th.mode === 'floodlit' ? 0.4 : 0.16})` }}>
        <style>{`
          .rc { position: relative; display: flex; overflow: hidden; border-radius: 10px; container-type: inline-size; }
          .rc-lines { position: absolute; inset: 0; width: 100%; height: 100%; }
          .rc-half { position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 6px;
            min-height: 176px; padding: 16px 14px 16px 18px; text-decoration: none; box-sizing: border-box; transition: background .2s ease; }
          .rc-half:focus-visible { outline: 3px solid #fff; outline-offset: -6px; border-radius: 10px; }
          .rc-value { font-size: 36px; font-weight: 700; letter-spacing: -0.8px; line-height: 1; word-spacing: .1em; font-variant-numeric: tabular-nums;
            margin-top: auto; } /* sous la ligne médiane, qui sinon barrerait le chiffre */
          .rc-word { display: block; font-size: 21px; letter-spacing: -0.4px; line-height: 1.15; word-spacing: 0; }
          .rc-tier { font-size: 15px; font-weight: 600; letter-spacing: 0; margin-left: 8px; white-space: nowrap; }
          .rc-ball { position: absolute; top: 18px; left: calc(50% - 7px); width: 14px; height: 14px; border-radius: 50%; pointer-events: none;
            background: ${ACCENTS.lime}; box-shadow: inset -2px -2px 3px rgba(12,24,36,.28), 0 3px 5px rgba(0,0,0,.35); transition: left .45s cubic-bezier(.3,1.2,.4,1); }
          .rc-on-level .rc-ball { left: calc(50% - 32px); }
          .rc-on-fft .rc-ball, .rc-single .rc-ball { left: calc(100% - 32px); }
          @container (min-width: 620px) {
            .rc-half { padding: 20px 24px 20px 28px; min-height: 204px; }
            .rc-value { font-size: 58px; letter-spacing: -1.4px; }
            .rc-word { font-size: 30px; letter-spacing: -0.8px; }
            .rc-tier { font-size: 18px; margin-left: 12px; }
          }
          @container (max-width: 480px) { .rc-tier { display: block; margin: 6px 0 0; font-size: 14px; line-height: 1.2; } }
          /* Un seul côté : pas de terrain à moitié vide, une bande basse sans ligne médiane. */
          .rc-single .rc-half { min-height: 0; gap: 12px; }
          .rc-single .rc-mid { display: none; }
          /* Le côté ouvert reste en pleine couleur, l'autre passe dans l'ombre. */
          .rc-on-level .rc-fft, .rc-on-fft .rc-level { background: rgba(6,16,30,.34); }
          @media (hover: hover) {
            .rc-half:hover { background: rgba(255,255,255,.07); }
            .rc-on-level .rc-fft:hover, .rc-on-fft .rc-level:hover { background: rgba(6,16,30,.16); }
            /* ⚠️ Là où la balle dit quel côté est OUVERT, elle ne suit pas la souris. */
            .rc:not(.rc-single, .rc-on-level, .rc-on-fft):has(.rc-level:hover) .rc-ball { left: calc(50% - 32px); }
            .rc:not(.rc-single, .rc-on-level, .rc-on-fft):has(.rc-fft:hover) .rc-ball { left: calc(100% - 32px); }
          }
          @media (prefers-reduced-motion: reduce) { .rc-ball, .rc-half { transition: none; } }
        `}</style>
        {/* Le tracé d'un terrain de padel : lignes de service à 6,95 m du filet, sur 10 m.
            Celle de gauche s'arrête au milieu : plus bas, elle barrerait le chiffre. */}
        <svg className="rc-lines" viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#fff" strokeWidth="2" opacity="0.15" fill="none">
            {['M30.5 0V50', 'M169.5 0V100', 'M30.5 50H169.5'].map((d, i) => <path key={d} d={d} className={i === 2 ? 'rc-mid' : undefined} vectorEffect="non-scaling-stroke" />)}
          </g>
          <path d="M100 0V100" stroke="#fff" strokeWidth="3" opacity="0.6" vectorEffect="non-scaling-stroke" />
        </svg>
        {showLevel && half('level', 'Niveau Palova',
          rating?.level != null
            ? <>{rating.level.toFixed(1).replace('.', ',')}<span className="rc-tier">{rating.tier}</span></>
            : <span className="rc-word">{settled ? 'À découvrir' : ' '}</span>,
          unrated ? 'Évaluez votre niveau' : club ? (clubRank?.me ? clubPlace(clubRank.me, clubRank.total) : 'Classement du club')
            : 'Voir mes statistiques')}
        {showFft && half('fft', official ? 'Rang FFT' : 'Rang FFT déclaré',
          last ? fftRankLabel(last.rank) : <span className="rc-word">{data ? 'À saisir' : ' '}</span>,
          late && data ? `Mettez à jour : ${fftMonthLabel(data.current.month)} est sorti`
            : change ? change.text
              : official ? `sur ${official.total.toLocaleString('fr-FR')} classés en France`
                : last ? `Déclaré par vous, ${fftMonthLabel(last.month)}` : 'Votre rang Ten’Up')}
        <span className="rc-ball" aria-hidden="true" />
      </nav>
    </div>
  );
}
