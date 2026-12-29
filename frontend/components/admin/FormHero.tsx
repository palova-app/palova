'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { blend, inkOn } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';

export type HeroTone = 'ok' | 'warn' | 'neutral';

export interface FormHeroProps {
  /** Couleur de la NATURE de l'objet créé — lavis, glyphe, liseré. */
  color: string;
  icon: IconName;
  /** Ce qu'on est en train de créer, en une ligne. Tronqué, jamais replié. */
  title: string;
  /** La bande de faits sous le titre (heures, dates, effectifs…). */
  facts?: ReactNode;
  /** Le coin haut-droit : un montant, ou rien. */
  aside?: ReactNode;
  /** Le seul verdict de la carte : ce que le geste va produire, ou ce qui l'empêche. */
  verdict: string;
  verdictTone?: HeroTone;
  testId?: string;
}

/**
 * La carte hero d'une modale de création : ce qui va être créé, toujours vrai, toujours visible
 * pendant qu'on descend le formulaire. Écrite UNE fois, montée par les TROIS modales —
 * « Nouvel événement » du planning (via `CreateSentence`), « Nouveau tournoi », « Nouvel event ».
 *
 * ⚠️ Elle porte la COULEUR DE LA NATURE de l'objet : c'est le seul retour immédiat au type
 * choisi, qui sinon ne se voit qu'une fois l'objet créé.
 *
 * ⚠️ Le verdict est une PASTILLE, et son glyphe vit DANS le texte (« ✓ », « ⚠ ») — jamais une
 * icône ajoutée devant, qui donnait « ✓ Créneau libre ✓ ».
 *
 * ⚠️ Une phrase ne se découpe pas en spans : JSX ne pose aucune espace entre deux frères, donc
 * `textContent` devient « soit13 €par joueur » et toute recherche par texte, test compris, tombe
 * à côté. Composer les faits en une chaîne, ou séparer par des nœuds qui portent leurs espaces.
 */
export function FormHero({
  color, icon, title, facts, aside, verdict, verdictTone = 'neutral', testId,
}: FormHeroProps) {
  const { th } = useTheme();
  const statusTint = verdictTone === 'warn' ? th.danger
    : verdictTone === 'ok' ? th.successInk
    : th.textMute;

  return (
    // Bandeau COLLANT : la carte doit rester vraie ET visible pendant qu'on descend le
    // formulaire. Le bandeau est opaque (`th.surface`) — sans lui, le contenu défilant
    // apparaîtrait dans les angles arrondis de la carte.
    <div style={{ position: 'sticky', top: 0, zIndex: 5, background: th.surface, paddingTop: 4, paddingBottom: 14 }}>
      <div
        data-testid={testId}
        style={{
          position: 'relative', overflow: 'hidden',
          background: th.surface2, borderRadius: 18,
          boxShadow: `inset 0 0 0 1px ${blend(color, th.surface2, 0.34)}`,
          padding: '14px 16px',
        }}
      >
        {/* Lavis diagonal à la couleur de la nature (purement décoratif).
            ⚠️ Deux arrêts, pas un dégradé linéaire vers le vide : posé à 18 % sur un fond sable,
            le lavis d'origine ne se voyait tout simplement pas — la carte se lisait beige. */}
        <div aria-hidden style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: `linear-gradient(122deg, ${color}42 0%, ${color}14 38%, transparent 72%)`,
        }} />

        <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 13 }}>
          <span aria-hidden style={{
            width: 42, height: 42, flex: '0 0 auto', borderRadius: 13,
            background: color, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name={icon} size={21} color={inkOn(color)} />
          </span>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{
              fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 700, letterSpacing: -0.4,
              color: th.text, lineHeight: 1.15,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{title}</div>

            {facts && (
              <div style={{
                marginTop: 5, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap',
                fontFamily: th.fontUI, fontSize: 13, color: th.textMute,
              }}>{facts}</div>
            )}
          </div>

          {aside && (
            <div style={{ textAlign: 'right', flex: '0 0 auto', maxWidth: 136 }}>{aside}</div>
          )}
        </div>

        {/* Le verdict est indenté sous le titre, aligné sur la colonne de texte — collé au bord
            il pendait sous le glyphe. */}
        <div style={{ position: 'relative', marginTop: 10, display: 'flex', paddingLeft: 55 }}>
          <span style={{
            display: 'inline-flex', alignItems: 'center',
            fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
            color: statusTint, background: blend(statusTint, th.surface2, 0.13),
            boxShadow: `inset 0 0 0 1px ${blend(statusTint, th.surface2, 0.32)}`,
            borderRadius: 999, padding: '4px 11px',
          }}>{verdict}</span>
        </div>
      </div>
    </div>
  );
}
