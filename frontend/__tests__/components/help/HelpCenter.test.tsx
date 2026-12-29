import { render, screen, fireEvent } from '@testing-library/react';
import { HelpCenter } from '@/components/help/HelpCenter';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { HelpEntry } from '@/lib/admin/helpContent';

jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const ENTRIES: HelpEntry[] = [
  { id: 'palier', category: 'Réglages, légal & facturation', question: 'Quels sont les paliers ?', answer: 'Selon les membres actifs.', roles: ['owner'], link: { href: '/admin/billing', label: 'Ouvrir Abonnement Palova' } },
  { id: 'promo', category: 'Caisse, offres & abonnements', question: 'Créer une promotion ?', answer: 'Ouvrez **Offres & tarifs**.', roles: ['admin'], link: { href: '/admin/packages?tab=promotions', label: 'Ouvrir Promotions' } },
  { id: 'deplacer', category: 'Planning & réservations', question: 'Déplacer une réservation ?', answer: 'Depuis le planning.', roles: ['staff'] },
  { id: 'eleve', category: 'Cours & coachs', question: 'Inscrire un élève ?', answer: 'Depuis Mes cours.', roles: ['coach'] },
  { id: 'wallet', category: 'Membres & communauté', question: 'Où est le portefeuille ?', answer: 'Dans le profil.', roles: ['player'] },
];

const renderHelp = (props = {}) =>
  render(<ThemeProvider><HelpCenter entries={ENTRIES} {...props} /></ThemeProvider>);

it('affiche tout par défaut, groupé par rubrique', () => {
  renderHelp();
  expect(screen.getByText('Quels sont les paliers ?')).toBeInTheDocument();
  expect(screen.getByText('Inscrire un élève ?')).toBeInTheDocument();
  // ⚠️ Le titre de rubrique est mis en capitales par CSS (`textTransform`) : dans le DOM
  // il garde sa casse d'origine. Chercher 'PLANNING & RÉSERVATIONS' ne trouverait rien.
  expect(screen.getByText('Planning & réservations')).toBeInTheDocument();
});

it('filtre sur Staff : masque le gérant et le coach, garde le staff', () => {
  renderHelp();
  fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
  expect(screen.queryByText('Quels sont les paliers ?')).not.toBeInTheDocument();
  expect(screen.queryByText('Inscrire un élève ?')).not.toBeInTheDocument();
  expect(screen.getByText('Déplacer une réservation ?')).toBeInTheDocument();
});

it('« Tout voir » ramène tout', () => {
  renderHelp();
  fireEvent.click(screen.getByRole('button', { name: 'Coach' }));
  expect(screen.queryByText('Déplacer une réservation ?')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tout voir' }));
  expect(screen.getByText('Déplacer une réservation ?')).toBeInTheDocument();
});

it('cherche sans accents et aplatit les rubriques', () => {
  renderHelp();
  fireEvent.change(screen.getByLabelText('Rechercher dans l’aide'), { target: { value: 'reservation' } });
  expect(screen.getByText('Déplacer une réservation ?')).toBeInTheDocument();
  expect(screen.queryByText('Créer une promotion ?')).not.toBeInTheDocument();
  expect(screen.queryByText('Planning & réservations')).not.toBeInTheDocument();
});

it('annonce un état vide quand la recherche ne donne rien', () => {
  renderHelp();
  fireEvent.change(screen.getByLabelText('Rechercher dans l’aide'), { target: { value: 'zzzz' } });
  expect(screen.getByText(/aucune réponse/i)).toBeInTheDocument();
});

it('compte les réponses affichées', () => {
  renderHelp();
  fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
  expect(screen.getByText('1 réponse sur 5')).toBeInTheDocument();
});

it('masque le lien profond quand le lecteur n’a pas le rang', () => {
  renderHelp({ viewerRole: 'STAFF' });
  fireEvent.click(screen.getByRole('button', { name: /créer une promotion/i }));
  expect(screen.queryByRole('link', { name: /Ouvrir Promotions/ })).not.toBeInTheDocument();
});

it('affiche le lien profond quand le lecteur a le rang', () => {
  renderHelp({ viewerRole: 'ADMIN' });
  fireEvent.click(screen.getByRole('button', { name: /créer une promotion/i }));
  expect(screen.getByRole('link', { name: /Ouvrir Promotions/ })).toHaveAttribute('href', '/admin/packages?tab=promotions');
});

it('porte la pastille de rôle de chaque entrée', () => {
  renderHelp();
  // ⚠️ Choisir des libellés qui ne sont PAS des pastilles de filtre : 'Gérant' et 'Coach'
  // existent aussi comme boutons, `getByText` y trouverait deux nœuds et échouerait.
  expect(screen.getByText('Staff+')).toBeInTheDocument();
  expect(screen.getByText('Adhérent')).toBeInTheDocument();
});

it('pré-sélectionne le rôle demandé', () => {
  renderHelp({ initialRole: 'coach' });
  expect(screen.getByText('Inscrire un élève ?')).toBeInTheDocument();
  expect(screen.queryByText('Déplacer une réservation ?')).not.toBeInTheDocument();
});
