import { sweepVisitorTraces } from '../sweep';
import { DEMO_EMAIL_DOMAIN, DEMO_SEED_MARKER } from '../markers';

function fauxTx() {
  const calls: Array<{ model: string; args: unknown }> = [];
  const spy = (model: string) => jest.fn(async (args: unknown) => { calls.push({ model, args }); return { count: 0 }; });
  const client = {
    resource:       { findMany: jest.fn(async () => [{ id: 'r-1' }, { id: 'r-2' }]) },
    clubMembership: { findMany: jest.fn(async () => [{ userId: 'u-demo' }]) },
    clubMember:     { findMany: jest.fn(async () => [{ userId: 'u-gerant' }]) },
    reservation:    { deleteMany: spy('reservation') },
    matchAlert:     { deleteMany: spy('matchAlert') },
    slotAlert:      { deleteMany: spy('slotAlert') },
    conversation:   { deleteMany: spy('conversation') },
  };
  return { client, calls };
}

describe('sweepVisitorTraces', () => {
  it('efface les réservations MARQUÉES et celles faites par un compte de démo', async () => {
    // ⚠️ Les deux critères, pas un : le marqueur couvre ce que le moteur a semé, l'auteur
    // couvre ce que le visiteur a réservé lui-même. Même règle que `stripDemoContent`.
    const t = fauxTx();
    await sweepVisitorTraces(t.client as never, 'club-1');
    const args = JSON.stringify(t.calls.find((c) => c.model === 'reservation')!.args);
    expect(args).toContain(DEMO_SEED_MARKER);
    expect(args).toContain('u-demo');
    expect(args).toContain('r-1');
  });

  it('n’identifie les comptes que par le domaine de démonstration', async () => {
    // Un vrai joueur venu s'inscrire pendant l'essai doit survivre.
    const t = fauxTx();
    await sweepVisitorTraces(t.client as never, 'club-1');
    expect(JSON.stringify(t.client.clubMembership.findMany.mock.calls)).toContain(DEMO_EMAIL_DOMAIN);
    expect(JSON.stringify(t.client.clubMember.findMany.mock.calls)).toContain(DEMO_EMAIL_DOMAIN);
  });

  it('efface les alertes des comptes de démo — le visiteur suivant hérite du même compte', async () => {
    const t = fauxTx();
    await sweepVisitorTraces(t.client as never, 'club-1');
    expect(JSON.stringify(t.calls.find((c) => c.model === 'matchAlert')!.args)).toContain('u-demo');
    expect(JSON.stringify(t.calls.find((c) => c.model === 'slotAlert')!.args)).toContain('u-demo');
  });

  it('efface les conversations privées des comptes de démo, dans les deux sens', async () => {
    const t = fauxTx();
    await sweepVisitorTraces(t.client as never, 'club-1');
    const args = JSON.stringify(t.calls.find((c) => c.model === 'conversation')!.args);
    expect(args).toContain('userAId');
    expect(args).toContain('userBId');
  });

  it('ne touche à RIEN par compte quand le club n’a aucun compte de démo', async () => {
    const t = fauxTx();
    t.client.clubMembership.findMany = jest.fn(async () => []);
    t.client.clubMember.findMany = jest.fn(async () => []);
    await sweepVisitorTraces(t.client as never, 'club-1');
    // La réservation marquée reste effaçable : c'est le décor. Mais aucune suppression par compte.
    expect(t.calls.find((c) => c.model === 'matchAlert')).toBeUndefined();
    expect(t.calls.find((c) => c.model === 'conversation')).toBeUndefined();
  });
});
