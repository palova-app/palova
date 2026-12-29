import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { MatchResultModal } from '@/components/match/MatchResultModal';

jest.mock('@/lib/api', () => ({
  __esModule: true,
  api: {
    recordMatchResult: jest.fn().mockResolvedValue({ id: 'm1', status: 'PENDING' }),
    correctMatchScore: jest.fn().mockResolvedValue({ ok: true }),
    markMatchUnfinished: jest.fn().mockResolvedValue({ ok: true }),
  },
  assetUrl: (u: string) => u,
}));
import { api } from '@/lib/api';

const players = [
  { userId: 'u1', firstName: 'Alice', lastName: 'Martin', avatarUrl: null },
  { userId: 'u2', firstName: 'Bob', lastName: 'Durand', avatarUrl: null },
  { userId: 'u3', firstName: 'Chloe', lastName: 'Roy', avatarUrl: null },
  { userId: 'u4', firstName: 'David', lastName: 'Petit', avatarUrl: null },
];
const fullTeams = { u1: 1, u2: 1, u3: 2, u4: 2 } as Record<string, 1 | 2>;

const renderModal = (extra: Record<string, unknown> = {}) =>
  render(<ThemeProvider><MatchResultModal reservationId="r1" players={players} token="t" onClose={() => {}} onSaved={() => {}} {...extra} /></ThemeProvider>);

const type = (digits: number[]) => digits.forEach((d) => fireEvent.click(screen.getByTestId(`key-${d}`)));

beforeEach(() => {
  (api.recordMatchResult as jest.Mock).mockClear();
  (api.correctMatchScore as jest.Mock).mockClear();
});

it('saisit un 6-4 6-3 au pavé et enregistre le bon payload', async () => {
  const onSaved = jest.fn();
  renderModal({ initialTeams: fullTeams, onSaved });
  type([6, 4, 6, 3]);
  fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
  await waitFor(() => expect(api.recordMatchResult).toHaveBeenCalled());
  const call = (api.recordMatchResult as jest.Mock).mock.calls.at(-1)!;
  expect(call[0]).toBe('r1');
  expect(call[1].teams[1]).toEqual(expect.arrayContaining(['u1', 'u2']));
  expect(call[1].teams[2]).toEqual(expect.arrayContaining(['u3', 'u4']));
  expect(call[1].sets).toEqual([[6, 4], [6, 3]]);
  expect(onSaved).toHaveBeenCalled();
});

// ⚠️ Une seule manche gagnée ne suffit plus depuis le 2026-08-12 : un match valide compte
// 2 ou 3 manches, avec un vainqueur strict. Le bouton reste donc désactivé à 1-0.
it('Enregistrer désactivé tant que le score ne désigne pas un vainqueur', () => {
  renderModal({ initialTeams: fullTeams });
  expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeDisabled();
  type([6, 4]); // une seule manche : pas encore un match
  expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeDisabled();
  type([6, 3]); // 2-0 pour l'Éq.1
  expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeEnabled();
});

it('à 1-1 (6-4 puis 4-6) aucun vainqueur : Enregistrer reste désactivé', () => {
  renderModal({ initialTeams: fullTeams });
  type([6, 4, 4, 6]); // set 1 Éq.1, set 2 Éq.2 → égalité, il faut un 3e set
  expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeDisabled();
});

it('taper une case la resélectionne pour corriger', () => {
  renderModal({ initialTeams: fullTeams });
  type([6, 4]);
  fireEvent.click(screen.getByTestId('cell-0-1'));
  type([7]);
  expect(screen.getByTestId('cell-0-1')).toHaveTextContent('7');
});

it('⌫ efface la dernière case remplie', () => {
  renderModal({ initialTeams: fullTeams });
  type([6, 4]); // curseur sur s1 Éq.1 (vide)
  fireEvent.click(screen.getByTestId('key-back'));
  expect(screen.getByTestId('cell-0-2')).toHaveTextContent('');
});

it('le CTA porte le résumé du vainqueur', () => {
  renderModal({ initialTeams: fullTeams });
  type([6, 4, 6, 3]);
  expect(screen.getByRole('button', { name: /Victoire Alice/ })).toBeInTheDocument();
});

const playersWithPseudo = [
  { userId: 'u1', firstName: 'Alice', lastName: 'Martin', pseudo: 'padlo', avatarUrl: null },
  { userId: 'u2', firstName: 'Bob', lastName: 'Durand', avatarUrl: null },
  { userId: 'u3', firstName: 'Chloe', lastName: 'Roy', avatarUrl: null },
  { userId: 'u4', firstName: 'David', lastName: 'Petit', avatarUrl: null },
];

// Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
// encore — pour verrouiller qu'il n'affleure plus ni dans l'affectation ni dans le CTA.
it('affiche le nom dans la liste d\'affectation même quand le payload porte un pseudo', () => {
  renderModal({ players: playersWithPseudo, initialTeams: fullTeams });
  fireEvent.click(screen.getByText('Modifier les équipes'));
  expect(screen.getByText('Alice Martin')).toBeInTheDocument();
  expect(screen.queryByText('padlo')).not.toBeInTheDocument();
});

it('le résumé de victoire nomme le joueur, pseudo ignoré', () => {
  renderModal({ players: playersWithPseudo, initialTeams: fullTeams });
  type([6, 4, 6, 3]);
  expect(screen.getByRole('button', { name: /Victoire Alice/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /padlo/ })).not.toBeInTheDocument();
});

it('affiche la ligne de contexte quand context est fourni', () => {
  renderModal({ initialTeams: fullTeams, context: { whenIso: '2026-06-20T16:30:00Z', tz: 'Europe/Paris', courtName: 'Court 2' } });
  expect(screen.getByText(/Court 2/)).toBeInTheDocument();
});

describe('affectation des équipes', () => {
  it('mode résumé quand initialTeams complet, « Modifier les équipes » révèle l\'affectation', () => {
    renderModal({ initialTeams: fullTeams });
    expect(screen.getByText('Modifier les équipes')).toBeInTheDocument();
    expect(screen.queryByTestId('team1-u1')).toBeNull();
    fireEvent.click(screen.getByText('Modifier les équipes'));
    expect(screen.getByTestId('team1-u1')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('team2-u3')).toHaveAttribute('data-active', 'true');
  });

  it('initialTeams incomplet : affectation d\'abord, pavé après « Continuer »', () => {
    renderModal({ initialTeams: { u1: 1, u2: 1 } });
    expect(screen.getByTestId('team1-u1')).toBeInTheDocument();
    expect(screen.queryByTestId('key-6')).toBeNull();
    fireEvent.click(screen.getByTestId('team2-u3'));
    fireEvent.click(screen.getByTestId('team2-u4'));
    fireEvent.click(screen.getByRole('button', { name: /Continuer/ }));
    expect(screen.getByTestId('key-6')).toBeInTheDocument();
  });
});

describe('Amicale / Classée', () => {
  it('résa privée : segmented Classée par défaut, envoie competitive=false si Amicale', async () => {
    renderModal({ initialTeams: fullTeams });
    fireEvent.click(screen.getByRole('button', { name: /Amicale/ }));
    type([6, 4, 6, 3]);
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    await waitFor(() => expect(api.recordMatchResult).toHaveBeenCalled());
    expect((api.recordMatchResult as jest.Mock).mock.calls.at(-1)![1].competitive).toBe(false);
  });

  it('partie ouverte (locked) : badge statique, pas de bouton de bascule', () => {
    renderModal({ initialTeams: fullTeams, locked: true, competitive: false });
    expect(screen.getByText(/Amicale — le niveau ne bouge pas/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Classée/ })).toBeNull();
  });
});

// ⚠️ En correction on ne touche QUE les manches. Le réglage Classée/Amicale doit disparaître :
// sinon un perdant repasserait son match en amicale pour effacer la défaite de son niveau. Ce
// n'est pas qu'un masquage — `correctScore` (serveur) n'accepte pas ce champ non plus.
describe('mode correction', () => {
  const renderCorrection = (extra: Record<string, unknown> = {}) =>
    renderModal({ correctMatchId: 'm1', initialSets: [[6, 4], [3, 6], [10, 8]], initialTeams: fullTeams, ...extra });

  it('titre « Corriger le score » et pas de réglage Classée/Amicale', () => {
    renderCorrection();
    expect(screen.getByRole('heading', { name: /Corriger le score/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Amicale$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Classée$/ })).toBeNull();
  });

  it('la grille arrive pré-remplie avec le score en cours', () => {
    renderCorrection();
    expect(screen.getByTestId('cell-0-1')).toHaveTextContent('6');
    expect(screen.getByTestId('cell-2-2')).toHaveTextContent('8');
  });

  it('ouvre directement sur le score, jamais sur l affectation des équipes', () => {
    renderCorrection({ initialTeams: undefined });
    expect(screen.queryByTestId('team1-u1')).toBeNull();
    expect(screen.getByTestId('cell-0-1')).toBeInTheDocument();
  });

  it('enregistre via correctMatchScore, pas via recordMatchResult', async () => {
    const onSaved = jest.fn();
    renderCorrection({ onSaved });
    fireEvent.click(screen.getByTestId('cell-2-1'));
    type([9]);
    fireEvent.click(screen.getByRole('button', { name: /Corriger/ }));
    await waitFor(() => expect(api.correctMatchScore).toHaveBeenCalled());
    expect(api.recordMatchResult).not.toHaveBeenCalled();
    expect((api.correctMatchScore as jest.Mock).mock.calls.at(-1)![0]).toBe('m1');
    expect(onSaved).toHaveBeenCalled();
  });
});

// ⚠️ La seule sortie honnête pour un match interrompu (blessure, pluie, « 2-2 dans la 3ᵉ ») :
// avant, il fallait ne rien saisir (et se faire relancer 7 jours) ou laisser tomber la manche
// inachevée, ce qui donnait la victoire à l'équipe 1 PAR CONVENTION et comptait pour le niveau.
describe('match non terminé', () => {
  it('demande confirmation, puis clôt la partie sans score', async () => {
    const onSaved = jest.fn();
    renderModal({ initialTeams: fullTeams, onSaved });
    fireEvent.click(screen.getByRole('button', { name: 'Match non terminé' }));
    expect(screen.getByText(/Personne n’aura gagné/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(api.markMatchUnfinished).toHaveBeenCalledWith('r1', 't'));
    expect(api.recordMatchResult).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalled();
  });

  it('n apparaît pas en mode correction', () => {
    renderModal({ correctMatchId: 'm1', initialSets: [[6, 4], [6, 3]], initialTeams: fullTeams });
    expect(screen.queryByRole('button', { name: 'Match non terminé' })).toBeNull();
  });
});

// ⚠️ Vu à l'écran le 2026-08-12 : le lien s'affichait dans la feuille de correction. Or
// `correctScore` n'accepte QUE des manches — une composition modifiée serait silencieusement
// ignorée à l'enregistrement, et un geste qui ne fait rien est pire qu'un geste absent.
it('mode correction : pas de « Modifier les équipes »', () => {
  renderModal({ correctMatchId: 'm1', initialSets: [[6, 4], [6, 3]], initialTeams: fullTeams });
  expect(screen.queryByText('Modifier les équipes')).not.toBeInTheDocument();
});

// Sur ordinateur, viser six cases de 34 px à la souris pour poser quatre chiffres est absurde.
// ⚠️ Le pavé reste affiché : sur téléphone il EST la saisie à la main.
describe('saisie au clavier', () => {
  const key = (k: string) => fireEvent.keyDown(window, { key: k });

  it('tape un 6-4 6-3 au clavier et enregistre le bon payload', async () => {
    renderModal({ initialTeams: fullTeams });
    ['6', '4', '6', '3'].forEach(key);
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    await waitFor(() => expect(api.recordMatchResult).toHaveBeenCalled());
    expect((api.recordMatchResult as jest.Mock).mock.calls.at(-1)![1].sets).toEqual([[6, 4], [6, 3]]);
  });

  it('tape un super tie-break à deux chiffres', async () => {
    renderModal({ initialTeams: fullTeams });
    ['6', '4', '4', '6'].forEach(key); // 1-1, curseur sur la 3e manche
    ['1', '0', '8'].forEach(key);      // 10 puis 8
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    await waitFor(() => expect(api.recordMatchResult).toHaveBeenCalled());
    expect((api.recordMatchResult as jest.Mock).mock.calls.at(-1)![1].sets).toEqual([[6, 4], [4, 6], [10, 8]]);
  });

  it('Backspace efface la dernière case saisie', () => {
    renderModal({ initialTeams: fullTeams });
    ['6', '4'].forEach(key);
    // ⚠️ Sans cette assertion le test passerait AUSSI sans clavier branché : la case est vide
    // au départ, donc « elle est vide après Backspace » ne prouve rien.
    expect(screen.getByTestId('cell-0-2')).toHaveTextContent('4');
    key('Backspace');
    expect(screen.getByTestId('cell-0-2')).toHaveTextContent('');
  });

  it('le pavé reste affiché : le clavier ne le remplace pas', () => {
    renderModal({ initialTeams: fullTeams });
    expect(screen.getByTestId('key-9')).toBeInTheDocument();
  });

  // ⚠️ L'écouteur ne doit pas vivre pendant l'affectation des équipes, où les chiffres n'ont
  // aucun sens et où « 1 » / « 2 » sont les libellés des boutons d'équipe.
  it('ne réagit pas au clavier pendant l affectation des équipes', () => {
    renderModal(); // sans initialTeams ⇒ phase « assign »
    key('6');
    expect(screen.queryByTestId('cell-0-1')).not.toBeInTheDocument();
  });
});

describe('la feuille dit pourquoi elle refuse', () => {
  it('reste muette à l ouverture, puis nomme la cause', () => {
    renderModal({ initialTeams: fullTeams });
    expect(screen.queryByText(/Remplis les deux cases/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('key-6'));
    expect(screen.getByText('Remplis les deux cases de la manche.')).toBeInTheDocument();
  });

  it('nomme l absence de vainqueur à une manche partout', () => {
    renderModal({ initialTeams: fullTeams });
    type([6, 4, 4, 6]);
    expect(screen.getByText('Il faut un vainqueur : 2-0 ou 2-1.')).toBeInTheDocument();
  });

  it('se tait quand le score est enregistrable', () => {
    renderModal({ initialTeams: fullTeams });
    type([6, 4, 6, 3]);
    expect(screen.queryByText(/Il faut/)).not.toBeInTheDocument();
  });
});
