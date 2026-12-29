import { stripDemoContent } from '../strip';
import { DEMO_EMAIL_DOMAIN, DEMO_PHOTO_PREFIX, DEMO_SEED_MARKER } from '../markers';

function fauxTx() {
  const calls: Array<{ model: string; args: unknown }> = [];
  const updates: Array<{ model: string; args: unknown }> = [];
  const del = (model: string) => ({
    deleteMany: jest.fn(async (args: unknown) => { calls.push({ model, args }); return { count: 1 }; }),
  });
  const upd = (model: string) => ({
    updateMany: jest.fn(async (args: unknown) => { updates.push({ model, args }); return { count: 1 }; }),
  });
  return {
    calls,
    updates,
    client: {
      club: upd('club'),
      resource: { findMany: jest.fn(async () => [{ id: 'r1' }, { id: 'r2' }]), ...upd('resource') },
      clubMembership: { findMany: jest.fn(async () => [{ userId: 'u1' }]), ...del('clubMembership') },
      clubMember: { findMany: jest.fn(async () => [{ userId: 'u2' }]), ...del('clubMember') },
      reservationParticipant: del('reservationParticipant'),
      reservationSeries: del('reservationSeries'),
      reservation: del('reservation'),
      match: del('match'),
      tournament: del('tournament'),
      clubEvent: del('clubEvent'),
      sponsor: del('sponsor'),
      announcement: del('announcement'),
      user: del('user'),
    },
  };
}

describe('stripDemoContent', () => {
  it('supprime les réservations marquées ET celles des comptes fictifs, jamais les autres', async () => {
    // ⚠️ Les deux critères sont nécessaires : le marqueur seul laisserait les réservations que
    // le prospect a saisies avec un compte fictif pendant son essai — et ces lignes tiennent
    // leur utilisateur, donc la suppression des comptes échouerait juste après.
    // Une réservation d'un VRAI joueur, elle, survit : c'est le seul cas qu'on protège.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const resa = t.calls.find((c) => c.model === 'reservation');
    const s = JSON.stringify(resa!.args);
    expect(s).toContain(DEMO_SEED_MARKER);
    expect(s).toContain('u1');
  });

  it('ne supprime que les comptes du domaine de démonstration ET de ce club', async () => {
    // ⚠️ Double critère : un vrai joueur qui aurait rejoint le club pendant l'essai, ou un
    // compte de démo rattaché ailleurs, ne doivent jamais être emportés.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    expect(JSON.stringify(t.client.clubMembership.findMany.mock.calls)).toContain(DEMO_EMAIL_DOMAIN);
    const users = t.calls.find((c) => c.model === 'user');
    const s = JSON.stringify(users!.args);
    expect(s).toContain('u1');
    expect(s).toContain('u2');
  });

  it('ne supprime jamais un super-admin', async () => {
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    expect(JSON.stringify(t.calls.find((c) => c.model === 'user')!.args)).toContain('isSuperAdmin');
  });

  it('ne SUPPRIME ni les terrains ni le club lui-même', async () => {
    // C'est tout l'objet de cette fonction : le club, ses terrains, ses horaires, ses tarifs
    // et son identité visuelle survivent — seul le décor part.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    expect(t.calls.map((c) => c.model)).not.toContain('resource');
    expect(t.calls.map((c) => c.model)).not.toContain('club');
  });

  it('retire les images du décor — le cliché de terrain et la couverture', async () => {
    // ⚠️ Elles montrent un terrain qui n'est PAS celui du club : les laisser publierait les
    // installations d'un autre sous l'enseigne d'un vrai club, le jour où il signe.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const court = t.updates.find((u) => u.model === 'resource');
    const cover = t.updates.find((u) => u.model === 'club');
    expect(JSON.stringify(court!.args)).toContain(`/uploads/courts/${DEMO_PHOTO_PREFIX}`);
    expect(JSON.stringify(cover!.args)).toContain(`/uploads/covers/${DEMO_PHOTO_PREFIX}`);
    expect(court!.args).toMatchObject({ data: { photoUrl: null } });
    expect(cover!.args).toMatchObject({ data: { coverImageUrl: null } });
  });

  it('laisse la photo que le prospect a téléversée pendant son essai', async () => {
    // ⚠️ Le filtre porte sur le PRÉFIXE du fichier, jamais sur « ce club a une photo » : ce que
    // le prospect a posé de sa main est son travail, il doit survivre à la conversion.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    for (const u of t.updates) {
      expect(JSON.stringify(u.args)).toContain('startsWith');
    }
  });

  it('supprime les tournois, animations, annonces et partenaires du club', async () => {
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    for (const m of ['tournament', 'clubEvent', 'announcement', 'sponsor']) {
      expect(t.calls.map((c) => c.model)).toContain(m);
    }
  });

  it('supprime les séries AVANT les réservations', async () => {
    // Les réservations tiennent leur série : l'ordre inverse échoue sur la contrainte.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const models = t.calls.map((c) => c.model);
    expect(models.indexOf('reservationSeries')).toBeLessThan(models.indexOf('reservation'));
  });

  it('retire l’adhésion des comptes fictifs avant de les supprimer', async () => {
    // Les adhésions tiennent leur utilisateur : sans ce retrait, la suppression échoue.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const models = t.calls.map((c) => c.model);
    expect(models.indexOf('clubMembership')).toBeLessThan(models.indexOf('user'));
  });

  it('retire les joueurs fictifs des réservations qui SURVIVENT, avant de supprimer les comptes', async () => {
    // ⚠️ Un vrai joueur réserve sur la démo et y ajoute des joueurs fictifs : sa réservation est
    // gardée, mais ces participants tiennent leur compte en `Restrict` — la suppression échouait.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const models = t.calls.map((c) => c.model);
    const idx = models.lastIndexOf('reservationParticipant');
    expect(idx).toBeGreaterThan(-1);
    expect(idx).toBeLessThan(models.indexOf('user'));
    expect(JSON.stringify(t.calls[idx].args)).toContain('u1');
  });

  it('supprime les matchs du club AVANT les comptes', async () => {
    // ⚠️ Bug réel, invisible tant qu'aucun match n'était semé : `Match.createdByUserId` est en
    // `onDelete: Restrict`, donc le `user.deleteMany` final échoue — et la conversion entière
    // avec lui. `Match.reservationId` étant en `SetNull`, les matchs survivraient même à la
    // purge des réservations, orphelins et rattachés à un club devenu réel.
    const t = fauxTx();
    await stripDemoContent(t.client as never, 'club-1');
    const models = t.calls.map((c) => c.model);
    expect(models).toContain('match');
    expect(models.indexOf('match')).toBeLessThan(models.indexOf('user'));
    expect(JSON.stringify(t.calls.find((c) => c.model === 'match')!.args)).toContain('club-1');
  });
});
