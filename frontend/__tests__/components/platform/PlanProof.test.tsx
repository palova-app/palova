import { render, screen } from '@testing-library/react';
import { PlanProof } from '@/components/platform/PlanProof';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

const wrap = () => render(<ThemeProvider><PlanProof /></ThemeProvider>);

describe('PlanProof', () => {
  it('affiche les arguments du modèle gratuit (texte provisoire 2026-11-29)', () => {
    wrap();
    expect(screen.getByText(/Gratuit pour les clubs/)).toBeInTheDocument();
    expect(screen.getByText(/Sans engagement/)).toBeInTheDocument();
    expect(screen.getByText(/Aucune carte bancaire/)).toBeInTheDocument();
  });

  // ⚠️ Un frais de réservation en ligne payé par le joueur peut exister : « aucune commission »
  // deviendrait faux le jour où il est allumé.
  it('ne promet jamais « aucune commission »', () => {
    wrap();
    expect(screen.queryByText(/commission/i)).not.toBeInTheDocument();
  });
});
