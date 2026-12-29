import { render, screen, fireEvent } from '@testing-library/react';
import { HelpBrowser } from '@/components/help/HelpBrowser';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const ENTRIES = [
  { id: 'a', category: 'Réserver un terrain', question: 'Comment réserver ?', answer: 'Depuis Réserver.' },
  { id: 'b', category: 'Mon niveau & mes résultats', question: 'Comment marche le niveau ?', answer: 'Glicko.' },
];

const renderBrowser = (props = {}) =>
  render(<ThemeProvider><HelpBrowser entries={ENTRIES} categories={['Réserver un terrain', 'Mon niveau & mes résultats']} {...props} /></ThemeProvider>);

// Au-delà du seuil de repli (25 réponses REÇUES) : 3 rubriques, 28 réponses au total.
const ABOVE_THRESHOLD_CATEGORIES = ['Réserver un terrain', 'Payer, carnets & abonnements', 'Mon niveau & mes résultats'];
function buildAboveThresholdEntries() {
  const counts = [10, 10, 8];
  const entries: { id: string; category: string; question: string; answer: string }[] = [];
  ABOVE_THRESHOLD_CATEGORIES.forEach((cat, ci) => {
    for (let i = 0; i < counts[ci]; i++) {
      entries.push({ id: `${ci}-${i}`, category: cat, question: `Question ${ci}-${i} ?`, answer: `Réponse ${ci}-${i}.` });
    }
  });
  return entries;
}
const ABOVE_THRESHOLD = buildAboveThresholdEntries();

afterEach(() => window.history.replaceState(null, '', '/'));

it('groupe par rubrique, dans l’ordre fourni', () => {
  renderBrowser();
  expect(screen.getByText('Réserver un terrain')).toBeInTheDocument();
  expect(screen.getByText('Comment réserver ?')).toBeInTheDocument();
});

it('cherche sans accents et aplatit les rubriques', () => {
  renderBrowser();
  fireEvent.change(screen.getByLabelText('Rechercher dans l’aide'), { target: { value: 'reserver' } });
  expect(screen.getByText('Comment réserver ?')).toBeInTheDocument();
  expect(screen.queryByText('Comment marche le niveau ?')).not.toBeInTheDocument();
  expect(screen.queryByText('Réserver un terrain')).not.toBeInTheDocument();
});

it('annonce un état vide', () => {
  renderBrowser();
  fireEvent.change(screen.getByLabelText('Rechercher dans l’aide'), { target: { value: 'zzz' } });
  expect(screen.getByText(/aucune réponse/i)).toBeInTheDocument();
});

it('n’affiche AUCUNE pastille de rôle', () => {
  renderBrowser();
  expect(screen.queryByText('Staff+')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Gérant' })).not.toBeInTheDocument();
});

it('sous le seuil (2 réponses) : tout reste déplié, pas de bouton de rubrique', () => {
  renderBrowser();
  expect(screen.queryByRole('button', { name: /réserver un terrain/i })).not.toBeInTheDocument();
  expect(screen.getByText('Comment réserver ?')).toBeInTheDocument();
});

it('au-delà de 25 réponses reçues : les rubriques se replient par défaut', () => {
  renderBrowser({ entries: ABOVE_THRESHOLD, categories: ABOVE_THRESHOLD_CATEGORIES });
  expect(screen.queryByText('Question 0-0 ?')).not.toBeInTheDocument();
  const btn = screen.getByRole('button', { name: /réserver un terrain/i });
  expect(btn).toHaveAttribute('aria-expanded', 'false');
});

it('un clic sur une rubrique révèle SES questions, pas celles des autres', () => {
  renderBrowser({ entries: ABOVE_THRESHOLD, categories: ABOVE_THRESHOLD_CATEGORIES });
  fireEvent.click(screen.getByRole('button', { name: /réserver un terrain/i }));
  expect(screen.getByText('Question 0-0 ?')).toBeInTheDocument();
  expect(screen.queryByText('Question 1-0 ?')).not.toBeInTheDocument();
});

it('deux rubriques peuvent rester ouvertes en même temps', () => {
  renderBrowser({ entries: ABOVE_THRESHOLD, categories: ABOVE_THRESHOLD_CATEGORIES });
  fireEvent.click(screen.getByRole('button', { name: /réserver un terrain/i }));
  fireEvent.click(screen.getByRole('button', { name: /payer, carnets/i }));
  expect(screen.getByText('Question 0-0 ?')).toBeInTheDocument();
  expect(screen.getByText('Question 1-0 ?')).toBeInTheDocument();
});

it('une ancre ouvre la rubrique visée ET la réponse visée', () => {
  window.history.replaceState(null, '', '#1-3');
  renderBrowser({ entries: ABOVE_THRESHOLD, categories: ABOVE_THRESHOLD_CATEGORIES });
  expect(screen.getByRole('button', { name: /payer, carnets/i })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Question 1-3 ?')).toBeInTheDocument();
  expect(screen.getByText('Réponse 1-3.')).toBeInTheDocument();
});

it('exactement au seuil (25 réponses) : tout reste déplié, pas de bouton de rubrique', () => {
  const atThreshold = ABOVE_THRESHOLD.slice(0, 25);
  renderBrowser({ entries: atThreshold, categories: ABOVE_THRESHOLD_CATEGORIES });
  expect(screen.queryByRole('button', { name: /réserver un terrain/i })).not.toBeInTheDocument();
  expect(screen.getByText('Question 0-0 ?')).toBeInTheDocument();
});

it('un cran au-dessus du seuil (26 réponses) : les rubriques se replient', () => {
  const justAbove = ABOVE_THRESHOLD.slice(0, 26);
  renderBrowser({ entries: justAbove, categories: ABOVE_THRESHOLD_CATEGORIES });
  expect(screen.getByRole('button', { name: /réserver un terrain/i })).toHaveAttribute('aria-expanded', 'false');
});
