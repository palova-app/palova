'use client';
import { ReactNode } from 'react';

/**
 * Le cadre d'appareil autour d'une capture. ⚠️ Couleurs FIXES dans les deux modes : c'est un
 * objet (un téléphone, un écran), pas une surface de la page — même règle que l'ancien
 * `MockupWindow`. Les ratios suivent les captures produites par `scripts/vitrine/` (390×844,
 * 1440×900, 1920×1080) : les changer ici sans les changer là-bas rognerait les images.
 */
export function DeviceFrame({ kind, children }: { kind: 'phone' | 'screen' | 'tv'; children: ReactNode }) {
  if (kind === 'phone') {
    return (
      <div style={{
        width: 'min(300px, 76vw)', aspectRatio: '390 / 844', borderRadius: 46, padding: 10,
        background: '#14161b', margin: '0 auto',
        boxShadow: '0 50px 90px -34px rgba(20,32,60,0.50), 0 18px 36px -18px rgba(20,32,60,0.30), 0 0 0 1px rgba(255,255,255,0.07) inset',
      }}>
        <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 36, overflow: 'hidden', background: '#fff' }}>
          {children}
          <span aria-hidden="true" style={{
            position: 'absolute', top: 9, left: '50%', transform: 'translateX(-50%)',
            width: 84, height: 24, borderRadius: 14, background: '#14161b',
          }} />
        </div>
      </div>
    );
  }
  const tv = kind === 'tv';
  return (
    <div style={{ width: '100%', maxWidth: 660, margin: '0 auto' }}>
      <div style={{
        borderRadius: tv ? 16 : 12, padding: tv ? 11 : 0, background: tv ? '#14161b' : '#fff', overflow: 'hidden',
        boxShadow: '0 50px 90px -40px rgba(20,32,60,0.50), 0 18px 36px -20px rgba(20,32,60,0.28), 0 0 0 1px rgba(20,32,60,0.08)',
      }}>
        {!tv && (
          <div aria-hidden="true" style={{ display: 'flex', gap: 6, padding: '10px 12px', background: '#f3f5f9', borderBottom: '1px solid #e6e9ef' }}>
            {['#ff5f57', '#febc2e', '#28c840'].map((c) => <span key={c} style={{ width: 10, height: 10, borderRadius: 5, background: c }} />)}
          </div>
        )}
        <div style={{ aspectRatio: tv ? '1920 / 1080' : '1440 / 900', overflow: 'hidden', borderRadius: tv ? 5 : 0, background: '#fff' }}>
          {children}
        </div>
      </div>
      {tv && <div aria-hidden="true" style={{ width: 130, height: 12, margin: '0 auto', background: '#14161b', borderRadius: '0 0 10px 10px' }} />}
    </div>
  );
}
