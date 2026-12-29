import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { FacetChip, FacetGroup, FILTER_TINTS } from '../../../components/ui/FacetChip';
import { contrastRatio, inkOn } from '../../../lib/theme/theme';

function wrap(ui: React.ReactNode) {
  return render(<ThemeProvider>{ui}</ThemeProvider>);
}

describe('FILTER_TINTS', () => {
  it('les teintes d’une même barre sont distinctes (Events)', () => {
    const events = [FILTER_TINTS.source, FILTER_TINTS.quand, FILTER_TINTS.categorie, FILTER_TINTS.genre, FILTER_TINTS.typeAnimation, FILTER_TINTS.acces];
    expect(new Set(events).size).toBe(events.length);
  });

  it('les teintes de la barre Parties sont distinctes', () => {
    const parties = [FILTER_TINTS.niveau, FILTER_TINTS.typePartie, FILTER_TINTS.genre, FILTER_TINTS.disponibilite];
    expect(new Set(parties).size).toBe(parties.length);
  });

  /**
   * ⚠️ Une chip active est un APLAT PLEIN de la teinte avec l'encre de `inkOn` : la teinte doit
   * donc porter un libellé lisible, pas seulement être jolie. Deux entrées sont des hex choisis à
   * la main (`genre` ardoise, `typePartie` terracotta) — c'est exactement là qu'une teinte peut
   * passer sous le seuil sans que personne ne le voie. Même leçon que `helpTints.test.ts` et que
   * le seuil `inkOn` de la personnalisation club : `lime` est joli et tombe à 1,7:1.
   */
  it('chaque teinte reste à 4,5:1 sous l’encre que `inkOn` lui choisit', () => {
    for (const [name, tint] of Object.entries(FILTER_TINTS)) {
      const ratio = contrastRatio(tint, inkOn(tint));
      expect(ratio).toBeGreaterThanOrEqual(4.5);
      if (ratio < 4.5) throw new Error(`${name} (${tint}) : ${ratio.toFixed(2)}:1`);
    }
  });

  /**
   * Garde non vacante. ⚠️ Le piège de CETTE garde-ci n'est pas la saturation : `inkOn` prend la
   * meilleure des deux encres, donc presque n'importe quel aplat passe (`lime`, illisible en
   * TITRE à 1,7:1, rend 16:1 en aplat plein). Ce qui échoue, c'est une teinte dont la luminance
   * tombe dans la bande 0,166–0,206 — le point de bascule des deux encres, où le mieux
   * atteignable est 4,127:1 (cf. `INK_CROSSOVER` dans lib/theme/theme.ts).
   */
  it('la garde ci-dessus n’est pas vide de sens', () => {
    const dansLaBandeExclue = '#8a6f5a'; // brun chaud, L ≈ 0,175
    expect(contrastRatio(dansLaBandeExclue, inkOn(dansLaBandeExclue))).toBeLessThan(4.5);
  });

  /**
   * ⚠️ L'autre borne, et c'est ELLE qui contraint les teintes pastel : une chip active est un
   * aplat, il doit se DISTINGUER DU FOND, sinon « sélectionné » ne se voit plus. Le rapport à
   * l'encre ne prévient de rien ici — il MONTE quand on éclaircit (#ffcdb2 rend 12,8:1 sous
   * l'encre et disparaît à 1,31:1 sur la page). Toute demande d'adoucissement se heurte à cette
   * ligne, pas à la précédente.
   */
  const fondsClairs = ['#fefefe', '#fef2ee', '#eef6fe', '#f7f5ee', '#f2f5f9'];

  it('chaque teinte reste perceptible en aplat sur les fonds clairs', () => {
    for (const [name, tint] of Object.entries(FILTER_TINTS)) {
      const faible = Math.min(...fondsClairs.map((g) => contrastRatio(tint, g)));
      if (faible < 1.35) throw new Error(`${name} (${tint}) : ${faible.toFixed(2)}:1 sur le fond le plus clair`);
    }
  });

  it('cette borne-là n’est pas vide de sens non plus', () => {
    const tropPastel = '#ffcdb2';
    expect(contrastRatio(tropPastel, inkOn(tropPastel))).toBeGreaterThan(4.5); // l'encre va très bien…
    expect(Math.min(...fondsClairs.map((g) => contrastRatio(tropPastel, g)))).toBeLessThan(1.35); // …l'aplat, non
  });
});

describe('FacetChip', () => {
  it('active : pill pleine de la teinte, encre inkOn, coche', () => {
    wrap(<FacetChip label="Ce mois-ci" active tint={FILTER_TINTS.quand} onClick={() => {}} />);
    const btn = screen.getByRole('button', { name: 'Ce mois-ci' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(btn).toHaveStyle({ background: FILTER_TINTS.quand, color: inkOn(FILTER_TINTS.quand) });
  });

  it('inactive : fond transparent, cliquable', () => {
    const onClick = jest.fn();
    wrap(<FacetChip label="P100" active={false} tint={FILTER_TINTS.categorie} onClick={onClick} />);
    const btn = screen.getByRole('button', { name: 'P100' });
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(btn).toHaveStyle({ background: 'transparent' });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalled();
  });

  it('compteur en suffixe aria-hidden — le nom accessible reste le libellé seul', () => {
    wrap(<FacetChip label="P100" count={2} active={false} tint={FILTER_TINTS.categorie} onClick={() => {}} />);
    const btn = screen.getByRole('button', { name: 'P100' }); // pas « P100 2 »
    const suffix = btn.querySelector('span[aria-hidden]');
    expect(suffix).toHaveTextContent('2');
  });

  it('count 0 et inactive → estompée (.45) mais cliquable', () => {
    const onClick = jest.fn();
    wrap(<FacetChip label="Animations" count={0} active={false} tint={FILTER_TINTS.source} onClick={onClick} />);
    const btn = screen.getByRole('button', { name: 'Animations' });
    expect(btn).toHaveStyle({ opacity: 0.45 });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalled();
  });

  it('relaie aria-expanded quand fourni', () => {
    wrap(<FacetChip label="Régler ▾" active={false} tint={FILTER_TINTS.niveau} onClick={() => {}} ariaExpanded />);
    expect(screen.getByRole('button', { name: 'Régler ▾' })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('FacetGroup', () => {
  it('libellé + pastille de la teinte + enfants', () => {
    const { container } = wrap(
      <FacetGroup label="Quand" tint={FILTER_TINTS.quand}>
        <span>enfant</span>
      </FacetGroup>,
    );
    expect(screen.getByText('Quand')).toBeInTheDocument();
    expect(screen.getByText('enfant')).toBeInTheDocument();
    const dot = container.querySelector('span[aria-hidden]');
    expect(dot).toHaveStyle({ background: FILTER_TINTS.quand });
  });
});
