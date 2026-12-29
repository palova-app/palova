'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';

// Accès à la fiche d'un terrain depuis Réserver, PARTAGÉ par la vue cartes et la vue grille —
// deux rendus dériveraient (cf. ParticipantsGrid/TeamsGrid). Le ⓘ gris de 13-15 px qui portait
// seul ce geste ne se lisait pas comme un geste : l'accent du club dit « tapable », et le mot
// « Fiche » dit vers quoi.
// ⚠️ `variant="row"` (vue grille) ne pose AUCUN mot et prend le NOM du terrain comme cible :
// sa colonne est figée (sticky), chaque pixel qu'elle gagne est un créneau en moins à l'écran
// sur téléphone. La cible y est déjà large, c'est le nom entier.
// ⚠️ La condition d'affichage reste chez l'appelant (`resource.hasProfile`) : offrir une fiche
// à un terrain sans photo ni description ne montrerait que ce que la carte affiche déjà.
export function CourtProfileLink({ name, onClick, variant = 'card' }: {
  name: string;
  onClick: () => void;
  variant?: 'card' | 'row';
}) {
  const { th } = useTheme();
  const base = {
    border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
    display: 'inline-flex', alignItems: 'center', fontFamily: th.fontUI, lineHeight: 1.1,
  } as const;

  if (variant === 'row') {
    return (
      <button type="button" aria-label={`Voir la fiche de ${name}`} onClick={onClick}
        style={{ ...base, gap: 4, fontWeight: 700, fontSize: 12.5, color: th.text, verticalAlign: 'middle', textAlign: 'left' }}>
        {name}
        <Icon name="info" size={13} color={th.accentInk} />
      </button>
    );
  }

  return (
    <button type="button" aria-label={`Voir la fiche de ${name}`} onClick={onClick}
      style={{ ...base, gap: 4, fontWeight: 700, fontSize: 12.5, color: th.accentInk }}>
      <Icon name="info" size={14} color={th.accentInk} />
      Fiche
    </button>
  );
}
