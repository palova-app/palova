'use client';
import { CSSProperties, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { DialogShell } from '@/components/ui/DialogShell';
import { WeekHoursEditor } from '@/components/admin/settings/WeekHoursEditor';
import { weeklySummary, type WeeklyHours } from '@/lib/booking/openingHours';
import { humanError } from '@/lib/errors';

interface Props {
  courtName: string;
  /** Horaires propres du terrain, ou null s'il hérite. */
  initial: WeeklyHours | null;
  /** Horaires du club — point de départ quand le terrain hérite encore. */
  clubHours: WeeklyHours | null;
  onSave: (v: WeeklyHours | null) => Promise<void>;
  onClose: () => void;
}

/**
 * Détache un terrain des horaires du club, ou l'y rattache. Monte le MÊME `WeekHoursEditor`
 * que l'onglet Réglages — pas une copie : ce composant n'a pas d'état propre.
 */
export function CourtHoursDialog({ courtName, initial, clubHours, onSave, onClose }: Props) {
  const { th } = useTheme();
  const [draft, setDraft] = useState<WeeklyHours | null>(initial ?? clubHours);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (value: WeeklyHours | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
      onClose();
    } catch (e) {
      setError(humanError(e));
    } finally {
      setSaving(false);
    }
  };

  const ghost: CSSProperties = {
    padding: '9px 14px', borderRadius: 999, background: 'transparent', color: th.textMute,
    border: `1px solid ${th.line}`, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600,
  };

  return (
    <DialogShell
      title={`Horaires — ${courtName}`}
      onClose={onClose}
      dirty={JSON.stringify(draft) !== JSON.stringify(initial ?? clubHours)}
      error={error}
      footer={(requestClose) => (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', width: '100%', flexWrap: 'wrap' }}>
          <button type="button" disabled={saving || !initial} onClick={() => submit(null)} style={ghost}>
            Revenir aux horaires du club
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            {/* ⚠️ requestClose, JAMAIS onClose : sinon « Annuler » jette la saisie sans un mot,
                alors que ✕, à 30 px de là, demande confirmation. */}
            <button type="button" onClick={requestClose} style={ghost}>Annuler</button>
            <button
              type="button" disabled={saving} onClick={() => submit(draft)}
              style={{ padding: '9px 16px', borderRadius: 999, background: th.accent, color: th.onAccent, border: 'none', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      )}
    >
      <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '0 0 4px' }}>
        Ces horaires ne concernent que cette ressource. Sans eux, elle suit ceux du club.
      </p>
      <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, margin: '0 0 14px' }}>
        Club : {weeklySummary(clubHours)}
      </p>
      <WeekHoursEditor value={draft} onChange={setDraft} />
    </DialogShell>
  );
}
