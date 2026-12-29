'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { figure, meta } from '@/lib/tournament/tournamentTheme';
import { ARRIVAL_MARGIN_MIN, convocationInfo } from '@/lib/tournament/convocation';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { Glass } from './Glass';
import { frNumber } from './PairsTab';

/**
 * **« Votre convocation »** — l'heure du premier match, la seule chose que cherche un joueur la
 * veille. Elle laisse sa place à « Votre match » dès que le tournoi est lancé.
 */
export function ConvocationCard({ at, timezone, now, seed, weight }: {
  at: string; timezone: string; now: Date; seed: number | null; weight: number | null;
}) {
  const { th } = useTheme();
  const info = convocationInfo(at, timezone, now);
  if (!info) return null;
  return (
    <Glass label="Votre convocation">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
        <div>
          <div style={meta(th, 13.5)}>Votre convocation</div>
          <div style={{ ...figure(th, 42, 650), color: th.text, lineHeight: 1.1, marginTop: 4 }}>{info.heure}</div>
          <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 600, color: th.text, marginTop: 6 }}>
            Soyez là {ARRIVAL_MARGIN_MIN} minutes avant
          </div>
          <div style={{ ...meta(th, 13.5), marginTop: 2 }}>{info.jour}</div>
        </div>
        <div style={{ ...figure(th, 24, 650), color: th.text }}>{info.dans}</div>
      </div>
      {(seed != null || weight != null) && (
        <div style={{ ...meta(th, 13.5), display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
          {seed != null && <SeedBadge seed={seed} size={13} />}
          {weight != null && <span>Poids de la paire : {frNumber(weight)}</span>}
        </div>
      )}
      <p style={{ ...meta(th, 13), margin: '12px 0 0', lineHeight: 1.5 }}>
        Cet horaire peut changer en cas de désistement : vérifiez-le ici avant de partir.
      </p>
    </Glass>
  );
}
