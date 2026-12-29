'use client';
import { CSSProperties, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { blend, railCardShadow } from '@/lib/theme/theme';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { useLongPress } from '@/lib/hooks/useLongPress';
import { QUICK_REACTIONS } from '@/lib/chat/chatEmojis';
import { ChatMessage } from '@/lib/chat/chatMessage';
import { DmReaction } from '@/lib/api';

const AVATAR = 28;
const RADIUS = 16;
/** Le coin coupé de la première bulle d'une salve : la « queue », sans dessiner de triangle. */
const TAIL = 4;

/** Heure murale. `timezone` = celle du CLUB pour un chat de partie ; absente, l'heure locale. */
export function hhmm(iso: string, timezone?: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit', minute: '2-digit', ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(iso)).replace(':', 'h');
}

export function ChatBubble({
  message, mine, first, showAuthorName, timezone, read, hasMenu, quickOpen,
  onOpenMenu, onOpenImage, onPickReaction, onToggleReaction,
}: {
  message: ChatMessage;
  mine: boolean;
  first: boolean;
  showAuthorName: boolean;
  timezone?: string;
  /** `null` = ce fil n'a pas d'accusés de lecture (tout sauf la messagerie privée). */
  read: boolean | null;
  hasMenu: boolean;
  quickOpen: boolean;
  onOpenMenu: () => void;
  onOpenImage: () => void;
  onPickReaction: (emoji: string) => void;
  onToggleReaction: (r: DmReaction) => void;
}) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  const [near, setNear] = useState(false); // survol ou focus clavier : révèle le ⋮
  const longPress = useLongPress(onOpenMenu);

  const bg = mine ? th.accent : th.surface;
  const ink = mine ? th.onAccent : th.text;
  const metaInk = mine ? blend(th.onAccent, th.accent, 0.72) : th.textFaint;
  const imageOnly = !!message.imageSrc && !message.body;

  const bubble: CSSProperties = {
    // Une bulle qui porte une photo se serre AUTOUR d'elle (colonne) : en disposition
    // enroulée, elle gardait toute la largeur permise et la photo flottait dans un aplat.
    ...(message.imageSrc
      ? { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 2, padding: 4 }
      : { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 8, rowGap: 2, padding: '7px 12px 6px' }),
    background: bg, color: ink,
    // L'heure a quitté la ligne au-dessus de la bulle pour son coin bas droit : c'est ce qui
    // rend une salve lisible d'un bloc au lieu de la hacher d'un en-tête tous les 3 mots.
    borderRadius: RADIUS,
    ...(first ? (mine ? { borderTopRightRadius: TAIL } : { borderTopLeftRadius: TAIL }) : {}),
    boxShadow: mine ? undefined : railCardShadow(th),
    fontFamily: th.fontUI, fontSize: 14, lineHeight: 1.4,
    maxWidth: '100%', position: 'relative',
  };

  const meta: CSSProperties = {
    marginLeft: 'auto', alignSelf: 'flex-end', display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
    fontFamily: th.fontUI, fontSize: 11, color: metaInk, whiteSpace: 'nowrap',
  };
  const overlaidMeta: CSSProperties = {
    ...meta, position: 'absolute', right: 8, bottom: 8, marginLeft: 0,
    // Un voile plein sous l'encre : la lisibilité ne doit pas dépendre de la photo envoyée.
    background: 'rgba(0,0,0,0.45)', color: '#fff', borderRadius: 999, padding: '1px 8px',
  };

  const metaBlock = (overlaid: boolean, extra?: CSSProperties) => (
    <span style={overlaid ? overlaidMeta : { ...meta, ...extra }}>
      {message.edited && !message.deleted && <span>modifié ·</span>}
      <span>{hhmm(message.createdAt, timezone)}</span>
      {mine && !message.deleted && read !== null && (
        <span aria-label={read ? 'Lu' : 'Envoyé'}
          style={{ color: read ? (overlaid ? '#fff' : th.onAccent) : undefined, fontSize: 12 }}>
          {read ? '✓✓' : '✓'}
        </span>
      )}
    </span>
  );

  return (
    <div
      style={{
        display: 'flex', flexDirection: mine ? 'row-reverse' : 'row', gap: 8, alignItems: 'flex-start',
        marginTop: first ? 8 : 2,
        marginBottom: message.reactions.length > 0 ? 10 : 0,
      }}
      onMouseEnter={() => setNear(true)}
      onMouseLeave={() => setNear(false)}
    >
      {/* Mon propre avatar ne s'affiche jamais — je sais qui je suis, et c'est autant de
          largeur rendue au texte sur téléphone. Celui des autres n'apparaît qu'en tête de
          salve ; les bulles suivantes gardent la gouttière pour rester alignées. */}
      {!mine && (first
        ? <Avatar firstName={message.firstName} lastName={message.lastName} avatarUrl={message.avatarUrl} size={AVATAR} color={colorForSeed(message.authorId)} />
        : <span aria-hidden style={{ width: AVATAR, flexShrink: 0 }} />)}

      <div style={{ maxWidth: '76%', minWidth: 0, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {showAuthorName && !mine && first && (
          <div style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: th.textMute, margin: '0 0 2px 4px' }}>
            {message.authorName}
          </div>
        )}

        <div style={bubble} {...longPress}>
          {message.imageSrc && (
            <span style={{ position: 'relative', display: 'block' }}>
              <button type="button" aria-label="Agrandir la photo" onClick={onOpenImage}
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'zoom-in', display: 'block' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={message.imageSrc} alt={`Photo de ${message.authorName}`}
                  style={{ display: 'block', maxWidth: '100%', maxHeight: 260, borderRadius: RADIUS - 4 }} />
              </button>
              {imageOnly && metaBlock(true)}
            </span>
          )}
          {message.deleted ? (
            <span style={{ fontStyle: 'italic', opacity: 0.6 }}>message supprimé</span>
          ) : (
            message.body && (
              <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: message.imageSrc ? '2px 8px 2px' : 0 }}>
                {message.body}
              </span>
            )
          )}
          {!imageOnly && metaBlock(false, { padding: message.imageSrc ? '0 8px 4px' : 0 })}
        </div>

        {message.reactions.length > 0 && (
          // La pastille CHEVAUCHE le bas de la bulle au lieu d'ajouter une ligne à chaque
          // message réagi (motif WhatsApp/Messenger).
          <div style={{ display: 'flex', gap: 4, marginTop: -8, marginRight: mine ? 6 : 0, marginLeft: mine ? 0 : 6, position: 'relative', zIndex: 1 }}>
            {message.reactions.map((r) => (
              <button key={r.emoji} type="button" aria-label={`Réaction ${r.emoji} (${r.userIds.length})`}
                onClick={() => onToggleReaction(r)}
                style={{ border: `1px solid ${th.line}`, background: th.bg, borderRadius: 999,
                  padding: '1px 7px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12, color: th.text,
                  boxShadow: railCardShadow(th) }}>
                {r.emoji} {r.userIds.length}
              </button>
            ))}
          </div>
        )}

        {quickOpen && (
          <div role="menu" aria-label="Réactions rapides"
            style={{ position: 'absolute', zIndex: 5, bottom: '100%', [mine ? 'right' : 'left']: 0, marginBottom: 4,
              background: th.bg, boxShadow: `inset 0 0 0 1px ${th.line}, 0 8px 24px rgba(0,0,0,0.18)`,
              borderRadius: 999, padding: '4px 8px', display: 'flex', gap: 4 }}>
            {QUICK_REACTIONS.map((e) => (
              <button key={e} type="button" aria-label={`Réaction ${e}`} onClick={() => onPickReaction(e)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 4 }}>
                {e}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Les quatre liens qui traînaient sous chaque bulle tiennent maintenant dans ce seul
          déclencheur. Il NOMME son message (auteur + heure) : une liste en offrirait sinon
          quarante d'affilée, tous homonymes — pour le lecteur d'écran comme pour les tests. */}
      {hasMenu && (
        <button type="button" aria-label={`Actions — message de ${message.authorName} à ${hhmm(message.createdAt, timezone)}`}
          onClick={onOpenMenu} onFocus={() => setNear(true)} onBlur={() => setNear(false)}
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint,
            fontSize: 15, lineHeight: 1, padding: '4px 2px', alignSelf: 'center', flexShrink: 0,
            // Desktop : il ne paraît qu'au survol (ou au focus clavier) — posé en permanence,
            // il remet sous chaque bulle le bruit que cette refonte enlève. Tactile : discret
            // mais VISIBLE, l'appui long seul ne se devine pas.
            opacity: near ? 1 : (isDesktop ? 0 : 0.4), transition: 'opacity .15s ease' }}>
          ⋮
        </button>
      )}
    </div>
  );
}
