import { render, screen } from '@testing-library/react';
import { ThemeProvider, ThemeOverride, useTheme } from '@/lib/theme/ThemeProvider';
import type { Theme } from '@/lib/theme/theme';

function Probe() {
  const { th } = useTheme();
  return <span data-testid="probe">{th.surface}</span>;
}
const toRed = (th: Theme): Theme => ({ ...th, surface: '#ff0000' });

describe('ThemeOverride', () => {
  it('réécrit th pour ses descendants seulement', () => {
    render(
      <ThemeProvider>
        <Probe />
        <ThemeOverride transform={toRed}><Probe /></ThemeOverride>
      </ThemeProvider>,
    );
    const [outside, inside] = screen.getAllByTestId('probe');
    expect(outside.textContent).not.toBe('#ff0000');
    expect(inside.textContent).toBe('#ff0000');
  });

  it('ne repeint pas le document (le fournisseur racine s’en charge)', () => {
    render(<ThemeProvider><ThemeOverride transform={toRed}><Probe /></ThemeOverride></ThemeProvider>);
    expect(document.body.style.background).not.toContain('255, 0, 0');
  });
});
