import { resetDemoClub, listDemoClubIds } from '../reset';

jest.mock('../populate', () => ({ populateDemoClub: jest.fn(async () => ({ playerEmail: 'j@demo.palova.fr' })) }));
jest.mock('../sweep', () => ({ sweepVisitorTraces: jest.fn(async () => undefined) }));

const { populateDemoClub } = jest.requireMock('../populate') as { populateDemoClub: jest.Mock };
const { sweepVisitorTraces } = jest.requireMock('../sweep') as { sweepVisitorTraces: jest.Mock };

const DEFINITION = { slug: 'demo-padel-du-lac', name: 'Padel du Lac' };
const OPTIONS = { members: 88, vitrine: true, memberScope: '', staffScope: '.demo-padel-du-lac' };

function fauxPrisma(row: unknown = { clubId: 'club-1', definition: DEFINITION, options: OPTIONS }) {
  return {
    demoClub: {
      findUnique: jest.fn(async () => row),
      findMany: jest.fn(async () => [{ clubId: 'club-1' }, { clubId: 'club-2' }]),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({})),
  };
}

beforeEach(() => {
  populateDemoClub.mockClear();
  sweepVisitorTraces.mockClear();
});

describe('resetDemoClub', () => {
  it('balaie AVANT de rejouer', async () => {
    // ⚠️ Le moteur recrée des réservations sur les mêmes créneaux : balayer après effacerait
    // ce qu'on vient de semer.
    const p = fauxPrisma();
    await resetDemoClub(p as never, 'club-1', { password: 'staff-motdepasse', playerPassword: 'joueur-motdepasse' });
    expect(sweepVisitorTraces).toHaveBeenCalled();
    expect(populateDemoClub).toHaveBeenCalled();
    expect(sweepVisitorTraces.mock.invocationCallOrder[0])
      .toBeLessThan(populateDemoClub.mock.invocationCallOrder[0]);
  });

  it('rejoue avec la fiche ET les options enregistrées', async () => {
    // ⚠️ `memberScope`/`staffScope` changent les adresses des comptes : rejouer avec les
    // défauts créerait un second jeu de comptes et laisserait le premier orphelin.
    const p = fauxPrisma();
    await resetDemoClub(p as never, 'club-1', { password: 'staff-motdepasse' });
    expect(populateDemoClub).toHaveBeenCalledWith(p, DEFINITION, expect.objectContaining({
      members: 88, vitrine: true, memberScope: '', staffScope: '.demo-padel-du-lac',
    }));
  });

  it('injecte les mots de passe de l’environnement, jamais ceux de la ligne', async () => {
    const p = fauxPrisma();
    await resetDemoClub(p as never, 'club-1', { password: 'staff-motdepasse', playerPassword: 'joueur-motdepasse' });
    expect(populateDemoClub).toHaveBeenCalledWith(p, DEFINITION, expect.objectContaining({
      password: 'staff-motdepasse', playerPassword: 'joueur-motdepasse',
    }));
  });

  it('lève quand le club n’est pas une démonstration connue', async () => {
    const p = fauxPrisma(null);
    await expect(resetDemoClub(p as never, 'club-9', { password: 'staff-motdepasse' }))
      .rejects.toThrow('DEMO_CLUB_NOT_FOUND');
    expect(populateDemoClub).not.toHaveBeenCalled();
  });
});

describe('listDemoClubIds', () => {
  it('rend tous les clubs de démonstration connus', async () => {
    const p = fauxPrisma();
    expect(await listDemoClubIds(p as never)).toEqual(['club-1', 'club-2']);
  });
});
