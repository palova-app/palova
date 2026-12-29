'use client';
import { useState, type ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';

// Briques partagées par les fiches event et tournoi : pastille de statut
// d'inscription, bouton « Se désinscrire ». (L'ancienne carte « À propos » a été
// retirée : les deux fiches rendent désormais la description en paragraphe léger.)

/** Pastille ronde + titre + sous-titre. Inscrit = accent (bleu marque),
 *  liste d'attente = apricot. `waitlistPos` affine le titre d'attente.
 *  `compact` : tout sur une ligne (sous-titre inline, pastille réduite). */
export function RegistrationStatus({ confirmed, waitlistPos, subtitle, compact }: { confirmed: boolean; waitlistPos?: number | null; subtitle?: string; compact?: boolean }) {
  const { th } = useTheme();
  const tint = confirmed ? th.accent : ACCENTS.apricot;
  const title = confirmed
    ? 'Vous êtes inscrit'
    : `En liste d'attente${waitlistPos != null ? ` · position n°${waitlistPos}` : ''}`;
  const sub = subtitle ?? (confirmed ? 'Votre place est confirmée' : 'Vous serez prévenu si une place se libère');
  if (compact) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
        <span style={{
          width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: th.mode === 'floodlit' ? `${tint}26` : `${tint}2e`,
        }}>
          <Icon name={confirmed ? 'check' : 'clock'} size={15} color={confirmed ? th.accentInk : tint} />
        </span>
        <span style={{ fontFamily: th.fontDisplay, fontSize: 15, fontWeight: 600, letterSpacing: -0.2, color: th.text, lineHeight: 1.3 }}>{title}</span>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>· {sub}</span>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{
        width: 40, height: 40, borderRadius: '50%', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: th.mode === 'floodlit' ? `${tint}26` : `${tint}2e`,
      }}>
        <Icon name={confirmed ? 'check' : 'clock'} size={21} color={confirmed ? th.accentInk : tint} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontFamily: th.fontDisplay, fontSize: 17, fontWeight: 600, letterSpacing: -0.2, color: th.text, lineHeight: 1.25 }}>{title}</div>
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 2 }}>{sub}</div>
      </div>
    </div>
  );
}

/**
 * Carte « mon inscription » des fiches event et cours : statut à GAUCHE, action à DROITE
 * sur la même rangée (elle passe dessous sur écran étroit).
 *
 * ⚠️ « Se désinscrire » ne descend plus sous un filet en pleine largeur : à 46 px de haut
 * sur toute la carte, le geste de départ pesait plus lourd que l'inscription qu'il annule.
 * C'est une pastille (`small`), le même gabarit que dans la carte de binôme d'un tournoi.
 * ⚠️ Rendu ICI en un seul exemplaire — la pile (statut · filet · bouton) était recopiée mot
 * pour mot dans `events/[id]` et `cours/[id]`, deux jumelles vouées à dériver.
 * ⚠️ `note` (inscriptions closes, cours commencé) reste sur SA ligne, pleine largeur : c'est
 * une phrase, elle serait illisible coincée à droite d'un titre.
 */
export function RegistrationCard({ confirmed, waitlistPos, action, note }: {
  confirmed: boolean;
  waitlistPos?: number | null;
  action?: ReactNode;
  note?: ReactNode;
}) {
  const { th } = useTheme();
  return (
    <div style={{
      background: th.surface, borderRadius: 16, padding: '14px 16px', boxShadow: `inset 0 0 0 1px ${th.line}`,
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 auto', minWidth: 0 }}>
          <RegistrationStatus confirmed={confirmed} waitlistPos={waitlistPos} />
        </div>
        {action && <div style={{ marginLeft: 'auto', flexShrink: 0 }}>{action}</div>}
      </div>
      {note && (
        <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, lineHeight: 1.5 }}>{note}</span>
      )}
    </div>
  );
}

/** Bouton « Se désinscrire » discret : filet neutre au repos, teinte coral au
 *  survol (signale le départ sans dramatiser). Pleine largeur par défaut.
 *  `small` : gabarit pill (s'aligne sur AddPlayerPill dans une rangée d'actions). */
export function LeaveButton({ onClick, disabled, label = 'Se désinscrire', full = true, small = false }: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  full?: boolean;
  small?: boolean;
}) {
  const { th } = useTheme();
  const [hover, setHover] = useState(false);
  const active = hover && !disabled;
  return (
    <button type="button" onClick={disabled ? undefined : onClick} disabled={disabled}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{
        width: full ? '100%' : 'auto', height: small ? 32 : 46, padding: small ? '0 13px' : '0 18px', borderRadius: small ? 999 : 12,
        cursor: disabled ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: small ? 6 : 8,
        border: `1.5px solid ${active ? ACCENTS.coral : th.line}`,
        background: active ? `${ACCENTS.coral}14` : 'transparent',
        color: active ? ACCENTS.coral : th.textMute,
        fontFamily: th.fontUI, fontWeight: 600, fontSize: small ? 12.5 : 14.5,
        transition: 'border-color .15s, background .15s, color .15s', opacity: disabled ? 0.5 : 1,
        WebkitTapHighlightColor: 'transparent',
      }}>
      <Icon name="x" size={small ? 14 : 17} color={active ? ACCENTS.coral : th.textMute} />{label}
    </button>
  );
}
