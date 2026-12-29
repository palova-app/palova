'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn } from '@/components/ui/atoms';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { ConvocationPlanBody, ConvocationRow, ConvocationsView } from '@/lib/api';
import { meta, rowRule } from '@/lib/tournament/tournamentTheme';
import { localHour } from '@/lib/tournament/convocation';
import { DrawPanel } from './DrawShell';

/**
 * Étape Convocations : une heure par paire, puis l'envoi.
 *
 * ⚠️ Proposer et corriger ne préviennent PERSONNE : les joueurs ne voient que l'heure envoyée.
 * L'écran le dit, sinon le J/A croit ses joueurs prévenus dès qu'il a posé les heures.
 * ⚠️ L'envoi ne vise que les paires dont l'heure est nouvelle ou a changé (`toSend`, calculé au
 * serveur) : après un désistement, on ne réécrit pas à tout le tournoi.
 */
export function DrawConvocationsStep({ view, busy, sent, onLoad, onPlan, onSetTime, onAsk, onSend }: {
  view: ConvocationsView | null;
  busy: boolean;
  /** Nombre de paires prévenues par le dernier envoi de cette visite. */
  sent: number | null;
  onLoad: () => void;
  onPlan: (body: ConvocationPlanBody) => void;
  onSetTime: (regId: string, at: string) => void;
  onAsk: (ask: boolean) => void;
  onSend: () => void;
}) {
  const { th } = useTheme();
  // `null` = pas touché : la valeur proposée par le serveur s'affiche.
  const [start, setStart] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<string | null>(null);
  const [courts, setCourts] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'plan' | 'send' | null>(null);
  useEffect(() => { onLoad(); }, [onLoad]);

  if (!view) return <p style={meta(th, 14)}>Chargement…</p>;

  const plan: ConvocationPlanBody = {
    start: start ?? view.defaults.start,
    matchMinutes: Number(minutes ?? view.defaults.matchMinutes),
    courts: Number(courts ?? view.defaults.courts),
  };
  const valid = plan.start !== '' && Number.isInteger(plan.matchMinutes) && plan.matchMinutes >= 5 && plan.matchMinutes <= 240
    && Number.isInteger(plan.courts) && plan.courts >= 1 && plan.courts <= 50;
  const toSend = view.rows.filter((r) => r.toSend);
  const missing = view.rows.filter((r) => r.at === null).length;
  const unreachable = view.rows.flatMap((r) => r.unreachable);
  const count = (a: ConvocationRow['answer']) => view.rows.filter((r) => (r.answer ?? null) === a).length;
  const hasTimes = view.rows.some((r) => r.at !== null);
  const paires = (n: number) => `${n} paire${n > 1 ? 's' : ''}`;

  const field: CSSProperties = {
    height: 42, borderRadius: 10, border: `1px solid ${th.line}`, background: th.surface, color: th.text,
    fontFamily: th.fontUI, fontSize: 16, padding: '0 10px', boxSizing: 'border-box',
    // L'icône du calendrier suit le thème : noire sur fond sombre, on ne la voyait pas.
    colorScheme: th.mode === 'floodlit' ? 'dark' : 'light',
  };
  const label: CSSProperties = { ...meta(th, 13), display: 'grid', gap: 5 };
  const text: CSSProperties = { ...meta(th, 13.5), margin: '0 0 12px', lineHeight: 1.5, maxWidth: '70ch' };

  return (
    <>
      <DrawPanel title="Présence des paires">
        <SwitchRow checked={view.askParticipation !== false} onChange={onAsk} disabled={busy}
          title="Demander aux paires si elles viennent"
          description="Un mail 6 jours avant le tournoi, puis un second 3 jours avant à celles qui n’ont pas répondu. Le juge-arbitre est prévenu dès qu’une paire se retire." />
        {view.rows.length > 0 && (
          <p style={{ ...text, margin: '12px 0 0', color: th.text }}>
            {count('CONFIRMED')} présente{count('CONFIRMED') > 1 ? 's' : ''} · {count('DECLINED')} absente{count('DECLINED') > 1 ? 's' : ''} · {count(null)} sans réponse
          </p>
        )}
      </DrawPanel>

      <DrawPanel title="Proposer les heures">
        <p style={text}>
          {view.drawn
            ? 'Les heures suivent l’ordre du tableau ; les paires exemptées sont convoquées après le premier tour. Après un nouveau tirage, proposez-les à nouveau.'
            : 'Le tirage n’est pas fait : toutes les paires seront convoquées au début. Faites d’abord le tirage pour étaler les arrivées.'}
        </p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={label}>Premier match
            <input type="datetime-local" value={plan.start} onChange={(e) => setStart(e.target.value)} style={field} />
          </label>
          <label style={label}>Durée d’un match (min)
            <input type="number" inputMode="numeric" min={5} max={240} value={minutes ?? view.defaults.matchMinutes}
              onChange={(e) => setMinutes(e.target.value)} style={{ ...field, width: 110 }} />
          </label>
          <label style={label}>Terrains
            <input type="number" inputMode="numeric" min={1} max={50} value={courts ?? view.defaults.courts}
              onChange={(e) => setCourts(e.target.value)} style={{ ...field, width: 90 }} />
          </label>
          <Btn variant="surface" disabled={busy || !valid || view.rows.length === 0}
            onClick={() => (hasTimes ? setConfirm('plan') : onPlan(plan))}>Proposer les heures</Btn>
        </div>
      </DrawPanel>

      <DrawPanel title={`Convocations · ${view.rows.length}`}>
        <p style={text}>
          {view.canSend
            ? 'Les joueurs ne voient que les heures envoyées. Vous pouvez corriger une heure sans les prévenir tout de suite.'
            : 'L’envoi n’est possible que pour un tournoi publié et pas encore terminé.'}
          {missing > 0 && hasTimes && ` ${paires(missing)} sans heure.`}
        </p>
        {/* Au-dessus de la liste, pas dans l'en-tête : sur un grand écran, il partait au bord
            droit, à un mètre des paires qu'il concerne. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px 14px', flexWrap: 'wrap', marginBottom: 12 }}>
          <Btn disabled={busy || !view.canSend || toSend.length === 0} onClick={() => setConfirm('send')}>
            {toSend.length > 0 ? `Envoyer à ${paires(toSend.length)}` : 'Envoyer les convocations'}
          </Btn>
          {view.canSend && hasTimes && toSend.length === 0 && (
            <span style={meta(th, 13.5)}>Personne à prévenir pour l’instant.</span>
          )}
        </div>
        {sent != null && (
          <p role="status" style={{ ...text, color: th.text, fontWeight: 600 }}>Envoi lancé pour {paires(sent)}.</p>
        )}
        {unreachable.length > 0 && (
          <p style={{ ...text, color: th.text }}>
            Sans adresse mail, à prévenir vous-même ou par leur coéquipier : {unreachable.join(', ')}.
          </p>
        )}
        {view.rows.length === 0 && <p style={text}>Aucune paire confirmée pour l’instant.</p>}
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxWidth: 760 }}>
          {view.rows.map((r, i) => (
            // ⚠️ La clé porte l'heure : après un recalcul, le champ repart de la valeur du serveur.
            <TimeRow key={`${r.regId}-${r.at}`} row={r} last={i === view.rows.length - 1} field={field}
              disabled={busy} onSetTime={onSetTime} />
          ))}
        </ul>
      </DrawPanel>

      {confirm === 'plan' && (
        <ConfirmDialog title="Remplacer les heures ?"
          message="Toutes les heures posées, corrections comprises, seront recalculées. Personne n’est prévenu tant que vous n’envoyez pas."
          confirmLabel="Remplacer"
          onConfirm={() => { setConfirm(null); onPlan(plan); }} onCancel={() => setConfirm(null)} />
      )}
      {confirm === 'send' && (
        <ConfirmDialog title="Envoyer les convocations ?"
          message={`Les joueurs de ${paires(toSend.length)} recevront un mail et une notification. Les paires déjà prévenues, dont l’heure n’a pas changé, ne reçoivent rien.`}
          confirmLabel="Envoyer"
          onConfirm={() => { setConfirm(null); onSend(); }} onCancel={() => setConfirm(null)} />
      )}
    </>
  );
}

function TimeRow({ row, last, field, disabled, onSetTime }: {
  row: ConvocationRow; last: boolean; field: CSSProperties; disabled: boolean;
  onSetTime: (regId: string, at: string) => void;
}) {
  const { th } = useTheme();
  const [draft, setDraft] = useState(row.at ?? '');
  const names = row.players.join(' / ');
  const status = row.answer === 'DECLINED' ? 'Ne vient pas'
    : row.at === null ? 'Sans heure'
    : !row.toSend ? 'Prévenue'
      : row.sentFor ? `À prévenir : annoncé ${localHour(row.sentFor)}` : 'À prévenir';
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: '8px 14px', flexWrap: 'wrap', padding: '10px 0', ...rowRule(th, last) }}>
      <input type="datetime-local" aria-label={`Heure de ${names}`} value={draft} disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        // À la SORTIE du champ : une heure à moitié tapée n'est pas une heure.
        onBlur={() => { if (draft && draft !== row.at) onSetTime(row.regId, draft); }}
        style={field} />
      <span style={{ flex: '1 1 200px', minWidth: 0, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text }}>{names}</span>
      <span style={{ ...meta(th, 13), color: row.toSend || row.answer === 'DECLINED' ? th.text : th.textMute }}>
        {row.answer === 'CONFIRMED' && 'Présente · '}{status}
      </span>
    </li>
  );
}
