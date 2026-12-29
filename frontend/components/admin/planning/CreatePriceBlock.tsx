'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { fmtEuros, CounterMethod } from '@/lib/caisse/caisse';
import { moneyStyle, blend } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { chipStyle, fieldStyle, fieldLabel, hintStyle } from '@/lib/theme/adminFormStyles';

/** Motifs d'un créneau offert — écrits dans la note interne, donc lisibles au comptoir. */
export const FREE_REASONS = [
  'Geste commercial', 'Terrain impraticable', 'Invitation club', 'Staff / partenaire',
] as const;

export interface CreatePriceBlockProps {
  /** Tarif calculé du créneau (centimes) : pré-remplissage ET repère. */
  tariffCents: number;
  offPeak: boolean;
  /** Ce que le caissier a TAPÉ, tel quel (« 18,5 »). '' = il n'a rien touché, le tarif fait foi. */
  price: string;
  onPrice: (v: string) => void;
  free: { reason: string } | null;
  onFree: (v: { reason: string } | null) => void;
  /** Moyens que le club accepte — même source que la caisse (`counterMethods`). */
  methods: CounterMethod[];
  /** Index du moyen choisi dans `methods`, ou null pour « Plus tard ». */
  payIndex: number | null;
  onPayIndex: (v: number | null) => void;
  /** Joueurs posés — pour la part indicative. */
  playerCount: number;
  holderIsSubscriber: boolean;
}

/**
 * Prix et encaissement, pour TOUS les types de créneau.
 *
 * ⚠️ Avant, seul un « Terrain » avait un champ prix : un cours, un tournoi ou un événement était
 * créé à 0 € et n'était jamais facturé (le repli tarif de `dueCents` ne joue que pour un COURT).
 * ⚠️ Le champ est PRÉ-REMPLI au tarif : ce qui est affiché est ce qui sera écrit.
 * ⚠️ « Abonnement » n'est pas un moyen d'encaissement ici — la couverture est posée par le
 * balayage `autoApplySubscriptionCoverage` que la page joue avant chaque chargement.
 * ⚠️ Ce bloc n'écrit PLUS le montant en gros : la carte hero le porte, et le pied le rappelle.
 * Le même prix s'affichait trois fois à 30 cm d'intervalle, dont deux fois en chiffre focal.
 */
export function CreatePriceBlock({
  tariffCents, offPeak, price, onPrice, free, onFree,
  methods, payIndex, onPayIndex, playerCount, holderIsSubscriber,
}: CreatePriceBlockProps) {
  const { th } = useTheme();

  const typed = price.trim() === '' ? null : Math.round(Number(price.replace(',', '.')) * 100);
  const decided = free ? 0 : (typed != null && Number.isFinite(typed) ? Math.max(0, typed) : tariffCents);

  const field = fieldStyle(th);
  const label = fieldLabel(th);
  const hint = hintStyle(th);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <span style={label}>Prix du créneau</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* Le « € » est une parure DANS le champ, jamais dans sa valeur : la saisie reste
              « 18,50 », donc ce qui est tapé est exactement ce qui part à l'API. */}
          <span style={{ position: 'relative', display: 'inline-flex', opacity: free ? 0.45 : 1 }}>
            <input
              aria-label="Prix"
              inputMode="decimal"
              disabled={!!free}
              value={free ? '' : (price || (tariffCents / 100).toFixed(2).replace('.', ','))}
              onChange={(e) => onPrice(e.target.value)}
              style={{
                ...field, width: 128, paddingRight: 30, textAlign: 'right',
                fontFamily: th.fontDisplay, fontVariantNumeric: 'tabular-nums',
                fontSize: 19, fontWeight: 700, letterSpacing: -0.3,
              }}
            />
            <span aria-hidden style={{
              position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
              fontFamily: th.fontDisplay, fontSize: 15, fontWeight: 700, color: th.textFaint, pointerEvents: 'none',
            }}>€</span>
          </span>

          <button type="button" aria-pressed={!!free} style={chipStyle(th, !!free)}
            onClick={() => onFree(free ? null : { reason: FREE_REASONS[0] })}>
            Offert
          </button>

          {free && (
            <select aria-label="Motif" value={free.reason} onChange={(e) => onFree({ reason: e.target.value })}
              style={{ ...field, fontSize: 13, fontWeight: 600, padding: '9px 11px' }}>
              {FREE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          )}
        </div>

        <div style={{ ...hint, marginTop: 7 }}>
          {free
            ? 'Aucune somme réclamée. Le motif reste dans la note interne.'
            : <>
                Tarif du club : {fmtEuros(tariffCents)}
                {offPeak && (
                  <span style={{
                    marginLeft: 6, display: 'inline-flex', alignItems: 'center', gap: 4,
                    fontSize: 10.5, fontWeight: 700, color: th.warning,
                    background: `${th.warning}22`, borderRadius: 6, padding: '1px 6px',
                  }}>
                    <Icon name="moon" size={10} color={th.warning} />heure creuse
                  </span>
                )}
                {typed != null && ' — remplacé à la main'}
              </>}
        </div>

        {!free && decided > 0 && playerCount > 1 && (
          // ⚠️ UN SEUL nœud de texte : découpé en spans, `textContent` devient « soit13 €par
          // joueur » (JSX ne pose aucune espace entre deux éléments frères) et toute recherche
          // par texte, test compris, tombe à côté.
          <div style={{ ...moneyStyle(th, 'inline'), marginTop: 7, fontSize: 12.5, color: th.textMute }}>
            soit {fmtEuros(Math.floor(decided / playerCount))} par joueur
          </div>
        )}
      </div>

      <div style={{ borderTop: `1px solid ${th.line}`, paddingTop: 12 }}>
        <span style={label}>Encaisser maintenant</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {methods.map((m, i) => (
            <button key={`${m.method}-${m.label}-${i}`} type="button"
              aria-pressed={payIndex === i} style={chipStyle(th, payIndex === i)}
              onClick={() => onPayIndex(payIndex === i ? null : i)}>
              {m.label}
            </button>
          ))}
          <button type="button" aria-pressed={payIndex === null} style={chipStyle(th, payIndex === null)}
            onClick={() => onPayIndex(null)}>
            Plus tard
          </button>
        </div>
        {payIndex === null && (
          <div style={{
            ...hint, marginTop: 9, display: 'flex', alignItems: 'flex-start', gap: 7,
            background: blend(th.textMute, th.surface, 0.06), borderRadius: 10, padding: '8px 10px',
          }}>
            <Icon name="info" size={13} color={th.textFaint} style={{ flex: '0 0 auto', marginTop: 1 }} />
            <span>
              {holderIsSubscriber
                ? 'Rien à encaisser si l’abonnement du titulaire couvre : la couverture est posée au chargement du planning.'
                : 'Le créneau apparaîtra en « reste dû » sur le planning et dans la caisse.'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
