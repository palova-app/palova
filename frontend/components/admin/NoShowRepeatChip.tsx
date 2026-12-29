'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';

/**
 * Récidive d'absence, posée À CÔTÉ du bouton qui débite — donc AVANT le clic.
 *
 * ⚠️ La modale de débit annonçait déjà « déjà facturé N fois », mais seulement une fois le
 * geste engagé : le club décidait de prélever sur une carte sans savoir qu'il l'avait déjà
 * fait. Pire, le décompte est CLUB-WIDE — le débit précédent porte sur une AUTRE réservation,
 * il n'apparaît donc nulle part dans les encaissements de celle qu'on regarde, et la mention
 * semblait sortie de nulle part. D'où le libellé, qui dit d'où vient le chiffre.
 *
 * ⚠️ Composant PARTAGÉ par les deux surfaces qui portent le bouton (modale du planning,
 * `CollectPanel` de Ventes & journée) : deux copies dériveraient.
 */
export function NoShowRepeatChip({ count }: { count?: number }) {
  const { th } = useTheme();
  if (!count || count <= 0) return null;

  return (
    <span
      title="Débits d'absence déjà appliqués à ce joueur dans ce club, toutes réservations confondues."
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        borderRadius: 999, padding: '4px 10px',
        background: `${ACCENTS.coral}1a`, border: `1px solid ${ACCENTS.coral}55`,
        color: ACCENTS.coral, fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700,
      }}
    >
      ⚠️ déjà {count} absence{count > 1 ? 's' : ''} facturée{count > 1 ? 's' : ''} à ce joueur
    </span>
  );
}
