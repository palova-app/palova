import { render, screen } from '@testing-library/react';
import { UnpublishedBanner } from '@/components/club/UnpublishedBanner';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

const wrap = (badge: string | null) =>
  render(<ThemeProvider><UnpublishedBanner badge={badge} /></ThemeProvider>);

describe('UnpublishedBanner', () => {
  // ⚠️ Le bandeau est monté dans le LAYOUT RACINE, donc sur `/me/*` aussi — où un simple
  // adhérent passe encore. Sans cette garde il lit « vous seul le voyez » et se voit offrir
  // « Publier mon site », qu'il ne peut pas actionner.
  it('rien sans badge : le lecteur n’est pas de l’équipe (ou le site est publié)', () => {
    wrap(null);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('prévient l’équipe, en nommant ce que voient les visiteurs', () => {
    wrap('Site en travaux');
    expect(screen.getByRole('status')).toHaveTextContent(/vous seul le voyez/i);
    expect(screen.getByRole('status')).toHaveTextContent('Site en travaux');
    expect(screen.getByRole('link', { name: /Publier mon site/i }))
      .toHaveAttribute('href', '/admin/settings?tab=visibilite');
  });
});
