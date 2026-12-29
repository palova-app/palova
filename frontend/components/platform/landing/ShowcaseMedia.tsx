'use client';
import { useEffect, useRef, useState } from 'react';
import type { ShowcaseMediaDef } from '@/lib/club/landingContent';

const fill: React.CSSProperties = {
  display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center',
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Le média d'une section : image fixe, vidéo ou séquence d'images.
 * ⚠️ La vidéo n'est posée qu'à l'approche (IntersectionObserver) : huit sections de médias
 * chargés d'emblée, c'est la page qui rame sur le téléphone de celui qui arrive de LinkedIn.
 * ⚠️ `muted` + `playsInline` sont les deux conditions de la lecture automatique sur iPhone.
 * ⚠️ Mouvement réduit demandé ⇒ l'image fixe, jamais la vidéo ni la séquence.
 */
export function ShowcaseMedia({ media }: { media: ShowcaseMediaDef }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [still, setStill] = useState(false);
  const [frame, setFrame] = useState(0);

  useEffect(() => { setStill(prefersReducedMotion()); }, []);

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);

  const seq = media.sequence;
  useEffect(() => {
    if (!seq || seq.length < 2 || still || !near) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % seq.length), 1800);
    return () => clearInterval(t);
  }, [seq, still, near]);

  const img = (src: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${src}.webp`} srcSet={`${src}.webp 1x, ${src}@2x.webp 2x`}
      alt={media.alt} loading="lazy" decoding="async" style={fill}
    />
  );

  let body: React.ReactNode;
  if (media.video && !still) {
    body = (
      <video
        autoPlay muted loop playsInline preload="none" poster={`${media.still}.webp`}
        aria-label={media.alt} style={fill}
      >
        {near && <source src={media.video} type="video/mp4" />}
      </video>
    );
  } else if (seq && seq.length > 0 && !still) {
    body = img(seq[frame]);
  } else {
    body = img(media.still);
  }
  return <div ref={ref} style={{ width: '100%', height: '100%' }}>{body}</div>;
}
