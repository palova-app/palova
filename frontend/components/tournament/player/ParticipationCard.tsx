'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn } from '@/components/ui/atoms';
import { meta } from '@/lib/tournament/tournamentTheme';
import type { ParticipationAnswer } from '@/lib/tournament/participation';
import { Glass } from './Glass';

/**
 * **« Vous venez toujours ? »** — une réponse pour la paire, donnée par l'un ou l'autre.
 * ⚠️ Dire non ne désinscrit PAS (paiement, liste d'attente et tableau sont en jeu) : la carte le
 * dit, sinon le joueur se croit libéré de son inscription.
 */
export function ParticipationCard({ answer, partnerName, busy, onAnswer }: {
  answer: ParticipationAnswer | null; partnerName: string; busy: boolean;
  onAnswer: (a: ParticipationAnswer) => void;
}) {
  const { th } = useTheme();
  const [editing, setEditing] = useState(false);
  const asking = answer === null || editing;
  const say = (a: ParticipationAnswer) => { setEditing(false); onAnswer(a); };
  const title = asking ? 'Vous venez toujours ?' : answer === 'CONFIRMED' ? 'Vous serez là' : 'Vous ne venez pas';
  const text = asking ? `Une seule réponse suffit pour vous et ${partnerName}.`
    : answer === 'CONFIRMED' ? 'Le juge-arbitre compte sur votre paire.'
      : 'Le juge-arbitre est prévenu. Votre inscription reste en place tant qu’elle n’est pas annulée.';
  return (
    <Glass label="Votre venue">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px 20px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 18, fontWeight: 650, color: th.text }}>{title}</div>
          <div style={{ ...meta(th, 13.5), marginTop: 3, lineHeight: 1.5 }}>{text}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {asking ? (
            <>
              <Btn disabled={busy} onClick={() => say('CONFIRMED')}>Nous serons là</Btn>
              <Btn variant="surface" disabled={busy} onClick={() => say('DECLINED')}>Nous ne pouvons pas</Btn>
            </>
          ) : (
            <Btn variant="surface" disabled={busy} onClick={() => setEditing(true)}>Changer ma réponse</Btn>
          )}
        </div>
      </div>
    </Glass>
  );
}
