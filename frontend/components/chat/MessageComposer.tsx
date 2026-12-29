'use client';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Icon } from '@/components/ui/Icon';
import { CHAT_EMOJIS } from '@/lib/chat/chatEmojis';
import { PushNudge } from '@/components/notifications/PushNudge';

const MAX_DRAFT_LEN = 2000;
const clamp = (s: string) => s.slice(0, MAX_DRAFT_LEN);

// Composeur des TROIS chats (privé, partie ouverte, groupe d'épreuve — le groupe avait le
// sien, un `<input>` d'une seule ligne sans aperçu de photo). Forme WhatsApp : une pilule
// unique qui porte 🙂, le texte et 📷, puis le bouton d'envoi rond à côté.
// Textarea auto-grow, Entrée = envoyer (Maj+Entrée = saut de ligne), 🙂 emojis (desktop
// seulement — sur mobile le clavier a les siens), 📷 photo avec préview.
// Throttle « typing » 3 s (fire-and-forget).
export function MessageComposer({ disabled, onSend, onSendImage, onTyping, initialDraft, placeholder = 'Votre message…' }: {
  disabled?: boolean;
  onSend: (body: string) => Promise<boolean>; // false = échec → draft restauré
  onSendImage: (file: File, caption: string) => Promise<boolean>;
  onTyping: () => void;
  initialDraft?: string;
  placeholder?: string;
}) {
  const { th } = useTheme();
  const isDesktop = useIsDesktop();
  const [draft, setDraft] = useState(clamp(initialDraft ?? ''));
  useEffect(() => {
    if (initialDraft) setDraft((d) => (d ? d : clamp(initialDraft)));
  }, [initialDraft]);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const lastTypingRef = useRef(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const throttledTyping = () => {
    const now = Date.now();
    if (now - lastTypingRef.current > 3000) { lastTypingRef.current = now; onTyping(); }
  };

  const send = async () => {
    if (sending || disabled) return;
    const body = draft.trim();
    if (pendingImage) {
      const file = pendingImage;
      setSending(true); setPendingImage(null); setDraft('');
      const ok = await onSendImage(file, body);
      if (!ok) { setPendingImage(file); setDraft(body); }
      setSending(false);
      return;
    }
    if (!body) return;
    setSending(true); setDraft('');
    const ok = await onSend(body);
    if (!ok) setDraft(body);
    setSending(false);
  };

  const idle = disabled || sending || (!draft.trim() && !pendingImage);
  const ghost = { border: 'none', background: 'transparent', cursor: disabled ? 'default' : 'pointer', lineHeight: 1, color: th.textMute, opacity: disabled ? 0.5 : 1 };

  return (
    <div style={{ position: 'relative', borderTop: `1px solid ${th.line}`, background: th.bg }}>
      {/* Une seule insertion pour les trois chats — ils montent tous ce composeur. */}
      <PushNudge reason="Être prévenu des réponses." style={{ margin: '10px 12px 0' }} />
      {emojiOpen && (
        <div role="menu" aria-label="Choisir un emoji"
          style={{ position: 'absolute', bottom: '100%', left: 12, right: 12, marginBottom: 8, background: th.surface,
            boxShadow: `inset 0 0 0 1px ${th.line}, 0 8px 24px rgba(0,0,0,0.18)`, borderRadius: 12, padding: 8,
            display: 'flex', flexWrap: 'wrap', gap: 2, maxHeight: 180, overflowY: 'auto' }}>
          {CHAT_EMOJIS.map((e) => (
            <button key={e} type="button" aria-label={`Emoji ${e}`} onClick={() => setDraft((d) => clamp(d + e))}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 22, lineHeight: 1, padding: 6, borderRadius: 8 }}>
              {e}
            </button>
          ))}
        </div>
      )}
      {pendingImage && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px 0' }}>
          {/* préview avant envoi */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={URL.createObjectURL(pendingImage)} alt="Aperçu de la photo"
            style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 10, border: `1px solid ${th.line}` }} />
          <button type="button" aria-label="Retirer la photo" onClick={() => setPendingImage(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 18 }}>×</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, padding: '10px 12px', paddingBottom: 'max(10px, env(safe-area-inset-bottom))', alignItems: 'flex-end' }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', gap: 2,
          background: th.surface, border: `1px solid ${th.line}`, borderRadius: 22, padding: '3px 6px 3px 4px' }}>
          {isDesktop && (
            <button type="button" aria-label="Emojis" aria-expanded={emojiOpen} disabled={disabled} onClick={() => setEmojiOpen((o) => !o)}
              style={{ ...ghost, fontSize: 18, padding: '7px 6px' }}>
              🙂
            </button>
          )}
          <textarea value={draft} rows={1} disabled={disabled}
            onChange={(e) => { setDraft(clamp(e.target.value)); throttledTyping(); }}
            onFocus={() => setEmojiOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEmojiOpen(false);
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
            }}
            placeholder={placeholder}
            style={{ flex: 1, minWidth: 0, resize: 'none', border: 'none', outline: 'none', background: 'transparent',
              padding: '8px 4px', fontFamily: th.fontUI, fontSize: 14, color: th.text, maxHeight: 120, opacity: disabled ? 0.5 : 1 }} />
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Choisir une photo"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setPendingImage(f); e.target.value = ''; }} />
          <button type="button" aria-label="Ajouter une photo" disabled={disabled} onClick={() => fileRef.current?.click()}
            style={{ ...ghost, fontSize: 16, padding: '8px 6px' }}>
            📷
          </button>
        </div>
        <button type="button" aria-label="Envoyer" title="Envoyer" onClick={send} disabled={idle}
          style={{ border: 'none', borderRadius: '50%', width: 40, height: 40, flexShrink: 0, background: th.accent, color: th.onAccent,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: idle ? 'default' : 'pointer', opacity: idle ? 0.5 : 1 }}>
          <Icon name="send" size={18} stroke={2} />
        </button>
      </div>
    </div>
  );
}
