'use client';
import type { ReactNode } from 'react';
import { LIVE } from '@/lib/tournament/tournamentTheme';
import { MyMatchCard } from '@/components/tournament/MyMatchCard';
import { SharePanel } from './SharePanel';
import { Glass } from './Glass';
import { LiveNow } from './LiveNow';
import type { MyTournamentDraw, PublicTournamentDraw, TournamentDetail } from '@/lib/api';

/** L'inscription et les paires restent ensemble ; le partage et les contacts occupent le rail. */
export function HomeTab({ t, mine, draw, now, registration, pairs, rail, shareUrl, shareText, onSeeDraw }: {
  t: TournamentDetail;
  mine: MyTournamentDraw | null;
  draw: PublicTournamentDraw | null;
  now: Date | null;
  registration: ReactNode;
  pairs?: ReactNode;
  rail: ReactNode;
  shareUrl?: string;
  shareText?: string;
  onSeeDraw: () => void;
}) {
  const live = mine?.upcoming?.startedAt != null;

  return (
    <div className="tp-home">
      <div className="tp-main">
        {mine && <Glass label="Votre match" rule={live ? LIVE : undefined}><MyMatchCard me={mine} bare /></Glass>}
        {registration}
        {draw && <LiveNow matches={draw.matches} now={now} onSeeAll={onSeeDraw} />}
        {t.description && (
          <section className="tp-panel tp-description">
            <h2>À propos du tournoi</h2>
            <p>{t.description}</p>
          </section>
        )}
        {pairs}
      </div>
      <aside className="tp-aside">
        <div className="tp-panel tp-rail">{rail}</div>
        {shareUrl && (
          <SharePanel url={shareUrl} shareText={shareText} qrTitle={`Page du tournoi ${t.name}`}
            hint="Scannez le code pour retrouver le tournoi sur votre téléphone." />
        )}
      </aside>
    </div>
  );
}
