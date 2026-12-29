'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SHOWCASE } from '@/lib/club/landingContent';
import { LandingHeader, PAGE_BG } from './LandingHeader';
import { LandingHero } from './LandingHero';
import { LandingSports } from './LandingSports';
import { LandingManages } from './LandingManages';
import { ShowcaseSection } from './ShowcaseSection';
import { LandingAutonomy } from './LandingAutonomy';
import { LandingPricingTeaser } from './LandingPricingTeaser';
import { LandingFaq } from './LandingFaq';
import { LandingAccess } from './LandingAccess';
import { TopicLinks } from './TopicLinks';

/**
 * La page vitrine (/pour-les-clubs), celle vers laquelle pointent les posts LinkedIn et Instagram.
 * ⚠️ OUVERTE À TOUS en prod alors que le reste est fermé (`lib/access/openPaths.ts`) : elle ne doit
 * contenir AUCUN lien vers une page fermée (`/login`, `/clubs/new`, `/`). Un test le garde.
 * ⚠️ Ni ADOC ni Ten'Up, aucune signature du fondateur (décision d'Emil du 2026-08-24).
 */
export function ClubLandingPage() {
  const { mode } = useTheme();
  return (
    <div id="haut" style={{ minHeight: '100vh', background: PAGE_BG[mode], overflowX: 'clip' }}>
      <LandingHeader />
      <main>
        <LandingHero />
        <div style={{ height: 20 }} />
        <LandingSports />
        <LandingManages />
        {SHOWCASE.map((s, i) => <ShowcaseSection key={s.id} def={s} index={i} />)}
        <LandingAutonomy />
        <TopicLinks />
        <LandingPricingTeaser />
        <LandingFaq />
        <LandingAccess />
      </main>
    </div>
  );
}
