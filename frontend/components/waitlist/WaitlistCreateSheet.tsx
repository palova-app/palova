'use client';
import { useEffect, useState } from 'react';
import { api, ClubDetail } from '@/lib/api';
import type { WaitlistOverview, CreateWaitlistInput } from '@/lib/booking/waitlist';
import { waitlistError, requestStartInstant, formatRequestDate, formatRequestTime } from '@/lib/booking/waitlist';
import { localParts, todayInTz } from '@/lib/match/matchAlerts';
import { cancellationPolicyLabel } from '@/lib/booking/reservations';
import { SheetShell } from '@/components/ui/SheetShell';
import DateSelector from '@/components/booking/DateSelector';
import { durationLabel } from '@/lib/booking/duration';
import styles from './requests.module.css';
const NO_DOTS = new Set<string>();
export interface WaitlistInitial { startTime?: string; endTime?: string; sportKey?: string; matchId?: string }
export function WaitlistCreateSheet({ club, token, overview, initial = {}, onClose, onCreated }: {
  club: ClubDetail; token: string; overview: WaitlistOverview; initial?: WaitlistInitial;
  onClose: () => void; onCreated: () => void;
}) {
  const local = initial.startTime ? localParts(initial.startTime, club.timezone) : null;
  const [date, setDate] = useState(local?.date ?? todayInTz(club.timezone));
  const [from, setFrom] = useState(local?.hm ?? '19:00');
  const [selectedSport, setSport] = useState(initial.sportKey ?? overview.resources[0]?.sportKey ?? '');
  const sport = overview.resources.some(r => r.sportKey === selectedSport) ? selectedSport : overview.resources[0]?.sportKey ?? '';
  const resources = overview.resources.filter(r => r.sportKey === sport);
  const durations = [...new Set(resources.flatMap(r => r.durations))].sort((a,b) => a-b);
  const [selectedDuration, setDuration] = useState(initial.endTime && initial.startTime
    ? (Date.parse(initial.endTime) - Date.parse(initial.startTime)) / 60_000 : durations[0] ?? 90);
  const duration = durations.includes(selectedDuration) ? selectedDuration : durations[0] ?? 90;
  const [court, setCourt] = useState('');
  const [automatic, setAutomatic] = useState(false);
  const [notice, setNotice] = useState(overview.policy.minNoticeHours);
  const [price, setPrice] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.parse(overview.serverNow));
  useEffect(() => {
    const offset = Date.parse(overview.serverNow) - Date.now();
    const tick = window.setInterval(() => setNow(Date.now() + offset), 1000);
    return () => window.clearInterval(tick);
  }, [overview.serverNow]);
  const sports = [...new Map(overview.resources.map(r => [r.sportKey, r.sportName])).entries()];
  const instant = requestStartInstant(date,from,club.timezone);
  const cutoff = instant === null ? null : new Date(instant - notice * 3_600_000).toISOString();
  const cutoffLabel = cutoff ? formatRequestDate(cutoff,club.timezone) + ' à ' + formatRequestTime(cutoff,club.timezone) : null;
  const automaticPossible = !initial.matchId && overview.policy.automaticEnabled && overview.automaticAvailable;
  function change(fn: () => void) { setConsent(false); fn(); }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || automatic && !consent) return;
    setBusy(true); setError('');
    const input: CreateWaitlistInput = initial.matchId ? { matchId: initial.matchId }
      : { sportKey: sport, date, from, durationMinutes: duration, resourceIds: court ? [court] : [] };
    if (automatic) Object.assign(input, { automaticNoticeHours: notice, maxPriceCents: Math.round(Number(price) * 100), consent: true });
    try { await api.createWaitlist(club.slug, input, token); onCreated(); }
    catch (err) { setError(waitlistError(err)); } finally { setBusy(false); }
  }
  return <SheetShell appearance="reservation" label="Rejoindre une liste d’attente" onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={submit} className={styles.sheet}>
      <div className={styles.row + ' ' + styles.between}><span className={styles.eyebrow}>Nouvelle demande</span><button type="button" className={styles.button + ' ' + styles.quiet} onClick={onClose} disabled={busy} aria-label="Fermer">✕</button></div>
      <h2>{initial.matchId ? 'Une place dans cette partie.' : 'Votre prochain créneau.'}</h2>
      <p className={styles.hint}>L’inscription en attente ne constitue pas encore une réservation.</p>
      {initial.matchId && initial.startTime && <div className={styles.notice}>{formatRequestDate(initial.startTime,club.timezone)} · {formatRequestTime(initial.startTime,club.timezone)}{initial.endTime ? ' – ' + formatRequestTime(initial.endTime,club.timezone) : ''} · Une place dans cette partie</div>}
      {!initial.matchId && <>
        <div className={styles.field}><span>Date</span><DateSelector compact value={date} onChange={value => change(() => setDate(value))} days={30} openDates={NO_DOTS}/></div>
        <div className={styles.requestFields}>
          {sports.length > 1 && <label className={styles.field}>Sport<select value={sport} onChange={e => change(() => {
            setSport(e.target.value); setCourt(''); setDuration(overview.resources.find(r => r.sportKey === e.target.value)?.durations[0] ?? 90);
          })}>{sports.map(([key,name]) => <option key={key} value={key}>{name}</option>)}</select></label>}
          <label className={styles.field}>Heure de début<input type="time" value={from} required onChange={e => change(() => setFrom(e.target.value))}/></label>
          {durations.length > 1 && <label className={styles.field}>Durée<select value={duration} onChange={e => change(() => setDuration(Number(e.target.value)))}>{durations.map(d => <option key={d} value={d}>{durationLabel(d)}</option>)}</select></label>}
          <label className={styles.field}>Terrains acceptés<select value={court} onChange={e => change(() => setCourt(e.target.value))}><option value="">Tous les compatibles</option>{resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        </div>
        <p className={styles.hint}>Horaires du club · {club.timezone}. Tous les terrains compatibles augmentent vos possibilités.</p>
      </>}
      <label className={styles.choice}><input type="radio" name="request-mode" checked={!automatic} onChange={() => change(() => setAutomatic(false))}/>Je confirme moi-même<small>Une proposition avec {overview.policy.offerMinutes} minutes maximum pour répondre. À moins de {overview.policy.lastMinuteHours} h du début, la disponibilité reste ouverte à tous.</small></label>
      {automaticPossible && <label className={styles.choice}><input type="radio" name="request-mode" checked={automatic} onChange={() => change(() => setAutomatic(true))}/>Réserver automatiquement<small>Selon votre rang, votre budget et votre limite. Règlement au club selon ses conditions.</small></label>}
      {automatic && <>
        <div className={styles.formRow}><label className={styles.field}>Budget total maximum (€)<input type="number" min="0" max="1000" step="0.01" value={price} required onChange={e => change(() => setPrice(e.target.value))}/></label>
          <label className={styles.field}>Arrêter l’automatique<select value={notice} onChange={e => change(() => setNotice(Number(e.target.value)))}>{[...new Set([overview.policy.minNoticeHours,6,12,24,48].filter(h => h >= overview.policy.minNoticeHours))].map(h => <option key={h} value={h}>{h} h avant</option>)}</select></label></div>
        <div className={styles.notice}>{cutoffLabel ? 'Automatique jusqu’au ' + cutoffLabel + '.' : 'Vérifiez la date et l’heure choisies.'} Ensuite, vous devrez confirmer. Si une action de paiement est nécessaire, vous recevrez également une proposition manuelle.</div>
        <p className={styles.hint}>{cancellationPolicyLabel(club.cancellationCutoffHours, club.refundOnCancelWithinCutoff ?? false)} <a href="/cgv" target="_blank" rel="noreferrer">Consulter les conditions</a>.</p>
        <label className={styles.consent}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/><span>J’autorise la réservation du terrain le {date} à {from}, pendant {durationLabel(duration)}, pour {Number(price || 0).toFixed(2)} € maximum au total, jusqu’au {cutoffLabel} (heure du club). J’accepte les conditions de réservation et d’annulation du club.</span></label>
      </>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}><button type="button" className={styles.button + ' ' + styles.quiet} onClick={onClose} disabled={busy}>Annuler</button><button className={styles.button + ' ' + styles.primary} disabled={busy || !overview.policy.enabled || automatic && (!consent || !cutoff || Date.parse(cutoff) <= now)}>{busy ? 'Enregistrement…' : automatic ? 'Autoriser et rejoindre' : 'Rejoindre la liste'}</button></div>
    </form>
  </SheetShell>;
}
