'use client';
import { CSSProperties, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { ExclusionPeriod, SeriesFreq, SeriesPreview } from '@/lib/api';
import { weekdayNoun } from '@/lib/booking/courtBlocks';
import { ExclusionPeriodsField } from '@/components/admin/ExclusionPeriodsField';
import { DateField } from '@/components/ui/DateField';
import { chipStyle, fieldLabel, fieldStyle, hintStyle } from '@/lib/theme/adminFormStyles';
import { ACCENTS } from '@/lib/theme/theme';

/** Les quatre rythmes, du plus serré au plus lâche. */
const FREQS: Array<{ value: SeriesFreq; label: string }> = [
  { value: 'DAILY', label: 'Chaque jour' },
  { value: 'WEEKLY', label: 'Chaque semaine' },
  { value: 'BIWEEKLY', label: 'Une semaine sur deux' },
  { value: 'MONTHLY', label: 'Chaque mois' },
];

/** Initiales des sept jours, convention Luxon 1=lundi..7=dimanche. */
const DAY_INITIALS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

export interface RecurrenceValue {
  freq: SeriesFreq;
  /** Jours cochés (Luxon 1..7) — n'a de sens qu'en WEEKLY/BIWEEKLY. */
  weekdays: number[];
  /** Fin par DATE ou par NOMBRE de séances. */
  endMode: 'DATE' | 'COUNT';
  endDate: string;
  endCount: number;
  excludedPeriods: ExclusionPeriod[];
  /** Dates décochées à la main dans l'aperçu. */
  skipDates: string[];
}

/**
 * Le rythme d'une série, et ce qu'il va produire.
 *
 * ⚠️ L'aperçu vient du SERVEUR (`adminPreviewSeries`), jamais d'un calcul local : les dates
 * affichées et celles qu'on écrira ensuite doivent sortir du même moteur, sinon le club décoche
 * une date et on en crée une autre. C'est la famille des « DEUX grilles jumelles ».
 *
 * ⚠️ Il REMPLACE l'`alert()` d'après-coup (« 3 ignorée(s) »), qui ne disait ni lesquelles ni
 * pourquoi et n'offrait rien à arbitrer : ici chaque date se lit, se nomme, et se décoche.
 */
export function CreateRecurrenceBlock({
  value, onChange, startTime, onPreview,
}: {
  value: RecurrenceValue;
  onChange: (next: RecurrenceValue) => void;
  /** L'heure de début, pour la phrase du récapitulatif. */
  startTime: string;
  /** Charge l'aperçu auprès du serveur. Absent = pas de bouton d'aperçu. */
  onPreview?: () => Promise<SeriesPreview>;
}) {
  const { th } = useTheme();
  const label: CSSProperties = fieldLabel(th);
  const hint: CSSProperties = hintStyle(th);
  const [preview, setPreview] = useState<SeriesPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const set = (patch: Partial<RecurrenceValue>) => {
    // ⚠️ Toute retouche du rythme PÉRIME l'aperçu : le garder affiché ferait lire des dates qui
    // ne sont plus celles qu'on créerait — pire qu'un aperçu absent.
    setPreview(null);
    onChange({ ...value, ...patch });
  };

  const byDays = value.freq === 'WEEKLY' || value.freq === 'BIWEEKLY';
  const toggleDay = (d: number) => {
    const on = value.weekdays.includes(d);
    // La sélection suit l'ORDRE des jours, jamais l'ordre des clics : sinon le récapitulatif se
    // réordonne sous les yeux du lecteur.
    const next = on ? value.weekdays.filter((x) => x !== d) : [...value.weekdays, d].sort((a, b) => a - b);
    if (next.length === 0) return; // au moins un jour : une série sans jour n'existe pas
    set({ weekdays: next });
  };

  const load = async () => {
    if (!onPreview) return;
    setLoading(true);
    setFailed(null);
    try { setPreview(await onPreview()); }
    catch (e) { setFailed(e instanceof Error ? e.message : 'Aperçu indisponible'); }
    finally { setLoading(false); }
  };

  const toggleDate = (date: string) => {
    const on = value.skipDates.includes(date);
    onChange({ ...value, skipDates: on ? value.skipDates.filter((d) => d !== date) : [...value.skipDates, date] });
    // ⚠️ On NE vide PAS l'aperçu ici : décocher une date est justement le geste qu'il sert à
    // rendre possible. Il reste affiché, la ligne change simplement d'état.
  };

  const when = value.freq === 'DAILY' ? 'Tous les jours'
    : value.freq === 'MONTHLY' ? 'Chaque mois, le même jour'
    : `${value.freq === 'BIWEEKLY' ? 'Une semaine sur deux' : 'Toutes les semaines'}, ${value.weekdays.map(weekdayNoun).join(' et ')}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <span style={label}>Rythme</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FREQS.map((f) => (
            <button key={f.value} type="button" aria-pressed={value.freq === f.value}
              onClick={() => set({ freq: f.value })} style={chipStyle(th, value.freq === f.value)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {byDays && (
        <div>
          <span style={label}>Jours</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {DAY_INITIALS.map((initial, i) => {
              const d = i + 1;
              const on = value.weekdays.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} aria-label={weekdayNoun(d)}
                  onClick={() => toggleDay(d)}
                  style={{ ...chipStyle(th, on), minWidth: 38, justifyContent: 'center', textAlign: 'center' }}>
                  {initial}
                </button>
              );
            })}
          </div>
          <div style={{ ...hint, marginTop: 6 }}>« Lundi et mercredi » est UNE série, pas deux.</div>
        </div>
      )}

      <div>
        <span style={label}>Jusqu&apos;où</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 9 }}>
          <button type="button" aria-pressed={value.endMode === 'DATE'} onClick={() => set({ endMode: 'DATE' })}
            style={chipStyle(th, value.endMode === 'DATE')}>Jusqu&apos;à une date</button>
          <button type="button" aria-pressed={value.endMode === 'COUNT'} onClick={() => set({ endMode: 'COUNT' })}
            style={chipStyle(th, value.endMode === 'COUNT')}>Un nombre de séances</button>
        </div>
        {value.endMode === 'DATE'
          ? <DateField value={value.endDate} onChange={(d) => set({ endDate: d })} />
          : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <input
                aria-label="Nombre de séances" type="number" min={1} max={60}
                value={value.endCount}
                onChange={(e) => set({ endCount: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}
                style={{ ...fieldStyle(th), width: 90 }}
              />
              <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>séances</span>
            </div>
          )}
        {/* ⚠️ « 12 séances » veut dire douze séances JOUÉES : une semaine de vacances au milieu ne
               doit pas en manger une, sinon le trimestre se termine une semaine trop tôt. */}
        {value.endMode === 'COUNT' && (
          <div style={{ ...hint, marginTop: 6 }}>
            Les semaines exclues ne comptent pas : {value.endCount} séances réellement jouées.
          </div>
        )}
      </div>

      <div style={{ ...hint, fontWeight: 600, color: th.text }}>{when} à {startTime}.</div>

      <ExclusionPeriodsField periods={value.excludedPeriods} onChange={(p) => set({ excludedPeriods: p })} />

      {onPreview && (
        <div>
          {!preview && (
            <button type="button" onClick={load} disabled={loading}
              style={{ ...chipStyle(th, false), cursor: loading ? 'default' : 'pointer' }}>
              {loading ? 'Calcul…' : 'Voir les dates'}
            </button>
          )}
          {failed && <div style={{ ...hint, marginTop: 7, color: th.danger }}>{failed}</div>}
          {preview && <PreviewList preview={preview} skipDates={value.skipDates} onToggle={toggleDate} onReload={load} />}
        </div>
      )}
    </div>
  );
}

/** Le détail de l'aperçu : une ligne par date, décochable. */
function PreviewList({ preview, skipDates, onToggle, onReload }: {
  preview: SeriesPreview;
  skipDates: string[];
  onToggle: (date: string) => void;
  onReload: () => void;
}) {
  const { th } = useTheme();
  // ⚠️ Le compte AFFICHÉ se recalcule sur les décochages faits depuis le chargement : celui du
  // serveur est celui d'un plan qu'on vient de modifier à l'écran.
  const willCreate = preview.rows.filter(
    (r) => (r.state === 'FREE' || r.state === 'CLOSED') && !skipDates.includes(r.date),
  ).length;

  return (
    <div style={{ marginTop: 10 }}>
      <div style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10,
        flexWrap: 'wrap', marginBottom: 8,
      }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.text }}>
          {willCreate} séance{willCreate > 1 ? 's' : ''} seront créées
        </span>
        <button type="button" onClick={onReload}
          style={{
            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
            fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, textDecoration: 'underline',
          }}>
          Recalculer
        </button>
      </div>
      {/* ⚠️ AUCUN `maxHeight` : le dialogue défile déjà, et deux zones défilantes imbriquées
          coupent la liste en HAUT comme en bas — vu en capture, invisible aux tests. Même
          règle que le sélecteur de membre de la Caisse, monté dans une feuille. */}
      <div style={{ border: `1px solid ${th.line}`, borderRadius: 12, background: th.surface2 }}>
        {preview.rows.map((r) => {
          const skipped = skipDates.includes(r.date);
          const locked = r.state === 'EXCLUDED' || r.state === 'TAKEN';
          const off = skipped || locked;
          return (
            <div key={r.date} style={{
              display: 'flex', alignItems: 'center', gap: 9, padding: '7px 11px',
              borderTop: `1px solid ${th.line}`, opacity: off ? 0.62 : 1,
            }}>
              {/* Une date ÉCARTÉE par une période, ou DÉJÀ VENDUE, ne se décoche pas : elle n'est
                  déjà pas dans ce qui sera créé. */}
              <button
                type="button"
                aria-label={`${r.date}${skipped ? ' — décochée' : ''}`}
                aria-pressed={!off}
                disabled={locked}
                onClick={() => onToggle(r.date)}
                style={{
                  width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                  border: `1.5px solid ${off ? th.line : ACCENTS.emerald}`,
                  background: off ? th.surface : ACCENTS.emerald,
                  cursor: locked ? 'default' : 'pointer',
                }}
              />
              <span style={{ fontFamily: th.fontMono, fontSize: 12.5, color: th.text, minWidth: 92 }}>{r.date}</span>
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, flex: 1 }}>
                {/* ⚠️ La ligne NOMME qui occupe la place — c'est tout l'objet de l'aperçu : un
                       « 3 ignorées » n'apprend rien à qui doit arbitrer. */}
                {r.state === 'TAKEN' ? `Déjà pris — ${r.conflict?.holderName ?? 'réservation'}`
                  : r.state === 'EXCLUDED' ? 'Écartée'
                  : r.state === 'CLOSED' ? `${r.startTime} → ${r.endTime} · fermé ce jour-là`
                  : `${r.startTime} → ${r.endTime}`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
