'use client';
import { useEffect, useRef, useState } from 'react';
import { QrCode } from '@/components/ui/QrCode';
import { Icon } from '@/components/ui/Icon';

/** Code QR et actions de partage pour les fiches d'activités. */
export function SharePanel({ url, qrTitle, hint, shareText }: {
  url: string;
  qrTitle: string;
  hint: string;
  shareText?: string;
}) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCanShare(typeof navigator.share === 'function');
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  const copy = async () => {
    setError('');
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Impossible de copier le lien. Réessayez.');
    }
  };

  const share = async () => {
    setError('');
    try {
      await navigator.share({ title: qrTitle, ...(shareText ? { text: shareText } : {}), url });
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === 'AbortError')) {
        setError('Partage indisponible. Utilisez « Copier le lien ».');
      }
    }
  };

  return (
    <section aria-label="Partager la page" className="tp-panel tp-share">
      <h2><span className="tp-status-icon" aria-hidden="true"><Icon name="share" size={20} /></span>Partager la page</h2>
      <div className="tp-qr">
        <div className="tp-qr-code"><QrCode value={url} size={128} title={qrTitle} /></div>
        <p>{hint}</p>
      </div>
      <div className="tp-share-actions">
        <button type="button" className="tp-share-url" onClick={copy}>
          <span aria-live="polite">{copied ? 'Lien copié !' : 'Copier le lien'}</span>
          <span aria-hidden="true"><Icon name={copied ? 'check' : 'copy'} size={16} /></span>
        </button>
        {canShare && <button type="button" className="tp-share-url tp-share-native" onClick={share}>
          Partager<span aria-hidden="true"><Icon name="share" size={16} /></span>
        </button>}
      </div>
      {error && <p className="tp-share-error" role="alert">{error}</p>}
    </section>
  );
}
