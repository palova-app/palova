import { toCents } from '@/lib/caisse/caisse';
import { monthShort } from '@/lib/admin/memberStats';

/**
 * ── Lectures dérivées de la fiche membre (back-office) ──────────────────────────────────
 *
 * Helpers PURS (aucun DOM, aucun `new Date()` implicite : `now` est toujours passé) qui
 * tirent de l'historique DÉJÀ servi par `GET /admin/members/:id/history` ce que la fiche
 * n'affichait pas : le rythme mois par mois, les partenaires de jeu, la régularité
 * hebdomadaire, le délai habituel entre deux visites, la décomposition de la dépense.
 *
 * ⚠️ **On DÉRIVE, on ne refait jamais un total que le serveur donne déjà** (famille de piège
 * des « DEUX grilles jumelles ») : `counts`, `finance.totalSpent`, `loyalty.*` restent la
 * seule vérité sur leur sujet. Ce module ne produit que des DÉCOMPOSITIONS de ces mêmes
 * lignes (par mois, par type, par partenaire) — dont la somme retombe sur le total serveur
 * par construction, puisqu'elle part des mêmes champs et applique le même filtre
 * « une annulée ne compte pas dans la dépense ».
 *
 * ⚠️ Les mois et les semaines sont découpés à l'heure **du navigateur**, pas à celle du club :
 * c'est déjà le cas de tout l'affichage de date de cette page (`Intl.DateTimeFormat` sans
 * `timeZone`). La heatmap, elle, vient du serveur et reste en heure du club — d'où le fait
 * qu'on l'agrège telle quelle plus bas au lieu de la recalculer ici.
 */

/** Forme minimale d'une ligne d'historique (miroir de `MemberHistoryReservation`). */
export interface InsightRow {
  status: string;
  type: string;
  startTime: string;
  endTime: string;
  lateCancel: boolean;
  isOrganizer: boolean;
  attributedAmount: string;
  dueAmount: string;
  participants: ReadonlyArray<{ userId: string; firstName: string; lastName: string }>;
}

const DAY_MS = 86_400_000;
const isCancelled = (r: { status: string }) => r.status === 'CANCELLED';

const monthKeyOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * Fenêtre de mois contiguë qui se termine au mois courant : au plus `months` mois, et jamais
 * de mois vide EN TÊTE (on démarre au premier mois qui porte quelque chose).
 * ⚠️ Contiguë est l'invariant : `revenueChartModel` recevait la série serveur telle quelle,
 * donc deux barres côte à côte pouvaient être juin et décembre — le creux de l'été se lisait
 * comme une continuité. Les trous se COMBLENT à zéro, ils ne se sautent pas.
 */
export function monthWindow(firstKey: string | null, now: Date, months: number): string[] {
  const end = new Date(now.getFullYear(), now.getMonth(), 1);
  const floor = new Date(end.getFullYear(), end.getMonth() - (months - 1), 1);
  let start = floor;
  if (firstKey) {
    const y = Number(firstKey.slice(0, 4));
    const m = Number(firstKey.slice(5, 7));
    if (Number.isFinite(y) && Number.isFinite(m)) {
      const first = new Date(y, m - 1, 1);
      if (first.getTime() > floor.getTime()) start = first;
    }
  }
  const out: string[] = [];
  for (let d = new Date(start); d.getTime() <= end.getTime(); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    out.push(monthKeyOf(d));
  }
  return out;
}

export interface MonthActivity { key: string; label: string; confirmed: number; cancelled: number; total: number }

/** Réservations par mois (confirmées vs annulées), fenêtre contiguë de `months` mois max. */
export function activityByMonth(rows: readonly InsightRow[], now: Date, months = 12): MonthActivity[] {
  const conf: Record<string, number> = {};
  const canc: Record<string, number> = {};
  let firstKey: string | null = null;
  for (const r of rows) {
    const d = new Date(r.startTime);
    if (Number.isNaN(d.getTime())) continue;
    const key = monthKeyOf(d);
    if (firstKey == null || key < firstKey) firstKey = key;
    if (isCancelled(r)) canc[key] = (canc[key] ?? 0) + 1;
    else conf[key] = (conf[key] ?? 0) + 1;
  }
  return monthWindow(firstKey, now, months).map((key) => {
    const c = conf[key] ?? 0;
    const x = canc[key] ?? 0;
    return { key, label: monthShort(key), confirmed: c, cancelled: x, total: c + x };
  });
}

export interface MonthMoney { key: string; label: string; cents: number }

/**
 * Série « argent encaissé par mois » du serveur, ramenée sur une fenêtre contiguë.
 * ⚠️ Les valeurs ne sont pas recalculées : on ne fait que reposer `revenueByMonth` sur un axe
 * régulier et combler les mois muets.
 */
export function spendByMonth(
  series: ReadonlyArray<{ month: string; net: string }>, now: Date, months = 12,
): MonthMoney[] {
  const byKey: Record<string, number> = {};
  let firstKey: string | null = null;
  for (const s of series) {
    byKey[s.month] = (byKey[s.month] ?? 0) + toCents(s.net);
    if (firstKey == null || s.month < firstKey) firstKey = s.month;
  }
  return monthWindow(firstKey, now, months).map((key) => ({ key, label: monthShort(key), cents: byKey[key] ?? 0 }));
}

export interface TypeSlice { type: string; count: number; cents: number }

const TYPE_ORDER = ['COURT', 'COACHING', 'TOURNAMENT', 'EVENT'];

/**
 * Décomposition par type de réservation : combien de fois, et combien d'argent.
 * ⚠️ Même filtre que le serveur pour l'argent (une annulée ne compte pas dans la dépense),
 * pour que la somme des parts retombe exactement sur `finance.totalSpent`.
 */
export function typeBreakdown(rows: readonly InsightRow[]): TypeSlice[] {
  const count: Record<string, number> = {};
  const cents: Record<string, number> = {};
  for (const r of rows) {
    if (isCancelled(r)) continue;
    count[r.type] = (count[r.type] ?? 0) + 1;
    cents[r.type] = (cents[r.type] ?? 0) + toCents(r.attributedAmount);
  }
  return TYPE_ORDER
    .filter((t) => (count[t] ?? 0) > 0)
    .map((type) => ({ type, count: count[type] ?? 0, cents: cents[type] ?? 0 }));
}

export interface PartnerRow { userId: string; firstName: string; lastName: string; played: number; lastAt: string }

/**
 * Avec qui il joue, au CLUB — compté sur les réservations partagées, jamais sur les matchs :
 * le bilan de niveau (`PlayerPeers`) répond déjà à « avec qui il GAGNE », tous clubs confondus
 * et seulement là où un score a été saisi. Ici, c'est « qui amener quand on le relance ».
 */
export function playedWith(rows: readonly InsightRow[], meId: string, limit = 6): PartnerRow[] {
  const acc = new Map<string, PartnerRow>();
  for (const r of rows) {
    if (isCancelled(r)) continue;
    for (const p of r.participants) {
      if (p.userId === meId) continue;
      const prev = acc.get(p.userId);
      if (prev) {
        prev.played += 1;
        if (r.startTime > prev.lastAt) prev.lastAt = r.startTime;
      } else {
        acc.set(p.userId, { userId: p.userId, firstName: p.firstName, lastName: p.lastName, played: 1, lastAt: r.startTime });
      }
    }
  }
  return [...acc.values()]
    .sort((a, b) => b.played - a.played || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit);
}

/** Part des réservations qu'il INITIE (organisateur) — un « moteur du club » est proche de 100 %. */
export function organizerShare(rows: readonly InsightRow[]): { organized: number; joined: number; pct: number | null } {
  let organized = 0, joined = 0;
  for (const r of rows) {
    if (isCancelled(r)) continue;
    if (r.isOrganizer) organized++; else joined++;
  }
  const total = organized + joined;
  return { organized, joined, pct: total > 0 ? Math.round((organized / total) * 100) : null };
}

/**
 * Durée moyenne d'un créneau, en minutes (réservations non annulées).
 * ⚠️ Arrondie au quart d'heure : une moyenne exacte affiche « 1 h 27 », qui n'est la durée
 * d'aucun créneau vendu et se lit comme une erreur. Le pas de la grille étant au quart
 * d'heure, c'est la précision que la phrase peut honnêtement porter.
 */
export function averageDurationMin(rows: readonly InsightRow[]): number | null {
  let sum = 0, n = 0;
  for (const r of rows) {
    if (isCancelled(r)) continue;
    const a = new Date(r.startTime).getTime(), b = new Date(r.endTime).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    sum += (b - a) / 60_000; n++;
  }
  return n > 0 ? Math.max(15, Math.round(sum / n / 15) * 15) : null;
}

/** Totaux par jour de semaine (index 0 = lundi) d'une heatmap 7×24 servie par le serveur. */
export function weekdayTotals(heatmap: readonly (readonly number[])[]): number[] {
  return Array.from({ length: 7 }, (_, d) => (heatmap[d] ?? []).reduce((s, c) => s + c, 0));
}

/** Totaux par heure (index 0..23) d'une heatmap 7×24. */
export function hourTotals(heatmap: readonly (readonly number[])[]): number[] {
  const out = new Array(24).fill(0);
  for (const row of heatmap) for (let h = 0; h < 24 && h < row.length; h++) out[h] += row[h];
  return out;
}

export interface HourBand { key: 'matin' | 'apresmidi' | 'soiree'; label: string; count: number; pct: number }

/**
 * Les trois moments de la journée, depuis la heatmap servie. Complète la heatmap au lieu de
 * la redire : sur 168 cases, l'œil voit une constellation, pas une proportion — « 8 sorties
 * sur 10 en soirée » est ce qu'on retient pour placer un cours ou remplir un créneau creux.
 */
export function hourBands(heatmap: readonly (readonly number[])[]): HourBand[] {
  const h = hourTotals(heatmap);
  const sum = (from: number, to: number) => h.slice(from, to).reduce((s, c) => s + c, 0);
  const bands = [
    { key: 'matin' as const, label: 'Matin', count: sum(0, 12) },
    { key: 'apresmidi' as const, label: 'Après-midi', count: sum(12, 18) },
    { key: 'soiree' as const, label: 'Soirée', count: sum(18, 24) },
  ];
  const total = bands.reduce((s, b) => s + b.count, 0);
  return bands.map((b) => ({ ...b, pct: total > 0 ? Math.round((b.count / total) * 100) : 0 }));
}

/** L'heure et le jour de pointe, sous forme de phrase (null si aucun historique). */
export function peakSlot(heatmap: readonly (readonly number[])[]): { weekday: number; hour: number; count: number } | null {
  let best: { weekday: number; hour: number; count: number } | null = null;
  for (let d = 0; d < heatmap.length; d++) {
    const row = heatmap[d] ?? [];
    for (let h = 0; h < row.length; h++) {
      if (row[h] > 0 && (best == null || row[h] > best.count)) best = { weekday: d + 1, hour: h, count: row[h] };
    }
  }
  return best;
}

export interface WeekCell { index: number; startMs: number; count: number }
export interface WeeklyRhythm { cells: WeekCell[]; currentStreak: number; bestStreak: number; activeWeeks: number }

/** Lundi 00:00 local de la semaine qui contient `d`. */
function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const shift = (x.getDay() + 6) % 7; // 0 = lundi
  x.setDate(x.getDate() - shift);
  return x;
}

/**
 * Régularité : les `weeks` dernières semaines, une case par semaine.
 * ⚠️ La série en cours tolère la semaine COURANTE vide (on est peut-être lundi matin) : elle
 * se compte depuis la dernière semaine active, et ne vaut que si celle-ci est la semaine
 * courante ou la précédente. Sans cette grâce, toute série paraîtrait rompue en début de
 * semaine — un chiffre qui change selon le jour où le gérant ouvre la fiche.
 */
export function weeklyRhythm(rows: readonly InsightRow[], now: Date, weeks = 14): WeeklyRhythm {
  const thisMonday = mondayOf(now).getTime();
  const weekMs = 7 * DAY_MS;
  const cells: WeekCell[] = Array.from({ length: weeks }, (_, i) => ({
    index: i, startMs: thisMonday - (weeks - 1 - i) * weekMs, count: 0,
  }));
  for (const r of rows) {
    if (isCancelled(r)) continue;
    const t = new Date(r.startTime).getTime();
    if (!Number.isFinite(t) || t > now.getTime()) continue;
    const idx = weeks - 1 - Math.floor((thisMonday - mondayOf(new Date(t)).getTime()) / weekMs);
    if (idx >= 0 && idx < weeks) cells[idx].count += 1;
  }
  let best = 0, run = 0;
  for (const c of cells) { run = c.count > 0 ? run + 1 : 0; if (run > best) best = run; }
  let current = 0;
  const last = cells.length - 1;
  const end = cells[last].count > 0 ? last : (last - 1 >= 0 && cells[last - 1].count > 0 ? last - 1 : -1);
  if (end >= 0) for (let i = end; i >= 0 && cells[i].count > 0; i--) current++;
  return { cells, currentStreak: current, bestStreak: best, activeWeeks: cells.filter((c) => c.count > 0).length };
}

export interface VisitRhythm {
  typicalGapDays: number | null;   // médiane des écarts entre deux jours de jeu
  averageGapDays: number | null;
  daysSinceLast: number | null;
  overdueDays: number | null;      // retard sur SON rythme (jamais négatif)
  visits: number;
}

/**
 * Le rythme de visite, jours de jeu distincts. La MÉDIANE fait foi (« son rythme ») : la
 * moyenne est tirée vers le haut par un trou de six mois et annoncerait un rythme que le
 * joueur n'a jamais eu.
 */
export function visitRhythm(rows: readonly InsightRow[], now: Date): VisitRhythm {
  const days = [...new Set(rows
    .filter((r) => !isCancelled(r) && new Date(r.startTime).getTime() <= now.getTime())
    .map((r) => { const d = new Date(r.startTime); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); })
    .filter((t) => Number.isFinite(t)))].sort((a, b) => a - b);
  if (days.length === 0) return { typicalGapDays: null, averageGapDays: null, daysSinceLast: null, overdueDays: null, visits: 0 };
  const daysSinceLast = Math.floor((now.getTime() - days[days.length - 1]) / DAY_MS);
  if (days.length < 2) return { typicalGapDays: null, averageGapDays: null, daysSinceLast, overdueDays: null, visits: 1 };
  const gaps = days.slice(1).map((t, i) => Math.round((t - days[i]) / DAY_MS)).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 === 1 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2);
  const average = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length);
  return {
    typicalGapDays: median, averageGapDays: average, daysSinceLast, visits: days.length,
    overdueDays: median > 0 && daysSinceLast > median ? daysSinceLast - median : null,
  };
}

export interface PeriodDelta { current: number; previous: number; deltaPct: number | null }

const delta = (current: number, previous: number): PeriodDelta => ({
  current, previous,
  // Pas de pourcentage quand la période précédente est vide : « +∞ % » ne veut rien dire,
  // c'est le chiffre brut qui parle (« 4 contre 0 »).
  deltaPct: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null,
});

/** Les `days` derniers jours comparés aux `days` précédents : réservations jouées et argent. */
export function comparePeriods(
  rows: readonly InsightRow[], now: Date, days = 90,
): { plays: PeriodDelta; spend: PeriodDelta } {
  const t = now.getTime();
  const a = t - days * DAY_MS;
  const b = t - 2 * days * DAY_MS;
  let pc = 0, pp = 0, sc = 0, sp = 0;
  for (const r of rows) {
    if (isCancelled(r)) continue;
    const s = new Date(r.startTime).getTime();
    if (!Number.isFinite(s) || s > t) continue;
    const cents = toCents(r.attributedAmount);
    if (s >= a) { pc++; sc += cents; } else if (s >= b) { pp++; sp += cents; }
  }
  return { plays: delta(pc, pp), spend: delta(sc, sp) };
}

export interface DueRow { id: string; startTime: string; resourceName: string; type: string; remainingCents: number }

/** Les réservations qui portent encore un reste dû — « 25 € dus » ne dit pas SUR QUOI. */
export function outstandingRows<T extends InsightRow & { id: string; resourceName: string }>(
  rows: readonly T[],
): DueRow[] {
  return rows
    .filter((r) => r.status === 'CONFIRMED' && toCents(r.dueAmount) > toCents(r.attributedAmount))
    .map((r) => ({
      id: r.id, startTime: r.startTime, resourceName: r.resourceName, type: r.type,
      remainingCents: toCents(r.dueAmount) - toCents(r.attributedAmount),
    }))
    .sort((a, b) => b.startTime.localeCompare(a.startTime));
}

export interface MoneyPace {
  perMonthCents: number | null;   // dépense moyenne par mois d'ancienneté
  bestMonth: MonthMoney | null;
  lastMonthCents: number;
  monthsCounted: number;
}

/** Rythme de dépense : moyenne par mois d'ancienneté, meilleur mois, mois écoulé. */
export function moneyPace(months: readonly MonthMoney[], totalSpentCents: number, tenureDays: number): MoneyPace {
  const monthsCounted = Math.max(1, Math.round(tenureDays / 30));
  const best = months.reduce<MonthMoney | null>((m, x) => (m == null || x.cents > m.cents ? x : m), null);
  return {
    perMonthCents: totalSpentCents > 0 ? Math.round(totalSpentCents / monthsCounted) : null,
    bestMonth: best && best.cents > 0 ? best : null,
    lastMonthCents: months.length > 0 ? months[months.length - 1].cents : 0,
    monthsCounted,
  };
}

// ───────────────────────── Engagement ─────────────────────────

export type EngagementBand = 'pilier' | 'solide' | 'nouveau' | 'endormi' | 'risque';

export interface EngagementFactor { key: string; label: string; pct: number; detail: string }
export interface Engagement {
  score: number;                 // 0..100
  band: EngagementBand;
  label: string;
  advice: string;
  factors: EngagementFactor[];
}

export interface EngagementInput {
  playsPerMonth: number;
  tenureDays: number;
  daysSinceLastVisit: number | null;
  cancellationRate: number;      // 0..1
  hasSubscription: boolean;
  hasPackage: boolean;
  upcoming: number;
}

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/**
 * Note d'engagement — **jamais un chiffre seul**. Les quatre facteurs qui la composent sont
 * rendus à côté d'elle, chacun avec sa valeur en clair : un score opaque dans un back-office
 * est un score qu'on n'ose pas utiliser (et qu'on soupçonne dès qu'il déplaît).
 *
 * ⚠️ La BANDE ne se déduit pas du score seul : « jamais venu depuis 45 jours » est un état,
 * pas une moyenne — un abonné très ancien garderait sinon une bonne note en ayant disparu.
 * Les règles passent donc avant, le score ne départage que le reste.
 */
export function engagement(input: EngagementInput): Engagement {
  // Assiduité : 4 sorties/mois = le plein (un joueur hebdomadaire).
  const assiduite = clamp((input.playsPerMonth / 4) * 100);
  // Fraîcheur : 100 sous 7 jours, 0 au-delà de 60.
  const d = input.daysSinceLastVisit;
  const fraicheur = d == null ? 0 : d <= 7 ? 100 : clamp(100 - ((d - 7) / 53) * 100);
  // Fiabilité : ce qu'il honore de ce qu'il réserve.
  const fiabilite = clamp((1 - input.cancellationRate) * 100);
  // Ancrage : ce qui le rattache au club (abonnement, carnet, dates déjà prises, ancienneté).
  const ancrage = clamp(
    (input.hasSubscription ? 45 : 0) + (input.hasPackage ? 25 : 0)
    + Math.min(20, input.upcoming * 10) + Math.min(30, (input.tenureDays / 365) * 30),
  );
  const score = clamp(fraicheur * 0.35 + assiduite * 0.3 + ancrage * 0.2 + fiabilite * 0.15);

  const factors: EngagementFactor[] = [
    { key: 'fraicheur', label: 'Fraîcheur', pct: fraicheur, detail: d == null ? 'jamais venu' : d <= 0 ? "vu aujourd'hui" : `vu il y a ${d} j` },
    { key: 'assiduite', label: 'Assiduité', pct: assiduite, detail: `${input.playsPerMonth} résa${input.playsPerMonth > 1 ? 's' : ''}/mois` },
    { key: 'ancrage', label: 'Ancrage', pct: ancrage, detail: input.hasSubscription ? 'abonné' : input.hasPackage ? 'carnet en cours' : input.upcoming > 0 ? `${input.upcoming} à venir` : 'aucun engagement' },
    { key: 'fiabilite', label: 'Fiabilité', pct: fiabilite, detail: `${Math.round(input.cancellationRate * 100)} % d'annulations` },
  ];

  let band: EngagementBand;
  let label: string;
  let advice: string;
  if (d == null && input.upcoming === 0) {
    band = 'nouveau'; label = 'Inscrit, jamais venu';
    advice = "Il s'est inscrit sans jamais jouer : une invitation nominative sur un créneau creux est le geste qui convertit.";
  } else if (d != null && d > 45) {
    band = d > 120 ? 'risque' : 'endormi';
    label = d > 120 ? 'Perdu de vue' : 'En sommeil';
    advice = `Sans visite depuis ${d} jours. Une relance personnelle, ou une place offerte dans une partie ouverte, avant qu'il ne joue ailleurs.`;
  } else if (input.tenureDays < 60) {
    band = 'nouveau'; label = 'Nouveau venu';
    advice = 'Arrivé récemment : les premières semaines décident. Lui présenter les parties ouvertes et les carnets.';
  } else if (score >= 72) {
    band = 'pilier'; label = 'Pilier du club';
    advice = 'Il vient, il paie, il revient. À solliciter pour parrainer, animer ou tester ce que vous lancez.';
  } else {
    band = 'solide'; label = 'Membre régulier';
    advice = 'Régulier sans être un pilier : un abonnement ou un carnet transformerait ses venues en habitude.';
  }
  return { score, band, label, advice, factors };
}

// ───────────────────────── Jalons ─────────────────────────

export interface Milestone { label: string; done: boolean; hint: string }

const PLAY_STEPS = [1, 10, 25, 50, 100, 250, 500];

/**
 * Les jalons franchis et le prochain — de quoi ouvrir une conversation au comptoir
 * (« c'était votre 50ᵉ »), pas un système de points.
 */
export function milestones(confirmed: number, tenureDays: number, now: Date, since: string | null): Milestone[] {
  const out: Milestone[] = [];
  const reached = PLAY_STEPS.filter((s) => confirmed >= s);
  const last = reached.length > 0 ? reached[reached.length - 1] : null;
  const next = PLAY_STEPS.find((s) => confirmed < s) ?? null;
  if (last != null) out.push({ label: `${last} réservation${last > 1 ? 's' : ''}`, done: true, hint: 'jalon franchi' });
  if (next != null) out.push({ label: `${next} réservations`, done: false, hint: `encore ${next - confirmed}` });
  const years = Math.floor(tenureDays / 365);
  if (years >= 1) out.push({ label: `${years} an${years > 1 ? 's' : ''} de club`, done: true, hint: 'ancienneté' });
  else if (since) {
    const d = new Date(since);
    if (!Number.isNaN(d.getTime())) {
      const daysToYear = 365 - tenureDays;
      if (daysToYear > 0 && daysToYear <= 120) out.push({ label: '1 an de club', done: false, hint: `dans ${daysToYear} j` });
    }
  }
  void now;
  return out;
}

/** « 1 h 30 », « 45 min » — durée lisible à partir de minutes. */
export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

/** « 18h », « 9h » — heure de créneau. */
export function hourLabel(h: number): string {
  return `${h}h`;
}
