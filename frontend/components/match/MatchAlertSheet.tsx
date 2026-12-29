'use client';
import { CSSProperties, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { ClubDetail, MatchAlert } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { inkOn } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import DateSelector from '@/components/booking/DateSelector';
import { DateField } from '@/components/ui/DateField';
import { HourRangeGrid } from '@/components/ui/HourRangeGrid';
import { FacetChip, FacetGroup } from '@/components/ui/FacetChip';
import { LevelRangeSlider } from '@/components/player/LevelRangeSlider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { alertHourBounds, alertMarks, snapAlertWindow, todayInTz, nowHmInTz, isoWeekdayOf, daysRecapLabel, WEEKDAY_SHORT, pickHourMark } from '@/lib/match/matchAlerts';

interface Props {
  /** `alertHours` (servi par l'API) borne la grille de repères ; absent = repli 8h–23h. */
  club: Pick<ClubDetail, 'slug' | 'timezone'> & Partial<Pick<ClubDetail, 'alertHours'>>;
  token: string;
  initial: { date: string; from: string; to: string };
  onClose: () => void;
  /** Reçoit l'alerte CRÉÉE : l'appelant la surligne dans le panneau et la nomme dans son
   *  accusé de réception (cf. `SlotAlertSheet`, même contrat). */
  onCreated: (alert: MatchAlert) => void;
}

const ALERT_ERRORS: Record<string, string> = {
  ALERT_LIMIT_REACHED: 'Vous avez déjà 3 alertes ponctuelles actives. Supprimez-en une pour en créer une nouvelle.',
  RECURRING_ALERT_LIMIT_REACHED: 'Vous avez déjà 2 alertes récurrentes actives. Supprimez-en une pour en créer une nouvelle.',
  ALERT_WINDOW_INVALID: 'Choisissez une plage horaire valide, dans le futur.',
  ALERT_DAYS_INVALID: 'Choisissez au moins un jour de la semaine.',
  ALERT_END_DATE_INVALID: 'Choisissez une date de fin valide (dans moins d\'un an).',
  MEMBERSHIP_BLOCKED: 'Votre accès à ce club est suspendu.',
  CLUB_NOT_FOUND: 'Club introuvable.',
};

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

// Plages type d'un joueur : un tap pose la bande entière sur la grille (bornes comprises).
const TIME_PRESETS: Array<{ label: string; from: string; to: string }> = [
  { label: 'Matin', from: '09:00', to: '12:00' },
  { label: 'Après-midi', from: '14:00', to: '18:00' },
  { label: 'Soir', from: '18:00', to: '21:00' },
  { label: 'Tard', from: '20:00', to: '22:00' },
];

/** Aucun point apricot dans la bande de jours : ici tous les jours se valent (pas de dispo à signaler). */
const NO_DOTS = new Set<string>();

/** 'YYYY-MM-DD' → « jeudi 3 août » (Date construite par parties : aucun décalage de fuseau). */
function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
}

const hourLabel = (hhmm: string) => `${hhmm.slice(0, 2)}h`;

export function MatchAlertSheet({ club, token, initial, onClose, onCreated }: Props) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  // Bornes de la grille = horaires RÉELS du club (cf. `SlotAlertSheet`, même correctif) :
  // figées à 8h–23h, elles laissaient les parties matinales hors d'atteinte, en silence.
  const bounds = useMemo(() => alertHourBounds(club.alertHours), [club.alertHours]);
  const marks = useMemo(() => alertMarks(bounds), [bounds]);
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
  // Club sans classement : le critère de niveau d'une alerte est INOPÉRANT côté serveur
  // (`matchAndNotify` la traite comme ouverte à tous) — l'offrir serait un filtre mensonger.
  const levelEnabled = useLevelSystemEnabled();
  // Jauge de niveau optionnelle : OFF = « à mon niveau » (niveau calculé côté serveur).
  const [limitLevel, setLimitLevel] = useState(false);
  const [lvlMin, setLvlMin] = useState(3);
  const [lvlMax, setLvlMax] = useState(6);
  // Une fois (défaut) / Toutes les semaines. La bascule vers weekly pré-coche le jour de la
  // date déjà choisie (initial ou modifiée par l'utilisateur) — le geste « mon créneau favori »
  // depuis une vignette de Réserver ne coûte alors qu'un tap de plus.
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
  // est dans le passé (`ALERT_WINDOW_INVALID`) — autant l'éteindre avant de la proposer.
  // Le grisage « heure déjà passée » n'a de sens qu'en mode ponctuel — une règle récurrente
  // n'est pas ancrée à « aujourd'hui ».
  const nowHm = mode === 'once' && date === todayInTz(club.timezone) ? nowHmInTz(club.timezone) : null;
  const isPastMark = (mark: string) => nowHm != null && mark <= nowHm;
  const allPast = marks.every(isPastMark);
  const windowPast = nowHm != null && to <= nowHm;

  // Tap sur un repère : résolution partagée avec SlotAlertSheet et le filtre « Quand » de
  // /parties (pickHourMark, lib/match/matchAlerts.ts) — 1er tap = ancre, 2e = autre borne (ordre
  // libre), deux fois le même repère = fenêtre d'une heure.
  const pickMark = (mark: string) => {
    if (isPastMark(mark)) return;
    const next = pickHourMark(mark, pending, from, to, bounds);
    setFrom(next.from); setTo(next.to); setPending(next.pending);
  };

  const applyPreset = (p: { from: string; to: string }) => { setFrom(p.from); setTo(p.to); setPending(null); };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const level = levelEnabled && limitLevel ? { targetLevelMin: lvlMin, targetLevelMax: lvlMax } : {};
      const body = mode === 'weekly'
        ? { recurring: true as const, daysOfWeek: [...days].sort((a, b) => a - b), from, to, endsAt: endsAt || null, ...level }
        : { date, from, to, ...level };
      onCreated(await api.createMatchAlert(club.slug, body, token));
    } catch (e) {
      setError(ALERT_ERRORS[(e as Error).message] ?? 'Impossible de créer l’alerte pour le moment.');
    } finally { setBusy(false); }
  };

  const caption: CSSProperties = {
    display: 'block', fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3,
    textTransform: 'uppercase', color: th.textMute, marginBottom: 8,
  };

  // DEUX familles de couleur sur la feuille, chacune porteuse d'un sens :
  //   • emerald (`FILTER_TINTS.quand`) = « quand », donc les jours de la semaine ET les
  //     raccourcis horaires : même question, donc même teinte (doctrine FacetChip) ;
  //   • accent du club = la fréquence, la fenêtre qu'on compose (grille), le niveau et la CTA.
  // Sortir les raccourcis horaires de l'accent suffit à défaire l'empilement de bleus qui
  // saturait la feuille — ils échoient de toute façon à la grille juste dessous.
  // Pastille pleine + encre `inkOn`, contour fin à l'arrêt : le langage de FacetChip, pour que
  // la fréquence et les puces qui la suivent parlent d'une seule voix.
  const pill = (active: boolean, tint: string): CSSProperties => ({
    border: 'none', borderRadius: 999, cursor: 'pointer', fontFamily: th.fontUI,
    background: active ? tint : 'transparent',
    color: active ? inkOn(tint) : th.textMute,
    boxShadow: active ? 'none' : `inset 0 0 0 1px ${th.line}`,
    fontWeight: active ? 700 : 600,
    transition: 'background .15s, color .15s', WebkitTapHighlightColor: 'transparent',
  });

  return (
    <div role="dialog" aria-label="Créer une alerte" aria-modal="true" {...veil}
      style={{ position: 'fixed', boxSizing: 'border-box', padding: 16, inset: 0, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: th.bgElev, width: '100%', maxWidth: 480, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', borderRadius: 28, boxShadow: '0 14px 50px rgba(0,0,0,0.34)', boxSizing: 'border-box' }}>

        {/* En-tête « brume bleue » : identité + promesse de l'alerte. */}
        <div style={{ background: th.bgElev, padding: '16px 20px', display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          <div style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 13, background: th.accent + '14', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: 'none' }}>
            <Icon name="bell" size={22} color={th.accentInk} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontFamily: th.fontDisplay, fontSize: 22, fontWeight: 800, color: th.text, margin: 0, letterSpacing: -0.3 }}>Créer une alerte</h2>
            <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '5px 0 0', lineHeight: 1.45 }}>
              {levelEnabled
                ? 'On vous prévient dès qu’une partie à votre niveau s’ouvre — ou libère une place — sur ce créneau.'
                : 'On vous prévient dès qu’une partie s’ouvre — ou libère une place — sur ce créneau.'}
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
            /* Jour : la bande de vignettes de Réserver (mêmes cellules, même swipe), variante
               compacte. 30 jours = la fenêtre d'anticipation acceptée par le serveur. */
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
              laquelle la partie COMMENCE — sa durée n'entre pas en compte depuis le 2026-08-09.
              Le récapitulatif juste dessous le dit en toutes lettres. */}
          <label style={{ ...caption, marginTop: 20 }}>Heure de début</label>
          {/* Raccourcis : exactement les puces des jours de la semaine (même composant, même
              teinte « quand ») — « Soir » et « Mer. » répondent à la même question, et leur état
              actif n'est de toute façon qu'un ÉCHO de la grille qu'ils remplissent (il peut n'y
              en avoir aucun, dès qu'on pointe les heures à la main). */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
            {presets.map((p) => (
              <FacetChip key={p.label} label={p.label} tint={th.accent}
                active={pending == null && from === p.from && to === p.to}
                onClick={() => applyPreset(p)} />
            ))}
          </div>

          {/* Grille de repères : on tape le début puis la fin, la plage se remplit en bande.
              4 colonnes FIXES (et non `auto-fill`) — le nombre de repères dépend désormais des
              horaires du club, la dernière rangée peut donc être incomplète : c'est le prix
              d'une grille qui ne propose que des heures réellement visables. */}
          <HourRangeGrid marks={marks} from={from} to={to} pending={pending} onPick={pickMark} isMarkDisabled={isPastMark} />

          <p data-testid="alert-window-recap" style={{ fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.45, margin: '10px 0 0', color: pending != null ? th.accentInk : th.textMute }}>
            {/* La phrase énonce la RÈGLE, pas seulement la plage : « toute partie qui commence
                entre X et Y ». Sans ça, « 21h → 22h » se lit comme « une partie de 21h à 22h »
                et une partie d'1 h 30 semble exclue — c'est l'ancienne lecture, celle qui
                laissait des alertes muettes. */}
            {mode === 'weekly'
              ? (days.length === 0
                  ? 'Choisissez au moins un jour de la semaine.'
                  : pending != null
                    ? `À partir de ${hourLabel(pending)} — touchez l’heure de fin.`
                    : `On vous prévient ${daysRecapLabel(days)}, pour toute partie qui commence entre ${hourLabel(from)} et ${hourLabel(to)}.`)
              : (allPast
                  ? 'Plus d’heure disponible aujourd’hui — choisissez un autre jour.'
                  : pending != null
                    ? `À partir de ${hourLabel(pending)} — touchez l’heure de fin.`
                    : `On vous prévient le ${dayLabel(date)}, pour toute partie qui commence entre ${hourLabel(from)} et ${hourLabel(to)}.`)}
          </p>

          {/* Niveau : mêmes chips que le tiroir de filtres de /parties. */}
          {levelEnabled && (
            <>
              <div style={{ marginTop: 20 }}>
                <FacetGroup label="Niveau" tint={th.accent}>
                  <FacetChip label="À mon niveau" tint={th.accent} active={!limitLevel} onClick={() => setLimitLevel(false)} />
                  {/* La fourchette n'est PAS répétée ici : le curseur juste dessous est monté dès que
                      `limitLevel` est vrai, et un libellé qui suit la valeur change de largeur à
                      chaque dixième — sur un tiroir étroit il fait basculer la rangée de puces d'une
                      ligne en plein glissement (même piège que LevelFacetGroup). */}
                  <FacetChip label={limitLevel ? 'Fourchette' : 'Choisir une fourchette'}
                    tint={th.accent} active={limitLevel} onClick={() => setLimitLevel(true)} />
                </FacetGroup>
              </div>
              {limitLevel && (
                <div style={{ marginTop: 14 }}>
                  <LevelRangeSlider min={lvlMin} max={lvlMax} onChange={(mn, mx) => { setLvlMin(mn); setLvlMax(mx); }} />
                </div>
              )}
            </>
          )}

          {mode === 'weekly' && (
            <div style={{ marginTop: 20 }}>
              <label style={caption}>Jusqu'au (optionnel)</label>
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
        </div>
      </div>
    </div>
  );
}
