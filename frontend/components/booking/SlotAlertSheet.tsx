'use client';
import { CSSProperties, useEffect, useMemo, useState } from 'react';
import { api, type SlotAlert } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { inkOn } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import DateSelector from '@/components/booking/DateSelector';
import { DateField } from '@/components/ui/DateField';
import { HourRangeGrid } from '@/components/ui/HourRangeGrid';
import { FacetChip } from '@/components/ui/FacetChip';
import { alertHourBounds, alertMarks, snapAlertWindow, todayInTz, nowHmInTz, isoWeekdayOf, daysRecapLabel, WEEKDAY_SHORT, pickHourMark } from '@/lib/match/matchAlerts';

interface Props {
  /** `alertHours` (servi par l'API) borne la grille de repères ; absent = repli 8h–23h. */
  club: { slug: string; timezone: string; alertHours?: { open: number; close: number } };
  token: string;
  initial: { date: string; from: string; to: string };
  /** Sport du créneau d'origine — ne sert QU'À décider du repli « chercher des joueurs ». */
  sportKey?: string;
  onClose: () => void;
  /** Reçoit l'alerte CRÉÉE : c'est elle que l'appelant surligne dans le panneau et nomme
   *  dans son accusé de réception — sans ça, la feuille se fermerait sans un mot. */
  onCreated: (alert: SlotAlert) => void;
  /** Bascule vers l'alerte de PARTIE, avec la même fenêtre. Padel uniquement. */
  onSwitchToMatchAlert?: () => void;
}

const SLOT_ALERT_ERRORS: Record<string, string> = {
  SLOT_ALERT_LIMIT_REACHED: 'Vous avez déjà 3 alertes ponctuelles actives. Supprimez-en une pour en créer une nouvelle.',
  RECURRING_SLOT_ALERT_LIMIT_REACHED: 'Vous avez déjà 2 alertes récurrentes actives. Supprimez-en une pour en créer une nouvelle.',
  ALERT_WINDOW_INVALID: 'Choisissez une plage horaire valide, dans le futur.',
  ALERT_DAYS_INVALID: 'Choisissez au moins un jour de la semaine.',
  ALERT_END_DATE_INVALID: 'Choisissez une date de fin valide (dans moins d\'un an).',
  MEMBERSHIP_BLOCKED: 'Votre accès à ce club est suspendu.',
  CLUB_NOT_FOUND: 'Club introuvable.',
};

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Aucun point apricot dans la bande de jours : ici tous les jours se valent. */
const NO_DOTS = new Set<string>();

// Plages type d'un joueur : un tap pose la bande entière sur la grille (bornes comprises).
const TIME_PRESETS: Array<{ label: string; from: string; to: string }> = [
  { label: 'Matin', from: '09:00', to: '12:00' },
  { label: 'Après-midi', from: '14:00', to: '18:00' },
  { label: 'Soir', from: '18:00', to: '21:00' },
  { label: 'Tard', from: '20:00', to: '22:00' },
];

/** 'YYYY-MM-DD' → « jeudi 3 août » (Date construite par parties : aucun décalage de fuseau). */
function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
}

const hourLabel = (hhmm: string) => `${hhmm.slice(0, 2)}h`;

/**
 * Feuille de création d'une alerte de CRÉNEAU (« prévenez-moi si un terrain se libère »).
 * Jumelle de `MatchAlertSheet`, dont elle reprend la grille de repères, les raccourcis
 * horaires et la bascule ponctuelle/récurrente — sans le bloc « Niveau » : on achète un
 * terrain, on ne rejoint pas des gens.
 * docs/superpowers/specs/2026-08-09-alerte-creneau-libere-design.md
 */
export function SlotAlertSheet({ club, token, initial, sportKey, onClose, onCreated, onSwitchToMatchAlert }: Props) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  // Bornes de la grille = horaires RÉELS du club. Figées à 8h–23h, elles rendaient
  // inatteignable tout créneau hors de cette plage : l'alerte se créait et restait muette.
  const bounds = useMemo(() => alertHourBounds(club.alertHours), [club.alertHours]);
  const marks = useMemo(() => alertMarks(bounds), [bounds]);
  // Raccourcis ramenés dans la grille : un préréglage qui déborde la fermeture poserait une
  // fenêtre dont une partie ne peut rien retenir.
  const presets = useMemo(
    () => TIME_PRESETS.map((p) => ({ ...p, ...snapAlertWindow(p.from, p.to, bounds) })),
    [bounds],
  );
  // La fenêtre arrive d'un créneau (±1 h, donc à la demie) ou d'un défaut : on l'aligne sur
  // les repères de la grille — l'arrondi ÉLARGIT toujours, jamais l'inverse.
  const snapped = useMemo(() => snapAlertWindow(initial.from, initial.to, bounds), [initial.from, initial.to, bounds]);
  const [date, setDate] = useState(initial.date);
  const [from, setFrom] = useState(snapped.from);
  const [to, setTo] = useState(snapped.to);
  // 1re borne tapée, en attente de la seconde (la grille n'affiche alors qu'un seul repère allumé).
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'once' | 'weekly'>('once');
  const [days, setDays] = useState<number[]>([]);
  const [endsAt, setEndsAt] = useState('');

  const selectMode = (m: 'once' | 'weekly') => {
    if (m === 'weekly' && days.length === 0) setDays([isoWeekdayOf(date)]);
    setMode(m);
  };
  const toggleDay = (d: number) => setDays((ds) => (ds.includes(d) ? ds.filter((x) => x !== d) : [...ds, d]));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Heures déjà passées, seulement le jour même : le serveur refuse une fenêtre dont la fin
  // est dans le passé. Le grisage n'a de sens qu'en mode ponctuel.
  const nowHm = mode === 'once' && date === todayInTz(club.timezone) ? nowHmInTz(club.timezone) : null;
  const isPastMark = (mark: string) => nowHm != null && mark <= nowHm;
  const allPast = marks.every(isPastMark);
  const windowPast = nowHm != null && to <= nowHm;

  // Tap sur un repère : résolution partagée avec MatchAlertSheet et le filtre « Quand » de
  // /parties (pickHourMark, lib/match/matchAlerts.ts).
  const pickMark = (mark: string) => {
    if (isPastMark(mark)) return;
    const next = pickHourMark(mark, pending, from, to, bounds);
    setFrom(next.from); setTo(next.to); setPending(next.pending);
  };

  const applyPreset = (p: { from: string; to: string }) => { setFrom(p.from); setTo(p.to); setPending(null); };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const body = mode === 'weekly'
        ? { recurring: true as const, daysOfWeek: [...days].sort((a, b) => a - b), from, to, endsAt: endsAt || null }
        : { date, from, to };
      onCreated(await api.createSlotAlert(club.slug, body, token));
    } catch (e) {
      setError(SLOT_ALERT_ERRORS[(e as Error).message] ?? 'Impossible de créer l’alerte pour le moment.');
    } finally { setBusy(false); }
  };

  const caption: CSSProperties = {
    display: 'block', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3,
    textTransform: 'uppercase', color: th.textMute, marginBottom: 8,
  };

  // M?me accent de club que la r?servation.
  const pill = (active: boolean, tint: string): CSSProperties => ({
    border: 'none', borderRadius: 999, cursor: 'pointer', fontFamily: th.fontUI,
    background: active ? tint : 'transparent',
    color: active ? inkOn(tint) : th.textMute,
    boxShadow: active ? 'none' : `inset 0 0 0 1px ${th.line}`,
    fontWeight: active ? 700 : 600,
    transition: 'background .15s, color .15s', WebkitTapHighlightColor: 'transparent',
  });

  return (
    <div role="dialog" aria-label="Créer une alerte de créneau" aria-modal="true" {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: th.bgElev, width: '100%', maxWidth: 480, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', borderRadius: 28, boxShadow: '0 14px 50px rgba(0,0,0,0.34)', boxSizing: 'border-box' }}>

        {/* En-tête « brume bleue » : identité + promesse de l'alerte. */}
        <div style={{ background: th.bgElev, padding: '16px 20px', display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          <div style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 13, background: th.accent + '14', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: 'none' }}>
            <Icon name="bell" size={22} color={th.accentInk} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 800, color: th.text, margin: 0, letterSpacing: -0.3 }}>Prévenez-moi</h2>
            <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '5px 0 0', lineHeight: 1.45 }}>
              On vous prévient dès que ce créneau se libère. Premier arrivé, premier servi.
            </p>
          </div>
        </div>

        <div style={{ padding: '0 20px 30px' }}>
          {/* Une fois (défaut) / Toutes les semaines — accent du club : c'est le premier choix
              de la feuille, celui qui change tout ce qui suit. */}
          <div role="group" aria-label="Fréquence" style={{ display: 'flex', gap: 7, marginBottom: 16 }}>
            {(['once', 'weekly'] as const).map((m) => {
              const active = mode === m;
              return (
                <button key={m} type="button" onClick={() => selectMode(m)} aria-pressed={active}
                  style={{ ...pill(active, th.accent), flex: 1, padding: '9px 14px', fontSize: 13.5 }}>
                  {m === 'once' ? 'Une fois' : 'Toutes les semaines'}
                </button>
              );
            })}
          </div>

          {mode === 'once' ? (
            <DateSelector compact value={date} onChange={(d) => { setDate(d); setPending(null); }} days={30} openDates={NO_DOTS} />
          ) : (
            <>
              <label style={caption}>Jours de la semaine</label>
              <div role="group" aria-label="Jours de la semaine" style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 4 }}>
                {WEEKDAYS.map((d) => (
                  <FacetChip key={d} label={WEEKDAY_SHORT[d]} tint={th.accent} active={days.includes(d)} onClick={() => toggleDay(d)} />
                ))}
              </div>
            </>
          )}

          {/* « Heure de début », pas « Créneau horaire » : ce qu'on borne ici, c'est l'heure à
              laquelle le créneau COMMENCE — sa durée n'entre pas en compte. Le récapitulatif
              juste dessous le dit en toutes lettres. */}
          <label style={{ ...caption, marginTop: 20 }}>Heure de début</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
            {presets.map((p) => (
              <FacetChip key={p.label} label={p.label} tint={th.accent}
                active={pending == null && from === p.from && to === p.to}
                onClick={() => applyPreset(p)} />
            ))}
          </div>

          {/* Grille de repères : on tape le début puis la fin, la plage se remplit en bande.
              4 colonnes FIXES — le nombre de repères dépend désormais des horaires du club,
              la dernière rangée peut donc être incomplète (c'est le prix d'une grille qui dit
              la vérité sur les heures réellement visables). */}
          <HourRangeGrid marks={marks} from={from} to={to} pending={pending} onPick={pickMark} isMarkDisabled={isPastMark} />

          <p data-testid="slot-alert-window-recap" style={{ fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.45, margin: '10px 0 0', color: pending != null ? th.accentInk : th.textMute }}>
            {/* La phrase énonce la RÈGLE, pas seulement la plage : « tout créneau qui commence
                entre X et Y ». Sans ça, « 18h → 19h » se lit comme « un créneau de 18h à 19h »
                et un créneau d'1 h 30 semble exclu — c'est l'ancienne lecture, celle qui
                laissait des alertes muettes. */}
            {mode === 'weekly'
              ? (days.length === 0
                  ? 'Choisissez au moins un jour de la semaine.'
                  : pending != null
                    ? `À partir de ${hourLabel(pending)} — touchez l’heure de fin.`
                    : `On vous prévient ${daysRecapLabel(days)}, pour tout créneau qui commence entre ${hourLabel(from)} et ${hourLabel(to)}.`)
              : (allPast
                  ? 'Plus d’heure disponible aujourd’hui — choisissez un autre jour.'
                  : pending != null
                    ? `À partir de ${hourLabel(pending)} — touchez l’heure de fin.`
                    : `On vous prévient le ${dayLabel(date)}, pour tout créneau qui commence entre ${hourLabel(from)} et ${hourLabel(to)}.`)}
          </p>

          {mode === 'weekly' && (
            <div style={{ marginTop: 20 }}>
              <label style={caption}>Jusqu&apos;au (optionnel)</label>
              <DateField value={endsAt} onChange={setEndsAt} min={todayInTz(club.timezone)}
                ariaLabel="Jusqu'au" width="100%" />
            </div>
          )}

          {error && (
            <div role="alert" style={{ marginTop: 14, background: `${th.accent}1f`, color: th.text, border: `1px solid ${th.accent}`, borderRadius: 12, padding: '10px 13px', fontFamily: th.fontUI, fontSize: 13, lineHeight: 1.4 }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
            <button type="button" onClick={onClose} disabled={busy}
              style={{ flex: 1, padding: '12px 14px', borderRadius: 999, border: `1px solid ${th.line}`, background: 'transparent', color: th.text, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, cursor: busy ? 'default' : 'pointer' }}>
              Annuler
            </button>
            <button type="button" onClick={submit} disabled={busy || (mode === 'once' && windowPast) || (mode === 'weekly' && days.length === 0)}
              style={{ flex: 2, padding: '12px 14px', borderRadius: 14, border: 'none', background: th.accent, color: th.onAccent, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, cursor: busy || windowPast ? 'default' : 'pointer', opacity: busy || windowPast ? 0.55 : 1, boxShadow: 'none' }}>
              {busy ? 'Création…' : 'Créer l’alerte'}
            </button>
          </div>

          {/* Repli vers l'AUTRE famille d'alertes. Padel uniquement (les parties ouvertes
              n'existent pas ailleurs). Ce lien est ce qui permet au tap sur un créneau pris de
              basculer sur l'alerte de créneau SANS supprimer l'accès à l'alerte de partie.
              ⚠️ Le libellé DOIT nommer la promesse, pas l'intention : « Vous voulez plutôt
              chercher des joueurs ? » supposait qu'on sache que ça pose une autre alerte —
              personne ne le devinait. Il reprend donc le verbe de l'en-tête (« On vous prévient
              dès qu'un TERRAIN se libère ») et n'en change que l'objet. */}
          {sportKey === 'padel' && onSwitchToMatchAlert && (
            <button type="button" onClick={onSwitchToMatchAlert} style={{
              display: 'block', margin: '14px auto 0', border: 'none', background: 'transparent',
              cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
              color: th.textMute, textDecoration: 'underline', textUnderlineOffset: 3,
            }}>
              Être prévenu quand une partie cherche des joueurs
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
