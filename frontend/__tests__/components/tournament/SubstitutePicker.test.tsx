import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubstitutePicker } from '@/components/tournament/SubstitutePicker';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { SubstituteCandidate } from '@/lib/tournament/markTable';

const candidates: SubstituteCandidate[] = [
  { userId: 'b2', firstName: 'Leo', lastName: 'M', avatarUrl: null, benchSource: 'FORFEIT', origin: 'BENCH', release: null, ineligible: null },
  { userId: 'w1', firstName: 'Lea', lastName: 'B', avatarUrl: null, benchSource: null, origin: 'WAITLIST', release: { regId: 'rw', partnerName: 'Marc P', waitlistPosition: 1 }, ineligible: null },
  { userId: 'x1', firstName: 'Anne', lastName: 'R', avatarUrl: null, benchSource: null, origin: 'WAITLIST', release: { regId: 'rw2', partnerName: 'Hugo T', waitlistPosition: 2 }, ineligible: 'ne convient pas à ce tableau (Messieurs)' },
];

function setup(onPick = jest.fn(), onContact = jest.fn()) {
  render(
    <ThemeProvider>
      <SubstitutePicker replacedName="Kevin Vasseur" candidates={candidates}
        onPick={onPick} onContact={onContact} onSearch={jest.fn()} onClose={jest.fn()} />
    </ThemeProvider>,
  );
  return { onPick, onContact };
}

it('titre la feuille par le joueur REMPLACE', () => {
  setup();
  expect(screen.getByText(/qui prend la place de kevin vasseur/i)).toBeInTheDocument();
});

it('ecrit la consequence d\'un candidat de la liste d\'attente AVANT le tap', () => {
  setup();
  expect(screen.getByText(/marc p passe au banc/i)).toBeInTheDocument();
});

it('un candidat du banc n\'annonce aucune consequence', () => {
  setup();
  expect(screen.queryByText(/leo m.*passe au banc/i)).not.toBeInTheDocument();
});

it('remonte le candidat choisi avec son origine', async () => {
  const { onPick } = setup();
  // Ancré en début de nom : la ligne du candidat commence par son nom ("Leo M forfait…"),
  // le bouton "Écrire à Leo M" commence par "Écrire" — sans l'ancre les deux boutons matchent
  // /leo m/i (le nom y apparaît aussi) et getByRole lève une erreur d'ambiguïté.
  await userEvent.click(screen.getByRole('button', { name: /^leo m/i }));
  expect(onPick).toHaveBeenCalledWith(candidates[0]);
});

it('un ineligible est visible, desactive, et affiche sa raison', async () => {
  const { onPick } = setup();
  const anne = screen.getByRole('button', { name: /^anne r/i });
  expect(anne).toBeDisabled();
  expect(screen.getByText(/ne convient pas à ce tableau/i)).toBeInTheDocument();
  await userEvent.click(anne);
  expect(onPick).not.toHaveBeenCalled();
});

it('le bouton ecrire ne choisit PAS le candidat', async () => {
  const { onPick, onContact } = setup();
  await userEvent.click(screen.getByRole('button', { name: /écrire à lea b/i }));
  expect(onContact).toHaveBeenCalledWith(candidates[1]);
  expect(onPick).not.toHaveBeenCalled();
});
