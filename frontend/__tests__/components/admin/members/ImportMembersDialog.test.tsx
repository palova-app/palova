import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { ImportMembersDialog } from '../../../../components/admin/members/ImportMembersDialog';

const adminImportMembers = jest.fn();
jest.mock('../../../../lib/api', () => ({
  api: { adminImportMembers: (...a: unknown[]) => adminImportMembers(...a) },
}));

const onImported = jest.fn();
const onClose = jest.fn();

function mount() {
  return render(
    <ThemeProvider>
      <ImportMembersDialog clubId="club-1" token="tok" onClose={onClose} onImported={onImported} />
    </ThemeProvider>,
  );
}

/** Dépose un fichier sur l'input caché. `File.text()` n'existe pas dans jsdom : on le pose. */
async function drop(content: string, name = 'adherents.csv') {
  const input = screen.getByLabelText('Choisir le fichier des adhérents') as HTMLInputElement;
  const file = new File([content], name, { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
  await waitFor(() => expect(screen.getByText(name)).toBeInTheDocument());
}

beforeEach(() => jest.clearAllMocks());

// ⚠️ Le geste est en DEUX temps : un gérant ne lancera pas un import de 400 lignes qu'il ne
// peut pas relire avant de valider. Rien ne doit partir au serveur au dépôt du fichier.
it('ne poste rien tant que le fichier n’est pas validé', async () => {
  mount();
  await drop('Prénom;Nom;Email\nA;B;a@b.fr\n');
  expect(adminImportMembers).not.toHaveBeenCalled();
  expect(screen.getByText('1 adhérent')).toBeInTheDocument();
});

it('poste les lignes parsées, puis annonce le résultat', async () => {
  adminImportMembers.mockResolvedValue({ created: 2, attached: 1, total: 3, rejected: [] });
  mount();
  await drop('Prénom;Nom;Email\nA;B;a@b.fr\nC;D;c@d.fr\n');
  fireEvent.click(screen.getByRole('button', { name: /Importer 2 adhérents/ }));

  await waitFor(() => expect(adminImportMembers).toHaveBeenCalledWith(
    'club-1',
    [
      expect.objectContaining({ firstName: 'A', lastName: 'B', email: 'a@b.fr' }),
      expect.objectContaining({ firstName: 'C', lastName: 'D', email: 'c@d.fr' }),
    ],
    'tok',
  ));
  expect(await screen.findByText(/2 comptes créés/)).toBeInTheDocument();
  expect(screen.getByText(/1 adhésion rattachée/)).toBeInTheDocument();
  expect(onImported).toHaveBeenCalled();
});

// ⚠️ Le cas normal d'un fichier ADOC, et il doit être DIT : ces membres n'auront jamais d'email.
it('annonce combien d’adhérents sont sans adresse email', async () => {
  mount();
  await drop('Prénom;Nom;Email\nA;B;a@b.fr\nC;D;\nE;F;\n');
  expect(screen.getByText('3 adhérents')).toBeInTheDocument();
  expect(screen.getByText(/sans adresse email/)).toBeInTheDocument();
  expect(screen.getByText('2')).toBeInTheDocument();
});

it('montre les lignes à revoir sans bloquer l’import du reste', async () => {
  mount();
  await drop('Prénom;Nom\nA;B\n;C\n');
  expect(screen.getByText('1 adhérent')).toBeInTheDocument();
  expect(screen.getByText(/Ligne 3/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Importer 1 adhérent/ })).toBeEnabled();
});

it('en-tête sans Prénom/Nom : rien à importer, le bouton reste inerte', async () => {
  mount();
  await drop('Identifiant;Adresse\n1;x@y.fr\n');
  expect(screen.getByText(/introuvables dans l’en-tête/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Importer$/ })).toBeDisabled();
});

it('un refus du serveur est affiché en clair', async () => {
  adminImportMembers.mockRejectedValue(new Error('IMPORT_TOO_LARGE'));
  mount();
  await drop('Prénom;Nom\nA;B\n');
  fireEvent.click(screen.getByRole('button', { name: /Importer 1 adhérent/ }));
  expect(await screen.findByText(/scindez-le en plusieurs parties/)).toBeInTheDocument();
});
