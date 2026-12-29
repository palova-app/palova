import { render, screen, fireEvent, act } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { MatchTeams, MatchPlayerData } from '@/components/match/MatchTeams';

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

const players: MatchPlayerData[] = [
  { userId: 'a', firstName: 'Marc', lastName: 'A', isOrganizer: true, team: 1 },
  { userId: 'b', firstName: 'Paul', lastName: 'B', team: 1 },
  { userId: 'c', firstName: 'Lea',  lastName: 'C', team: 2 },
];

describe('MatchTeams (mini-terrain)', () => {
  it('rend le terrain : deux équipes, VS, noms complets (large par défaut)', () => {
    wrap(<MatchTeams players={players} capacity={4} />);
    expect(screen.getByText('VS')).toBeInTheDocument();
    expect(screen.getByText('Équipe 1')).toBeInTheDocument();
    expect(screen.getByText('Équipe 2')).toBeInTheDocument();
    expect(screen.getByText('Marc A')).toBeInTheDocument();
    expect(screen.getByText('Lea C')).toBeInTheDocument();
  });

  it('lecture seule : « Place libre » sur les places vides, aucun bouton', () => {
    wrap(<MatchTeams players={players} capacity={4} />);
    expect(screen.getAllByText('Place libre')).toHaveLength(1);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('affiche le repère G (1er) / D (2e) par équipe en double, places vides comprises', () => {
    wrap(<MatchTeams players={players} capacity={4} />);
    // team1: Marc=G, Paul=D ; team2: Lea=G + place vide D → 2×G, 2×D
    expect(screen.getAllByText('G')).toHaveLength(2);
    expect(screen.getAllByText('D')).toHaveLength(2);
  });

  it("l'équipe 2 est rendue à l'envers : son G est dans la diagonale du G de l'équipe 1", () => {
    wrap(<MatchTeams capacity={4} players={[
      { userId: 'a', firstName: 'Marc', lastName: 'A', team: 1, slot: 0 },
      { userId: 'b', firstName: 'Paul', lastName: 'B', team: 1, slot: 1 },
      { userId: 'c', firstName: 'Lea', lastName: 'C', team: 2, slot: 0 },
      { userId: 'd', firstName: 'Zoe', lastName: 'D', team: 2, slot: 1 },
    ]} />);
    // Ordre du DOM = colonne 1 de haut en bas, puis colonne 2 de haut en bas.
    const cells = Array.from(document.querySelectorAll('[data-player-slot]'));
    expect(cells.map((c) => [c.getAttribute('data-player-slot'), c.textContent?.includes('Marc A')
      ? 'Marc' : c.textContent?.includes('Paul B') ? 'Paul' : c.textContent?.includes('Lea C') ? 'Lea' : 'Zoe']))
      .toEqual([['G', 'Marc'], ['D', 'Paul'], ['D', 'Zoe'], ['G', 'Lea']]);
  });

  it("place libre de l'équipe 2 : la position à l'écran change, le slot émis reste le slot serveur", () => {
    const onJoinFree = jest.fn();
    wrap(<MatchTeams capacity={4} onJoinFree={onJoinFree} players={[
      { userId: 'c', firstName: 'Lea', lastName: 'C', team: 2, slot: 1 },
    ]} />);
    // Lea occupe D (rendu en HAUT de sa moitié) → la place libre est G, rendue en bas.
    const seats = screen.getAllByRole('button', { name: "Rejoindre l'équipe 2" });
    expect(seats).toHaveLength(1);
    fireEvent.click(seats[0]);
    expect(onJoinFree).toHaveBeenCalledWith(2, 0);
  });

  it("editable : tap joueur → feuille → « Passer dans l'équipe 2 » émet les maps teams + slots", () => {
    const onSetTeams = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} editable onSetTeams={onSetTeams} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Marc A' }));
    fireEvent.click(screen.getByRole('button', { name: /Passer dans l'équipe 2/ }));
    // Marc (t1, G) part en équipe 2 : place G prise par Lea → il va en D (slot 1) ;
    // Paul garde sa place D (slot 1) en équipe 1, Lea garde G (slot 0).
    expect(onSetTeams).toHaveBeenCalledWith({ a: 2, b: 1, c: 2 }, { a: 1, b: 1, c: 0 });
    // La feuille se referme après l'action.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it("un joueur seul avec slot: 1 rend à droite (piloté par la donnée serveur, sans mémoire d'instance)", () => {
    wrap(<MatchTeams players={[
      { userId: 'a', firstName: 'Marc', lastName: 'A', team: 1, slot: 1 },
    ]} capacity={4} />);
    expect(screen.getByText('Marc A').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'D');
  });

  it("le slot serveur prime sur l'ordre d'arrivée", () => {
    wrap(<MatchTeams players={[
      { userId: 'a', firstName: 'Marc', lastName: 'A', team: 1, slot: 1 },
      { userId: 'b', firstName: 'Paul', lastName: 'B', team: 1, slot: 0 },
    ]} capacity={4} />);
    expect(screen.getByText('Marc A').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'D');
    expect(screen.getByText('Paul B').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'G');
  });

  it('place libre : porte data-testid="empty-seat" même en lecture seule', () => {
    wrap(<MatchTeams players={players} capacity={4} />);
    expect(screen.getAllByTestId('empty-seat')).toHaveLength(1);
  });

  it('onJoinFree fourni : la place libre devient un bouton tapable, toujours data-testid="empty-seat"', () => {
    const onJoinFree = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} onJoinFree={onJoinFree} />);
    const btn = screen.getByRole('button', { name: "Rejoindre l'équipe 2" });
    expect(btn).toHaveAttribute('data-testid', 'empty-seat');
    expect(btn).toHaveStyle({ pointerEvents: 'auto' });
    fireEvent.click(btn);
    expect(onJoinFree).toHaveBeenCalledWith(2, 1);
  });

  it('onAddToTeam (editable) : le bouton "Ajouter" reste pointer-events auto', () => {
    wrap(<MatchTeams players={players} capacity={4} editable onSetTeams={jest.fn()} onAddToTeam={jest.fn()} />);
    expect(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).toHaveStyle({ pointerEvents: 'auto' });
  });

  it('onJoinFree : la place libre devient un bouton « Rejoindre » qui émet (équipe, place)', () => {
    const onJoinFree = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} onJoinFree={onJoinFree} />);
    const cells = screen.getAllByRole('button', { name: /Rejoindre l'équipe/ });
    expect(cells).toHaveLength(1); // a+b (éq.1) + c (éq.2) → une seule place libre (éq.2, D)
    expect(screen.queryByText('Place libre')).not.toBeInTheDocument();
    fireEvent.click(cells[0]);
    expect(onJoinFree).toHaveBeenCalledWith(2, 1);
  });

  it("priorité organisateur : editable + onAddToTeam gagne sur onJoinFree", () => {
    const onAdd = jest.fn(), onJoinFree = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} editable onAddToTeam={onAdd} onJoinFree={onJoinFree} />);
    expect(screen.queryByRole('button', { name: /Rejoindre l'équipe/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Ajouter un joueur à l'équipe 2" }));
    expect(onAdd).toHaveBeenCalledWith(2, 1);
    expect(onJoinFree).not.toHaveBeenCalled();
  });

  it('editable : la feuille propose Remplacer / Retirer pour un non-organisateur', () => {
    const onReplace = jest.fn(), onRemove = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} editable onReplace={onReplace} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Paul B' }));
    fireEvent.click(screen.getByRole('button', { name: /Remplacer par un autre joueur/ }));
    expect(onReplace).toHaveBeenCalledWith(expect.objectContaining({ userId: 'b' }));
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Paul B' }));
    fireEvent.click(screen.getByRole('button', { name: /Retirer de la partie/ }));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ userId: 'b' }));
  });

  it("editable : la feuille de l'organisateur n'a ni Retirer ni Remplacer (défauts)", () => {
    wrap(<MatchTeams players={players} capacity={4} editable onReplace={jest.fn()} onRemove={jest.fn()} onSetTeams={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Marc A' }));
    expect(screen.queryByRole('button', { name: /Retirer de la partie/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remplacer/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Passer dans l'équipe 2/ })).toBeInTheDocument();
  });

  it('editable : un « + » par place libre appelle onAddToTeam(côté, emplacement)', () => {
    const onAddToTeam = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} editable onAddToTeam={onAddToTeam} />);
    fireEvent.click(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ }));
    expect(onAddToTeam).toHaveBeenCalledWith(2, 1);
  });

  it('retirer le joueur de gauche laisse le droit à droite (emplacements fixes)', () => {
    const A: MatchPlayerData = { userId: 'a', firstName: 'Marc', lastName: 'A', team: 1 };
    const B: MatchPlayerData = { userId: 'b', firstName: 'Paul', lastName: 'B', team: 1 };
    const View = ({ pl }: { pl: MatchPlayerData[] }) => (
      <ThemeProvider><MatchTeams players={pl} capacity={4} onSetTeams={jest.fn()} /></ThemeProvider>
    );
    const { rerender } = render(<View pl={[A, B]} />);
    expect(screen.getByText('Paul B').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'D');
    rerender(<View pl={[B]} />);
    expect(screen.getByText('Paul B').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'D');
    expect(screen.queryByText('Marc A')).not.toBeInTheDocument();
  });

  it('étroit (ResizeObserver) : noms « Prénom N. », nom complet en title', () => {
    type ROEntry = { contentRect: { width: number } };
    let cb: ((entries: ROEntry[]) => void) | null = null;
    class ROCapture {
      constructor(fn: (entries: ROEntry[]) => void) { cb = fn; }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    const prev = global.ResizeObserver;
    // @ts-expect-error stub de test piloté
    global.ResizeObserver = ROCapture;
    try {
      const pl: MatchPlayerData[] = [
        { userId: 'a', firstName: 'Adam', lastName: 'Bernard', team: 1 },
        { userId: 'b', firstName: 'Karim', lastName: 'Benali', team: 2 },
      ];
      wrap(<MatchTeams players={pl} capacity={4} />);
      expect(screen.getByText('Adam Bernard')).toBeInTheDocument();
      act(() => cb?.([{ contentRect: { width: 300 } }]));
      expect(screen.getByText('Adam B.')).toBeInTheDocument();
      expect(screen.getByText('Adam B.')).toHaveAttribute('title', 'Adam Bernard');
      // Repasse en large → noms complets.
      act(() => cb?.([{ contentRect: { width: 600 } }]));
      expect(screen.getByText('Adam Bernard')).toBeInTheDocument();
    } finally {
      global.ResizeObserver = prev;
    }
  });

  it('busy : quadrants joueurs et « + » désactivés', () => {
    wrap(<MatchTeams players={players} capacity={4} editable busy onSetTeams={jest.fn()} onAddToTeam={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Actions pour Marc A' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).toBeDisabled();
  });

  it('activeTarget : la place libre visée porte data-target', () => {
    wrap(<MatchTeams players={players} capacity={4} editable onAddToTeam={jest.fn()} activeTarget={{ team: 2, slot: 1 }} />);
    expect(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).toHaveAttribute('data-target', 'true');
  });

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
  // encore — pour verrouiller qu'il ne remplace plus rien (cellule, aria-label, feuille).
  it('pseudo présent dans le payload : le nom reste affiché partout', () => {
    const pl: MatchPlayerData[] = [
      { userId: 'a', firstName: 'Marc', lastName: 'A', pseudo: 'SmashMaster', isOrganizer: true, team: 1 },
      { userId: 'b', firstName: 'Paul', lastName: 'B', team: 1 },
    ];
    // onSetTeams fourni : sans lui, la cellule de l'organisateur (a) n'a aucune action
    // disponible (repAllowed/remAllowed sont faux pour l'organisateur) et ne serait pas
    // un bouton du tout — cf. le test existant « la feuille de l'organisateur n'a ni
    // Retirer ni Remplacer » qui passe déjà onSetTeams pour la même raison.
    wrap(<MatchTeams players={pl} capacity={4} editable onSetTeams={jest.fn()} onReplace={jest.fn()} onRemove={jest.fn()} />);
    expect(screen.getByText('Marc A')).toBeInTheDocument();
    expect(screen.queryByText('SmashMaster')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Marc A' }));
    expect(screen.getByRole('dialog', { name: 'Actions pour Marc A' })).toBeInTheDocument();
  });

  it("taille sm : pas de rangée « Équipe 1 / Équipe 2 » (compacité agenda, spec 2026-07-25)", () => {
    wrap(<MatchTeams players={players} capacity={4} size="sm" />);
    expect(screen.queryByText('Équipe 1')).not.toBeInTheDocument();
    expect(screen.queryByText('Équipe 2')).not.toBeInTheDocument();
    // Le repère G/D par joueur/place reste (aucune perte d'information).
    expect(screen.getAllByText('G').length).toBeGreaterThan(0);
  });

  it('taille sm + showTeamLabels : la rangée « Équipe 1 / Équipe 2 » réapparaît (carte de rail)', () => {
    wrap(<MatchTeams players={players} capacity={4} size="sm" showTeamLabels />);
    expect(screen.getByText('Équipe 1')).toBeInTheDocument();
    expect(screen.getByText('Équipe 2')).toBeInTheDocument();
  });

  it('taille sm : onJoinFree garde son aria-label malgré la compacité', () => {
    const onJoinFree = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} size="sm" onJoinFree={onJoinFree} />);
    const btn = screen.getByRole('button', { name: /Rejoindre l'équipe/ });
    fireEvent.click(btn);
    expect(onJoinFree).toHaveBeenCalledWith(2, 1);
  });

  it('taille md (défaut) : conserve la rangée « Équipe 1 / Équipe 2 »', () => {
    wrap(<MatchTeams players={players} capacity={4} />);
    expect(screen.getByText('Équipe 1')).toBeInTheDocument();
    expect(screen.getByText('Équipe 2')).toBeInTheDocument();
  });

  // Une cellule de joueur mène à SA FICHE, directement — un seul geste, une seule destination,
  // et c'est la fiche qui porte le lien vers la messagerie. Plus de route implicite vers un DM.
  it('profileLinks : la cellule d’un autre joueur est un lien vers sa fiche', () => {
    wrap(<MatchTeams players={players} capacity={4} profileLinks viewerUserId="a" />);
    const cell = screen.getByRole('link', { name: 'Voir la fiche de Lea C' });
    expect(cell).toHaveAttribute('href', '/joueurs/c');
    // La cellule reste la cellule : le repère de place ne se perd pas en devenant un lien.
    expect(cell).toHaveAttribute('data-player-slot', 'G');
  });

  it('profileLinks : sa propre cellule n’est pas un lien (sa fiche ne lui apprend rien)', () => {
    wrap(<MatchTeams players={players} capacity={4} profileLinks viewerUserId="a" />);
    expect(screen.queryByRole('link', { name: /Voir la fiche de Marc A/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir la fiche de Paul B' })).toBeInTheDocument();
  });

  it('sans profileLinks : aucune cellule n’est un lien (rails, archives figées)', () => {
    wrap(<MatchTeams players={players} capacity={4} viewerUserId="a" />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  // L'organisateur garde sa feuille : ses gestes priment sur la navigation, sinon il ne
  // pourrait plus déplacer/retirer personne.
  it('editable prime sur profileLinks : la cellule reste un bouton de feuille', () => {
    wrap(<MatchTeams players={players} capacity={4} profileLinks viewerUserId="a"
      editable onSetTeams={jest.fn()} onRemove={jest.fn()} />);
    expect(screen.queryByRole('link', { name: /Voir la fiche de/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions pour Lea C' })).toBeInTheDocument();
  });

  it("editable : la feuille de l'organisateur porte AUSSI profil et message", () => {
    wrap(<MatchTeams players={players} capacity={4} editable onSetTeams={jest.fn()} profileLinks
      onRemove={jest.fn()} onMessagePlayer={jest.fn()} viewerUserId="a" />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Paul B' }));
    expect(screen.getByRole('link', { name: 'Voir son profil' })).toHaveAttribute('href', '/joueurs/b');
    expect(screen.getByRole('button', { name: 'Envoyer un message' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retirer de la partie/ })).toBeInTheDocument();
  });

  // Le tap d'un joueur ORDINAIRE (ni organisateur, ni éditeur) : deux gestes à offrir ⇒ la
  // feuille, plus le saut direct sur la fiche. C'est la demande d'Emil du 2026-08-11 — « je
  // pars sur la page profil, normalement y a plusieurs options ».
  it('sans editable : profil + message ouvrent la feuille au lieu de sauter sur la fiche', () => {
    const onMessagePlayer = jest.fn();
    wrap(<MatchTeams players={players} capacity={4} profileLinks viewerUserId="a"
      onMessagePlayer={onMessagePlayer} />);
    expect(screen.queryByRole('link', { name: /Voir la fiche de/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Lea C' }));
    expect(screen.getByRole('link', { name: 'Voir son profil' })).toHaveAttribute('href', '/joueurs/c');
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer un message' }));
    expect(onMessagePlayer).toHaveBeenCalledWith('c');
    // ⚠️ Aucun geste d'organisation ne fuit vers un simple joueur.
    expect(screen.queryByRole('button', { name: /Retirer de la partie/ })).not.toBeInTheDocument();
  });

  // Un seul geste offert ⇒ pas de feuille : la cellule reste un lien (ouvrable dans un onglet).
  it('profil seul : la cellule reste un lien, pas une feuille à une ligne', () => {
    wrap(<MatchTeams players={players} capacity={4} profileLinks viewerUserId="a" />);
    expect(screen.getByRole('link', { name: 'Voir la fiche de Lea C' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions pour Lea C' })).not.toBeInTheDocument();
  });

  it("sans onMessagePlayer : la feuille n'a ni profil ni message (rails en lecture seule)", () => {
    wrap(<MatchTeams players={players} capacity={4} editable onSetTeams={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Paul B' }));
    expect(screen.queryByRole('link', { name: 'Voir son profil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer un message' })).not.toBeInTheDocument();
  });

  // « Je change de côté » : réservé à SA PROPRE cellule, l'équipe ne bouge jamais.
  const duo: MatchPlayerData[] = [
    { userId: 'moi', firstName: 'Moi', lastName: 'M', team: 1, slot: 0 },
    { userId: 'lui', firstName: 'Lui', lastName: 'L', team: 1, slot: 1 },
  ];

  it('propose « Passer à droite » sur sa propre cellule et émet la place visée', () => {
    const onSwitchSide = jest.fn();
    wrap(<MatchTeams players={duo} capacity={4} viewerUserId="moi" onSwitchSide={onSwitchSide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Moi M' }));
    fireEvent.click(screen.getByRole('button', { name: 'Passer à droite' }));
    expect(onSwitchSide).toHaveBeenCalledWith(1);
  });

  it('depuis la place D, propose « Passer à gauche »', () => {
    const onSwitchSide = jest.fn();
    wrap(<MatchTeams capacity={4} viewerUserId="moi" onSwitchSide={onSwitchSide} players={[
      { userId: 'moi', firstName: 'Moi', lastName: 'M', team: 1, slot: 1 },
      { userId: 'lui', firstName: 'Lui', lastName: 'L', team: 1, slot: 0 },
    ]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Moi M' }));
    fireEvent.click(screen.getByRole('button', { name: 'Passer à gauche' }));
    expect(onSwitchSide).toHaveBeenCalledWith(0);
  });

  it("n'offre pas le geste sur la cellule d'un autre joueur", () => {
    wrap(<MatchTeams players={duo} capacity={4} viewerUserId="moi" profileLinks
      onMessagePlayer={jest.fn()} onSwitchSide={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Lui L' }));
    expect(screen.queryByRole('button', { name: /Passer à (gauche|droite)/ })).not.toBeInTheDocument();
  });

  it('affiche le côté déclaré du joueur dans sa feuille', () => {
    wrap(<MatchTeams capacity={4} viewerUserId="moi" profileLinks onMessagePlayer={jest.fn()} players={[
      { userId: 'moi', firstName: 'Moi', lastName: 'M', team: 1, slot: 0 },
      { userId: 'lui', firstName: 'Lui', lastName: 'L', team: 1, slot: 1, playingSide: 'LEFT' },
    ]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Lui L' }));
    expect(screen.getByText(/joue à gauche/i)).toBeInTheDocument();
  });

  it("ne dit rien du côté quand il n'est pas déclaré", () => {
    wrap(<MatchTeams players={duo} capacity={4} viewerUserId="moi" profileLinks onMessagePlayer={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions pour Lui L' }));
    expect(screen.queryByText(/joue à/i)).not.toBeInTheDocument();
  });

  it('en simple (une place par équipe), aucun côté à changer', () => {
    wrap(<MatchTeams capacity={2} viewerUserId="moi" onSwitchSide={jest.fn()} players={[
      { userId: 'moi', firstName: 'Moi', lastName: 'M', team: 1, slot: 0 },
      { userId: 'lui', firstName: 'Lui', lastName: 'L', team: 2, slot: 0 },
    ]} />);
    expect(screen.queryByRole('button', { name: 'Actions pour Moi M' })).not.toBeInTheDocument();
  });
});
