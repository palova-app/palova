'use client';
import { useState } from 'react';
import { Subscription } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';

const readable = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Message lisible pour les refus que le serveur peut opposer ici. */
function humanError(message: string): string {
  if (message === 'COMMITMENT_NOT_ENDED') {
    return "Votre engagement court encore : contactez le club pour un arrêt anticipé.";
  }
  return "L’arrêt n’a pas pu être enregistré. Réessayez dans un instant.";
}

/**
 * Arrêt d'un abonnement par l'abonné lui-même, en trois interactions (art. L215-1-1 : un
 * contrat souscrit en ligne doit pouvoir être résilié en ligne aussi simplement) : ouvrir,
 * choisir la date, confirmer.
 *
 * Le bouton n'est JAMAIS masqué, même sous engagement : on explique la borne, on ne cache
 * pas la sortie. La date proposée est bornée par `cancelFloor`, calculée par le serveur —
 * la recalculer ici finirait par opposer un engagement que la loi ne reconnaît plus.
 */
export function CancelSubscriptionPanel({ sub, onCancel }: {
  sub: Subscription;
  onCancel: (cancelAtIso: string) => Promise<void>;
}) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<'PERIOD_END' | 'ASAP'>('PERIOD_END');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (sub.cancelAt) {
    return (
      <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 4 }}>
        Cet abonnement prendra fin le {readable(sub.cancelAt)}.
      </div>
    );
  }

  // La fin de période est la sortie naturelle ; si la borne serveur la dépasse (engagement
  // en cours), c'est elle qui s'impose comme date la plus proche possible.
  const periodEnd = new Date(sub.expiresAt) >= new Date(sub.cancelFloor) ? sub.expiresAt : sub.cancelFloor;
  const engaged = !!sub.commitmentEndsAt && new Date(sub.commitmentEndsAt) > new Date();

  const label: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, fontFamily: th.fontUI,
    fontSize: 13, color: th.text, cursor: 'pointer', padding: '2px 0',
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        style={{
          border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer',
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: '2px 0',
          textDecoration: 'underline', alignSelf: 'flex-start',
        }}>
        Arrêter mon abonnement
      </button>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
      {err && <div style={dangerBanner(th)}>{err}</div>}

      {sub.freeExitSince ? (
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
          Vous pouvez arrêter votre abonnement quand vous le souhaitez, sans frais.
        </div>
      ) : engaged ? (
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
          Vous êtes engagé jusqu’au {readable(sub.commitmentEndsAt!)}.
        </div>
      ) : null}

      <label style={label}>
        <input type="radio" name={`when-${sub.id}`} checked={choice === 'PERIOD_END'}
          onChange={() => setChoice('PERIOD_END')} />
        À la fin de la période en cours ({readable(periodEnd)})
      </label>
      {periodEnd !== sub.cancelFloor && (
        <label style={label}>
          <input type="radio" name={`when-${sub.id}`} checked={choice === 'ASAP'}
            onChange={() => setChoice('ASAP')} />
          Dès que possible ({readable(sub.cancelFloor)})
        </label>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <Btn disabled={busy} onClick={async () => {
          setBusy(true); setErr(null);
          try { await onCancel(choice === 'PERIOD_END' ? periodEnd : sub.cancelFloor); }
          catch (e) { setErr(humanError((e as Error).message)); }
          finally { setBusy(false); }
        }}>Confirmer l’arrêt</Btn>
        <Btn variant="ghost" onClick={() => { setOpen(false); setErr(null); }}>Annuler</Btn>
      </div>
    </div>
  );
}
