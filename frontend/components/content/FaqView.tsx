'use client';

import { useMemo } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { HelpBrowser, type HelpBrowserEntry } from '@/components/help/HelpBrowser';
import { PLATFORM_FAQ } from '@/lib/platform/platformContent';

/**
 * FAQ publique de la PLATEFORME (destinée aux gérants de club qui découvrent Palova).
 * La FAQ du club vit sur /aide — /faq y redirige sur un hôte club (cf. app/faq/page.tsx),
 * donc cette vue ne sert plus jamais de contenu de club.
 */
export function FaqView() {
  const { th } = useTheme();
  const entries: HelpBrowserEntry[] = useMemo(
    () => PLATFORM_FAQ.map((e, i) => ({ id: `p${i}`, ...e })),
    [],
  );
  const categories = useMemo(() => {
    const order: string[] = [];
    for (const e of entries) if (!order.includes(e.category)) order.push(e.category);
    return order;
  }, [entries]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ fontFamily: th.fontUI, fontSize: 28, fontWeight: 800, letterSpacing: -0.4, color: th.text, margin: '0 0 -4px' }}>
        Questions fréquentes
      </h1>
      <HelpBrowser entries={entries} categories={categories} />
    </div>
  );
}
