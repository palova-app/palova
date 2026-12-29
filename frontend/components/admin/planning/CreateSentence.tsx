'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { TYPE_META } from '@/lib/booking/reservationType';
import { moneyStyle } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { FormHero } from '@/components/admin/FormHero';
import type { ReservationType } from '@/lib/api';

export interface CreateSentenceProps {
  type: ReservationType;
  /** « Terrain 3 », ou « Maintenance · Terrain 3 » quand un intitulé est saisi. */
  what: string;
  startTime: string;
  endTime: string;
  /** Déjà lisible (« sam. 22 août »), jamais une date ISO. */
  dateLabel: string;
  durationLabel: string;
  /** « 16 € », « offert », « aucune facturation »… */
  moneyLabel: string;
  /** Texte du conflit, ou null si le créneau est libre. */
  conflictLabel: string | null;
}

/**
 * Ce qui va être créé, en une carte toujours vraie — remplace l'ancien panneau récapitulatif,
 * qui redisait les champs du formulaire et hébergeait un champ prix orphelin.
 *
 * Le dessin vit dans `FormHero`, partagé avec les modales tournoi et animation ; ce fichier ne
 * décide plus que du CONTENU propre à un créneau de planning.
 *
 * ⚠️ Elle est la SEULE à afficher « X → Y » : l'aperçu du planning, juste à côté, montre l'heure
 * de début et la durée, pour qu'une recherche de texte ne tombe pas sur deux nœuds identiques.
 * ⚠️ Le montant n'est écrit QU'ICI en gros : `CreatePriceBlock` porte le champ, pas un second
 * chiffre focal — le même prix s'affichait trois fois (ligne, bloc prix, pied).
 */
export function CreateSentence({
  type, what, startTime, endTime, dateLabel, durationLabel, moneyLabel, conflictLabel,
}: CreateSentenceProps) {
  const { th } = useTheme();
  const clash = !!conflictLabel;

  // Un montant se pose en chiffre focal ; « offert » / « aucune facturation » sont des mots et
  // crèveraient la grille typographique à 30 px.
  const isAmount = /\d/.test(moneyLabel);

  return (
    <FormHero
      testId="create-sentence"
      color={TYPE_META[type].color}
      icon={TYPE_META[type].icon}
      title={what}
      verdict={clash ? `⚠ ${conflictLabel}` : 'Créneau libre ✓'}
      verdictTone={clash ? 'warn' : 'ok'}
      facts={<>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
          <Icon name="clock" size={13} color={th.textFaint} />
          <b style={{ fontFamily: th.fontMono, fontSize: 13.5, fontWeight: 600, color: th.text }}>
            {startTime} → {endTime}
          </b>
        </span>
        <span style={{ whiteSpace: 'nowrap' }}>{dateLabel} · {durationLabel}</span>
      </>}
      aside={isAmount
        ? <div style={{ ...moneyStyle(th, 'display'), lineHeight: 1 }}>{moneyLabel}</div>
        : <div style={{
            fontFamily: th.fontDisplay, fontSize: 17, fontWeight: 700, color: th.textMute,
            lineHeight: 1.15,
          }}>{moneyLabel}</div>}
    />
  );
}
