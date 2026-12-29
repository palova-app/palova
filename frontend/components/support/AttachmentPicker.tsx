'use client';

import { useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import {
  MAX_SUPPORT_ATTACHMENTS, MAX_SUPPORT_ATTACHMENT_BYTES, SUPPORT_ATTACHMENT_ACCEPT,
  SUPPORT_ATTACHMENT_TYPES, formatFileSize,
} from '@/lib/supportAttachments';

/**
 * Sélecteur de pièces jointes partagé par /contact et /admin/support « Nous écrire ».
 * Les gardes ici sont un confort : le serveur reste seul juge (ATTACHMENT_TOO_LARGE,
 * TOO_MANY_ATTACHMENTS, ATTACHMENT_TYPE_REJECTED).
 */
export function AttachmentPicker({
  files, onChange, disabled,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  const { th } = useTheme();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const addFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setError(null);
    const room = MAX_SUPPORT_ATTACHMENTS - files.length;
    if (room <= 0) { setError('3 fichiers maximum.'); return; }
    const accepted: File[] = [];
    let rejectionMessage: string | null = null;
    for (const f of Array.from(picked)) {
      if (accepted.length >= room) break;
      if (!SUPPORT_ATTACHMENT_TYPES.includes(f.type)) { rejectionMessage = 'Formats acceptés : JPEG, PNG, WebP, PDF.'; continue; }
      if (f.size > MAX_SUPPORT_ATTACHMENT_BYTES) { rejectionMessage = '5 Mo maximum par fichier.'; continue; }
      accepted.push(f);
    }
    if (rejectionMessage) setError(rejectionMessage);
    if (accepted.length) onChange([...files, ...accepted]);
  };

  const remove = (index: number) => onChange(files.filter((_, i) => i !== index));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input ref={inputRef} type="file" multiple hidden accept={SUPPORT_ATTACHMENT_ACCEPT}
        aria-label="Ajouter une pièce jointe" disabled={disabled}
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />

      {files.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} style={{
              display: 'flex', alignItems: 'center', gap: 8, fontFamily: th.fontUI, fontSize: 13,
              color: th.text, background: th.surface2, borderRadius: 10, padding: '6px 10px',
            }}>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
              <span style={{ color: th.textFaint, fontSize: 12 }}>{formatFileSize(f.size)}</span>
              <button type="button" aria-label={`Retirer ${f.name}`} disabled={disabled} onClick={() => remove(i)}
                style={{ border: 'none', background: 'transparent', cursor: disabled ? 'default' : 'pointer', color: th.textMute, fontSize: 16, lineHeight: 1, padding: 2 }}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" style={{ margin: 0, fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{error}</p>
      )}

      {files.length < MAX_SUPPORT_ATTACHMENTS && (
        <button type="button" disabled={disabled} onClick={() => inputRef.current?.click()}
          style={{
            alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6,
            border: `1px solid ${th.line}`, borderRadius: 10, background: 'transparent',
            cursor: disabled ? 'default' : 'pointer', color: th.text, fontFamily: th.fontUI,
            fontSize: 13, fontWeight: 600, padding: '7px 12px', opacity: disabled ? 0.5 : 1,
          }}>
          + Joindre un fichier
        </button>
      )}

      <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>
        Images ou PDF, 5 Mo max, 3 fichiers maximum.
      </p>
    </div>
  );
}
