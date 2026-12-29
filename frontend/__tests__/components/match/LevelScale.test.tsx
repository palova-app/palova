import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { LevelScale, REACH, pileLayout } from '@/components/match/LevelScale';
import type { LeaderboardEntry } from '@/lib/api';

const e = (rank: number, level: number, firstName = `P${rank}`): LeaderboardEntry => ({
  rank, userId: `u${rank}`, firstName, lastName: 'X', pseudo: null, avatarUrl: null,
  level, tier: 'Intermédiaire', matchesPlayed: 10,
});

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

// L'échelle est la reformulation du classement : elle répond à « avec qui puis-je jouer ? »,
// pas à « qui est le meilleur ? ».
describe('LevelScale', () => {
  it('annonce mon niveau et le nombre de joueurs à ma portée', () => {
    wrap(<LevelScale entries={[e(1, 5.6), e(2, 5.5), e(3, 4.2)]} viewerUserId="u2" />);
    expect(screen.getByText('5.5')).toBeInTheDocument();
    expect(screen.getByText(/1 joueur/)).toBeInTheDocument();
    expect(screen.getByText(/à votre portée/)).toBeInTheDocument();
  });

  // ⚠️ La portée est un ÉCART, pas un palier : deux joueurs séparés de 0,2 peuvent tomber de
  // part et d'autre d'une frontière de palier tout en faisant le match le plus serré du club.
  it('compte par écart de niveau, pas par palier', () => {
    const entries = [
      e(1, 5.0), // moi
      e(2, 5.0 + REACH),        // pile à la limite → compte
      e(3, 5.0 + REACH + 0.1),  // juste au-delà → ne compte pas
    ];
    wrap(<LevelScale entries={entries} viewerUserId="u1" />);
    expect(screen.getByText(/1 joueur/)).toBeInTheDocument();
  });

  it('personne à portée : le dit, au lieu d’annoncer 0', () => {
    wrap(<LevelScale entries={[e(1, 6.5), e(2, 2.0)]} viewerUserId="u1" />);
    expect(screen.getByText(/personne à moins de/)).toBeInTheDocument();
  });

  // Un axe a besoin de deux points pour vouloir dire quelque chose.
  it('sous deux joueurs, pas d’échelle du tout', () => {
    const { container } = wrap(<LevelScale entries={[e(1, 5)]} viewerUserId="u1" />);
    expect(container).toBeEmptyDOMElement();
  });

  // Le lecteur anonyme ou non classé voit la forme du club, sans repère personnel — mais
  // l'échelle reste utile (savoir à quoi ressemble le club avant d'y jouer).
  it('sans lecteur identifié : l’échelle reste, la bande disparaît', () => {
    wrap(<LevelScale entries={[e(1, 5.6, 'Ana'), e(2, 4.2, 'Bea')]} viewerUserId={null} />);
    expect(screen.queryByText(/à votre portée/)).toBeNull();
    expect(screen.getByTitle(/Ana X · 5.6/)).toBeInTheDocument();
  });

  // ⚠️ La hauteur du bloc est DÉDUITE de la plus haute pile : figée (118 px, taillée pour 3
  // avatars), elle laissait une colonne de 5 joueurs sortir par le haut et passer par-dessus le
  // bord de la carte.
  describe('hauteur du bloc', () => {
    const track = (container: HTMLElement) => container.querySelector<HTMLElement>('div[style*="position: relative"]')!;

    it('réserve la place de la plus haute pile, pas une valeur en dur', () => {
      const petit = wrap(<LevelScale entries={[e(1, 5.0), e(2, 3.0)]} viewerUserId={null} />);
      // 6 joueurs au même niveau → une seule colonne, six avatars empilés.
      const gros = wrap(<LevelScale entries={[...Array(6)].map((_, i) => e(i + 1, 5.0)).concat(e(7, 3.0))} viewerUserId={null} />);
      const h = (c: HTMLElement) => parseFloat(track(c).style.height);
      expect(h(gros.container)).toBeGreaterThan(h(petit.container));
      // 6×26 + 5×3 + axe(32) + marge(4) = 207
      expect(h(gros.container)).toBe(207);
    });

    it('la pile de mesure est bien la PLUS HAUTE, où qu’elle soit sur l’axe', () => {
      const entries = [e(1, 3.0), e(2, 5.0), e(3, 5.0), e(4, 5.0)];
      const { container } = wrap(<LevelScale entries={entries} viewerUserId={null} />);
      expect(parseFloat(track(container).style.height)).toBe(3 * 26 + 2 * 3 + 32 + 4);
    });

    // ⚠️ Cette hauteur n'est juste que si chaque avatar occupe EXACTEMENT sa taille déclarée.
    // Un joueur à photo rend un `<img>`, élément inline : dans un wrapper `display: block` il
    // s'alignait sur la ligne de base et laissait le descendant de la fonte sous lui (~4 px,
    // davantage sur mobile où le texte hérité est gonflé). Six photos empilées sortaient par
    // le haut de la carte. jsdom ne met rien en page : ce qu'on garde ici, c'est la boîte
    // POSÉE — dimensions explicites et contexte de ligne fermé.
    it('un avatar occupe sa taille déclarée, photo ou initiales', () => {
      const avecPhoto = { ...e(1, 5.0, 'Ana'), avatarUrl: '/uploads/ana.jpg' };
      const { container } = wrap(<LevelScale entries={[avecPhoto, e(2, 5.0, 'Bea'), e(3, 3.0)]} viewerUserId="u2" />);
      const boites = Array.from(container.querySelectorAll<HTMLElement>('span[title*="·"]'));
      expect(boites).toHaveLength(3);
      for (const b of boites) {
        expect(b.style.display).toBe('flex');
        const attendu = b.title.startsWith('Bea') ? '30px' : '26px'; // le lecteur est plus gros
        expect(b.style.height).toBe(attendu);
        expect(b.style.width).toBe(attendu);
      }
    });
  });

  // ⚠️ Une colonne ne doit pas devenir une tour : au-delà de 6, le reste se replie sur « +N ».
  describe('pile repliée', () => {
    it('replie le surplus sur une pastille', () => {
      const entries = [...Array(9)].map((_, i) => e(i + 1, 5.0)).concat(e(10, 3.0));
      wrap(<LevelScale entries={entries} viewerUserId={null} />);
      expect(screen.getByText('+3')).toBeInTheDocument();
    });

    it('sous le plafond, aucune pastille', () => {
      wrap(<LevelScale entries={[e(1, 5.0), e(2, 5.0), e(3, 3.0)]} viewerUserId={null} />);
      expect(screen.queryByText(/^\+\d/)).toBeNull();
    });

    // Le lecteur est le seul repère personnel de l'échelle : il ne peut pas disparaître dans le
    // compte, même s'il arrive en 40ᵉ position dans sa colonne.
    it('le lecteur reste toujours visible', () => {
      const col = [...Array(9)].map((_, i) => e(i + 1, 5.0));
      const { shown, hidden } = pileLayout(col, 'u9');
      expect(shown.map((x) => x.userId)).toContain('u9');
      expect(shown).toHaveLength(6);
      expect(hidden).toBe(3);
    });
  });

  // ⚠️ L'ordre du DOM suit l'AXE (gauche → droite = du plus faible au plus fort), pas le rang :
  // au clavier comme au lecteur d'écran, on parcourt l'échelle dans le sens où on la lit.
  it('chaque joueur mène à sa fiche, dans l’ordre de l’axe', () => {
    wrap(<LevelScale entries={[e(1, 5.6, 'Ana'), e(2, 4.2, 'Bea')]} viewerUserId={null} />);
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/joueurs/u2', '/joueurs/u1']);
  });
});
