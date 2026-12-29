import fs from 'node:fs';
import path from 'node:path';
import { ProspectDemoService } from '../prospectDemo.service';

jest.mock('../../../db/prisma', () => ({
  prisma: {
    prospectClub: { findUnique: jest.fn(), update: jest.fn(async () => ({})) },
    club: { findUnique: jest.fn(), update: jest.fn(async () => ({})), delete: jest.fn(async () => ({})) },
    clubSlugAlias: { findUnique: jest.fn(async () => null), create: jest.fn(async () => ({})) },
    user: { findFirst: jest.fn() },
    clubMember: { upsert: jest.fn(async () => ({})) },
    resource: { findMany: jest.fn(async () => []) },
    reservation: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    $transaction: jest.fn(async (fn: unknown) => (fn as (tx: unknown) => unknown)({
      resource: { findMany: jest.fn(async () => []) },
      reservation: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      club: { update: jest.fn(async () => ({})), delete: jest.fn(async () => ({})) },
      clubSlugAlias: { create: jest.fn(async () => ({})) },
      demoClub: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    })),
  },
}));
jest.mock('../populate', () => ({
  populateDemoClub: jest.fn(async () => ({
    clubId: 'club-1', ownerEmail: 'gerant.demo-padel-du-lac@demo.palova.fr',
    playerEmail: 'lucas.martin.demo-padel-du-lac0@demo.palova.fr',
    members: 88, tournaments: 12, registrations: 90, openMatches: 14, reservations: 6, matches: 62,
  })),
}));
jest.mock('../strip', () => ({ stripDemoContent: jest.fn(async () => undefined) }));

import { prisma } from '../../../db/prisma';
import { populateDemoClub } from '../populate';
import { stripDemoContent } from '../strip';

const FICHE = {
  name: 'Padel du Lac', address: '4 route', city: 'Annecy', postalCode: '74000',
  accent: '#096aca',
  courts: [{ coverage: 'indoor', price: 28, offPeakPrice: 22 }],
  weeklyHours: { 1: { open: '07:00', close: '23:00' } },
};
const MDP = 'motdepassedetest2026';

describe('ProspectDemoService.prepare', () => {
  const service = new ProspectDemoService();
  beforeEach(() => jest.clearAllMocks());

  it('refuse un prospect inconnu', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.prepare('inconnu', FICHE, MDP)).rejects.toThrow('PROSPECT_NOT_FOUND');
  });

  it('refuse si une démo existe déjà pour ce prospect', async () => {
    // ⚠️ Une seule démo par prospect : deux clubs pour le même destinataire rendraient le lien
    // de sa campagne ambigu, et le second ne serait jamais visité.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: 'club-0' });
    await expect(service.prepare('p1', FICHE, MDP)).rejects.toThrow('DEMO_ALREADY_PREPARED');
  });

  it('refuse un slug déjà pris par un autre club', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue({ id: 'autre' });
    await expect(service.prepare('p1', FICHE, MDP)).rejects.toThrow('SLUG_TAKEN');
  });

  it('refuse un mot de passe trop court', async () => {
    // Ces comptes vivent en production : pas de mot de passe de dev.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.prepare('p1', FICHE, 'court')).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse une fiche invalide sans rien créer', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    await expect(service.prepare('p1', { ...FICHE, courts: [] }, MDP)).rejects.toThrow('VALIDATION_ERROR');
    expect(populateDemoClub).not.toHaveBeenCalled();
  });

  it('monte le club et le rattache au prospect', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(null);
    const out = await service.prepare('p1', FICHE, MDP);
    expect(populateDemoClub).toHaveBeenCalled();
    expect(prisma.prospectClub.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1' }, data: { demoClubId: 'club-1' } }),
    );
    expect(out.slug).toBe('demo-padel-du-lac');
    expect(out.ownerEmail).toContain('@demo.palova.fr');
  });

  it('monte le club avec l’effectif du club vitrine (88), pas le défaut 36', async () => {
    // ⚠️ Le service passe les gabarits de tournoi du club vitrine (défaut de `populateDemoClub`),
    // dont l'« Open Messieurs » à 16 binômes exige 32 hommes. À 36 membres (18 hommes), la
    // boucle d'inscription s'arrêtait EN SILENCE à 9/16 sur chaque démo préparée.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(null);
    await service.prepare('p1', FICHE, MDP);
    expect(populateDemoClub).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ members: 88 }),
    );
  });

  it('passe les textes propres au club AU MOTEUR, pour que la remise à neuf les rejoue', async () => {
    // ⚠️ Écrits après coup par un `club.update`, ils étaient remplacés chaque nuit à 3 h par le
    // texte générique du décor : le moteur n'enregistre que ce qu'on lui donne.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(null);
    await service.prepare('p1', FICHE, MDP, { clubOverrides: { tagline: 'Chez nous' } });
    expect(populateDemoClub).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ clubOverrides: { tagline: 'Chez nous' } }),
    );
  });

  it('remonte l’adresse du compte JOUEUR en plus de celle du gérant', async () => {
    // ⚠️ « Résultats à saisir / à confirmer » sont des surfaces PAR JOUEUR, et le prospect
    // navigue sans compte : sans cette adresse, la moitié de la démonstration est invisible.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    (prisma.club.findUnique as jest.Mock).mockResolvedValue(null);
    const res = await service.prepare('p1', FICHE, MDP);
    expect(res.playerEmail).toBe('lucas.martin.demo-padel-du-lac0@demo.palova.fr');
  });
});

describe('ProspectDemoService.convert', () => {
  const service = new ProspectDemoService();
  beforeEach(() => jest.clearAllMocks());

  it('refuse un prospect sans démo préparée', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: null });
    await expect(service.convert('p1', 'vrai@club.fr')).rejects.toThrow('NO_DEMO_PREPARED');
  });

  it('refuse un slug cible déjà réservé par un alias', async () => {
    // ⚠️ Un slug est réservé À VIE : le rendre à un autre club romprait ses liens permanents.
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: 'club-1' });
    (prisma.club.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'club-1', slug: 'demo-padel-du-lac', name: 'Padel du Lac' })
      .mockResolvedValueOnce(null);
    (prisma.clubSlugAlias.findUnique as jest.Mock).mockResolvedValue({ slug: 'padel-du-lac' });
    await expect(service.convert('p1', 'vrai@club.fr')).rejects.toThrow('SLUG_TAKEN');
  });

  it('refuse un gérant introuvable, avant toute écriture', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: 'club-1' });
    (prisma.club.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'club-1', slug: 'demo-padel-du-lac', name: 'Padel du Lac' })
      .mockResolvedValueOnce(null);
    (prisma.clubSlugAlias.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(service.convert('p1', 'inconnu@club.fr')).rejects.toThrow('OWNER_NOT_FOUND');
    // ⚠️ Rien ne doit avoir été détruit : le décor est encore là, la démo reste montrable.
    expect(stripDemoContent).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('retire le préfixe, garde l’ancien slug en alias et rattache le gérant', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ id: 'p1', demoClubId: 'club-1' });
    (prisma.club.findUnique as jest.Mock)
      .mockResolvedValueOnce({ id: 'club-1', slug: 'demo-padel-du-lac', name: 'Padel du Lac' })
      .mockResolvedValueOnce(null);
    (prisma.clubSlugAlias.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.findFirst as jest.Mock).mockResolvedValue({ id: 'u-vrai' });

    const out = await service.convert('p1', 'Vrai@Club.fr');
    expect(out.slug).toBe('padel-du-lac');
    expect(stripDemoContent).toHaveBeenCalled();
    expect(prisma.clubMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ role: 'OWNER', userId: 'u-vrai' }) }),
    );
  });
});

describe('ProspectDemoService.remove', () => {
  const service = new ProspectDemoService();
  beforeEach(() => jest.clearAllMocks());

  it('refuse un prospect sans démo préparée', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ demoClubId: null });
    await expect(service.remove('p1')).rejects.toThrow('NO_DEMO_PREPARED');
  });

  it('supprime le club et détache le prospect', async () => {
    (prisma.prospectClub.findUnique as jest.Mock).mockResolvedValue({ demoClubId: 'club-1' });
    await service.remove('p1');
    expect(prisma.prospectClub.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1' }, data: { demoClubId: null } }),
    );
  });
});

describe('convert — la démonstration cesse d’en être une', () => {
  // Test de SOURCE : le service parle à Prisma de bout en bout, et le backend n'a pas de base
  // de test. Même dispositif que le garde-fou des mots de passe dans `populate.test.ts`.
  const source = fs.readFileSync(path.join(__dirname, '..', 'prospectDemo.service.ts'), 'utf8');
  const convert = source.slice(source.indexOf('async convert('), source.indexOf('async remove('));

  it('supprime la ligne DemoClub dans la transaction de conversion', () => {
    // ⚠️ Sans ce geste, le club converti — un VRAI club, avec un vrai gérant — garderait son
    // bandeau de démonstration ET se ferait vider par la tâche de nuit. C'est le pire incident
    // que cette fonctionnalité peut provoquer.
    expect(convert).toContain('demoClub.deleteMany');
  });

  it('le fait DANS la transaction, pas après', () => {
    const tx = convert.slice(convert.indexOf('$transaction'), convert.indexOf('clubMember.upsert'));
    expect(tx).toContain('demoClub.deleteMany');
  });
});
