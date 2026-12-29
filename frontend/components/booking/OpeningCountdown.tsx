'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { countdownLabel, countdownParts } from '@/lib/booking/bookingWindow';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED, HeroPill } from '@/components/agenda/AgendaHero';
import { Icon, type IconName } from '@/components/ui/Icon';

// Heure locale HH:MM (fuseau du club) d'un instant — pour afficher le rendez-vous
// d'ouverture À CÔTÉ du compte à rebours (le compteur seul ne dit pas à quelle heure).
function fmtOpeningTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(ms)).replace(':', 'h');
}

/** Première lettre en capitale, le reste intact — `textTransform: 'capitalize'` capitalise
 *  CHAQUE mot et écrivait « Mercredi 16 Septembre », une faute en français. */
function sentenceCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Sous les 5 min l'attente devient un départ imminent : pastille coral (motif `AgendaHero`). */
const URGENT_MS = 5 * 60_000;

/** Un fait de la bande de pied : icône + phrase. Jamais de valeur volatile ici. */
interface OpeningFact { icon: IconName; text: string }

// Panneau plein cadre affiché À LA PLACE de la grille quand le joueur a sélectionné
// le jour verrouillé 🔒 : le rendez-vous remplace l'attente anxieuse (brume bleue,
// jamais de panneau sombre — préférence design du repo).
//
// ⚠️ Le panneau REMPLACE la grille : sans `back`, le joueur qui tape le cadenas n'a plus
// aucune sortie tant que l'ouverture n'a pas eu lieu (elle peut être à 23 h). C'est une
// prop optionnelle pour les tests, pas pour la page — `ClubReserve` la passe toujours.
export function OpeningPanel({ dayLabel, opensAtMs, nowMs, tz, rule, whatOpens, memberDays, back }: {
  dayLabel: string; opensAtMs: number; nowMs: number; tz: string;
  /** La règle de mise en vente du club (`releaseRuleLabel`) — un cadenas sans explication
   *  passe pour une panne, et cette règle n'était écrite NULLE PART côté joueur. */
  rule?: string | null;
  /** Ce qui ouvrira ce jour-là : « 3 terrains de padel ». */
  whatOpens?: string | null;
  /** Avance des abonnés, si elle est supérieure à celle du lecteur — c'est exactement ce
   *  que l'abonnement achète, et le seul moment où l'information a de la valeur.
   *  ⚠️ Un FAIT, pas une réclame : aucun lien (rien ne garantit que le club vende une offre
   *  publiquement, `showOffersPublicly` n'étant pas dans le payload public). */
  memberDays?: number | null;
  /** Retour à la grille du jour que le joueur regardait avant de taper le cadenas. */
  back?: { dayLabel: string; onClick: () => void } | null;
}) {
  const { th } = useTheme();
  const remaining = Math.max(0, opensAtMs - nowMs);
  const urgent = remaining <= URGENT_MS;

  const facts: OpeningFact[] = [];
  if (whatOpens) facts.push({ icon: 'racket', text: whatOpens });
  if (rule) facts.push({ icon: 'calendar', text: rule });
  if (memberDays != null) facts.push({ icon: 'star', text: `Les abonnés réservent ${memberDays} jours à l’avance.` });

  return (
    <div style={{
      background: HERO_GRADIENT, borderRadius: 18, padding: '18px 22px 20px',
      fontFamily: th.fontUI, color: HERO_INK, textAlign: 'center',
    }}>
      {/* Colonne de lecture bornée : le panneau garde le fond pleine largeur (motif hero),
          mais un contenu centré étalé sur 1280 px laisse deux déserts sur les côtés. */}
      <div style={{ maxWidth: 560, margin: '0 auto' }}>
      {/* Pastilles : ce qu'est cet écran, et le rendez-vous — la seule donnée qu'on veut
          pouvoir lire sans attendre le compteur. Centrées : réparties, elles s'empilaient
          à gauche sous 400 px (le `space-between` renvoie la seconde en début de ligne). */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <HeroPill>
          <Icon name="lock" size={12} color={HERO_INK} />Pas encore en vente
        </HeroPill>
        <HeroPill strong={!urgent} urgent={urgent}>
          <Icon name="clock" size={13} color={urgent ? '#fff' : HERO_INK} />Ouvre à {fmtOpeningTime(opensAtMs, tz)}
        </HeroPill>
      </div>

      {/* Le JOUR est l'information ; le compteur n'est que l'ambiance — d'où le jour en
          titre display et non plus en 14 px gris au-dessus d'un chiffre de 44 px. */}
      <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 27, letterSpacing: -0.5, lineHeight: 1.15, marginTop: 14 }}>
        {sentenceCase(dayLabel)}
      </div>
      <div style={{ fontSize: 14, color: HERO_INK_MUTED, marginTop: 3 }}>
        Ouverture des réservations dans
      </div>

      {/* Compte à rebours SEGMENTÉ : « 37:58 » ne disait pas s'il comptait des minutes ou
          des heures, et « 23:00:00 » se lisait comme une heure de la journée. Chiffres en
          mono + tabular-nums : sans ça la largeur change à chaque seconde et le bloc tremble. */}
      <div aria-live="off" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
        {countdownParts(remaining).map((p) => (
          <span key={p.unit} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 3 }}>
            <span style={{ fontFamily: th.fontMono, fontVariantNumeric: 'tabular-nums', fontSize: 40, fontWeight: 700, lineHeight: 1, letterSpacing: -1 }}>{p.value}</span>
            <span style={{ fontSize: 14, fontWeight: 700, color: HERO_INK_MUTED, marginRight: 6 }}>{p.unit}</span>
          </span>
        ))}
      </div>

      {/* ⚠️ Pas de jauge de progression ici (essayée le 2026-09-09, retirée le jour même) : elle
          n'ajoutait rien au compteur chiffré — « sur un cycle de 24 h » n'intéresse personne — et
          à l'état de LOIN le plus fréquent, l'ouverture imminente, elle est pleine à 99 %, donc
          sa piste ne se voit plus : un gros trait bleu qui se lit comme un séparateur. */}

      {/* La promesse est CONDITIONNELLE : rien n'apparaît si le joueur ferme l'onglet — aucune
          notification d'ouverture n'existe côté produit. Ne pas la réécrire au présent. */}
      <div style={{ fontSize: 13, color: HERO_INK_MUTED, marginTop: 12, lineHeight: 1.45 }}>
        Laissez cette page ouverte : les créneaux apparaîtront tout seuls, sans rafraîchir.
      </div>

      {facts.length > 0 && (
        <div style={{ marginTop: 14, paddingTop: 13, borderTop: '1px solid rgba(24,21,14,0.16)', display: 'flex', flexDirection: 'column', gap: 7, textAlign: 'left' }}>
          {facts.map((f) => (
            <div key={f.text} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13.5, lineHeight: 1.45, color: 'rgba(24,21,14,0.82)' }}>
              <Icon name={f.icon} size={15} color={HERO_INK_MUTED} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{f.text}</span>
            </div>
          ))}
        </div>
      )}

      {back && (
        <div style={{ marginTop: 14, paddingTop: 13, borderTop: '1px solid rgba(24,21,14,0.16)' }}>
          {/* ⚠️ Jour au format COURT (« mer. 9 sept. ») : en long, le libellé passait sur deux
              lignes sous 400 px et laissait le chevron flotter seul à gauche. */}
          <button type="button" onClick={back.onClick} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer',
            background: '#fff', border: 'none', borderRadius: 999, padding: '9px 16px',
            fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: HERO_INK, whiteSpace: 'nowrap',
          }}>
            <Icon name="chevL" size={14} color={HERO_INK} />Revenir au {back.dayLabel}
          </button>
        </div>
      )}
      </div>
    </div>
  );
}

// Bandeau discret au-dessus de la grille quand l'ouverture est < 1 h (ou vient d'avoir
// lieu : variante « ouvert » avec bouton). `onGoToDay` absent = pas encore ouvert.
export function OpeningBanner({ dayLabel, opensAtMs, nowMs, tz, onGoToDay }: {
  dayLabel: string; opensAtMs: number; nowMs: number; tz: string; onGoToDay?: () => void;
}) {
  const { th } = useTheme();
  const opened = nowMs >= opensAtMs;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      background: th.surface2, borderRadius: 12, padding: '9px 13px', marginBottom: 12,
      fontFamily: th.fontUI, fontSize: 13, color: th.textMute,
    }}>
      {opened && onGoToDay ? (
        <button type="button" onClick={onGoToDay} style={{
          background: 'none', border: 'none', cursor: 'pointer', padding: 0,
          fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.accentInk,
        }}>
          Les créneaux du {dayLabel} sont ouverts →
        </button>
      ) : (
        <>
          <span aria-hidden>⏱</span>
          <span>Ouverture des créneaux du <strong style={{ color: th.text }}>{dayLabel}</strong> à <strong style={{ color: th.text }}>{fmtOpeningTime(opensAtMs, tz)}</strong>, dans</span>
          {/* Étiqueté (« 37 min 58 s »), comme le panneau : « 37:58 » ne disait pas de quoi. */}
          <span style={{ fontFamily: th.fontMono, fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: th.text }}>{countdownLabel(opensAtMs - nowMs)}</span>
        </>
      )}
    </div>
  );
}
