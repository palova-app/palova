import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { AccountingService } from '../accounting.service';

describe('AccountingService.monthlySummary', () => {
  let service: AccountingService;
  beforeEach(() => { service = new AccountingService(); prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any); });

  it('totalise par méthode net des remboursements (fuseau club)', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 20, method: 'CASH', createdAt: new Date('2026-06-10T10:00:00Z') },
      { amount: 30, method: 'CARD', createdAt: new Date('2026-06-12T10:00:00Z') },
    ] as any);
    prismaMock.refund.findMany.mockResolvedValue([
      { amount: 5, method: 'CASH', createdAt: new Date('2026-06-12T10:00:00Z') },
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.totalsByMethod.CASH).toBe('15.00');
    expect(out.totalsByMethod.CARD).toBe('30.00');
    expect(out.collected).toBe('45.00');
    expect(out.refunded).toBe('5.00');
    expect(Array.isArray(out.byDay)).toBe(true);
  });

  it('refuse un mois invalide', async () => {
    await expect(service.monthlySummary('club-1', 2026, 13)).rejects.toThrow('VALIDATION_ERROR');
  });

  it('club inconnu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service.monthlySummary('x', 2026, 6)).rejects.toThrow('CLUB_NOT_FOUND');
  });

  it('PACK_CREDIT apparaît dans totalsByMethod mais n\'affecte pas collected', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 20, method: 'CASH',        createdAt: new Date('2026-06-10T10:00:00Z') },
      { amount: 25, method: 'PACK_CREDIT', createdAt: new Date('2026-06-10T11:00:00Z') },
    ] as any);
    prismaMock.refund.findMany.mockResolvedValue([] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.totalsByMethod.PACK_CREDIT).toBe('25.00'); // breakdown montre les prépayés
    expect(out.totalsByMethod.CASH).toBe('20.00');
    expect(out.collected).toBe('20.00');                  // seuls les vrais encaissements
    expect(out.refunded).toBe('0.00');
  });
});

/**
 * Ventilations ajoutées au récap : d'où vient l'argent (nature), qui l'a encaissé, et les
 * moyens que le club a baptisés lui-même.
 *
 * ⚠️ L'INVARIANT tenu ici est « une notion, un chiffre » : la somme de chaque ventilation doit
 * retomber sur `collected`, au centime. Deux totaux du même argent affichés à 300 px d'écart se
 * lisent comme une contradiction.
 */
describe('AccountingService — ventilations', () => {
  let service: AccountingService;
  const payment = (o: Record<string, unknown>) => ({
    amount: 0, method: 'CASH', createdAt: new Date('2026-06-10T10:00:00Z'), status: 'CAPTURED',
    note: null, createdByUserId: null, noShow: false, memberPackageId: null, subscriptionId: null,
    tournamentRegistrationId: null, eventRegistrationId: null, reservation: null, ...o,
  });

  beforeEach(() => {
    service = new AccountingService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.refund.findMany.mockResolvedValue([] as any);
    prismaMock.user.findMany.mockResolvedValue([] as any);
  });

  it('ventile par nature, et la somme retombe sur « encaissé »', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 20, reservation: { type: 'COURT' } }),
      payment({ amount: 30, reservation: { type: 'COACHING' } }),
      payment({ amount: 50, memberPackageId: 'pkg1' }),
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    const byNature = Object.fromEntries(out.byNature.map((n) => [n.nature, n.amount]));
    expect(byNature.COURT).toBe('20.00');
    expect(byNature.COACHING).toBe('30.00');
    expect(byNature.PACKAGE_SALE).toBe('50.00');
    const somme = out.byNature.reduce((s, n) => s + Math.round(Number(n.amount) * 100), 0);
    expect(somme).toBe(Math.round(Number(out.collected) * 100));
  });

  it('un débit d’absence ne se compte pas en recette de terrain', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 25, noShow: true, reservation: { type: 'COURT' } }),
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.byNature).toEqual([{ nature: 'NO_SHOW', amount: '25.00', count: 1 }]);
  });

  // Le remboursement porte la nature de CE QU'IL REMBOURSE, pas une nature à lui : sinon la
  // somme des natures ne retombe plus sur « encaissé ».
  it('un remboursement est retranché à la nature de son paiement d’origine', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 40, reservation: { type: 'COURT' } }),
    ] as any);
    prismaMock.refund.findMany.mockResolvedValue([
      { amount: 15, method: 'CASH', createdAt: new Date('2026-06-12T10:00:00Z'), createdByUserId: null,
        payment: { noShow: false, memberPackageId: null, subscriptionId: null,
                   tournamentRegistrationId: null, eventRegistrationId: null,
                   reservation: { type: 'COURT' } } },
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.byNature).toEqual([{ nature: 'COURT', amount: '25.00', count: 1 }]);
    expect(out.collected).toBe('25.00');
  });

  // Le prépayé n'est pas de l'argent du mois : il reste dans totalsByMethod, jamais dans
  // les natures (dont la somme doit valoir « encaissé »).
  it('une consommation prépayée n’entre pas dans les natures', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 20, method: 'CASH', reservation: { type: 'COURT' } }),
      payment({ amount: 25, method: 'PACK_CREDIT', reservation: { type: 'COURT' } }),
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.byNature).toEqual([{ nature: 'COURT', amount: '20.00', count: 1 }]);
    expect(out.totalsByMethod.PACK_CREDIT).toBe('25.00');
  });

  it('ventile les moyens que le club a nommés lui-même, au lieu de les fondre dans « Autre »', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 12, method: 'OTHER', note: 'Coupon Sport' }),
      payment({ amount: 8, method: 'OTHER', note: 'Coupon Sport' }),
      payment({ amount: 30, method: 'OTHER', note: null }),
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    // Rangé du plus gros au plus petit : le « OTHER » sans nom (30 €) passe devant.
    expect(out.customMethods).toEqual([
      { note: null, amount: '30.00', count: 1 },
      { note: 'Coupon Sport', amount: '20.00', count: 2 },
    ]);
    expect(out.totalsByMethod.OTHER).toBe('50.00');
  });

  it('dit qui a encaissé, et nomme les personnes', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      payment({ amount: 40, createdByUserId: 'u1' }),
      payment({ amount: 10, createdByUserId: 'u2' }),
      payment({ amount: 5, createdByUserId: null }),
    ] as any);
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', firstName: 'Nadia', lastName: 'Bernard' },
      { id: 'u2', firstName: 'Luc', lastName: 'Martin' },
    ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.byCollector).toEqual([
      { userId: 'u1', name: 'Nadia Bernard', amount: '40.00', count: 1 },
      { userId: 'u2', name: 'Luc Martin', amount: '10.00', count: 1 },
      { userId: null, name: null, amount: '5.00', count: 1 },
    ]);
  });

  // ⚠️ Aujourd'hui aucun chemin ne crée de Payment non capturé (défaut CAPTURED, seul
  // refund.service le change). Le filtre est posé AVANT que le paiement en ligne différé
  // n'existe — et il est posé dans les DEUX services (ici et package.dailySummary), sans quoi
  // la compta du mois et la caisse du jour divergeraient sur la même journée.
  it('ne compte que les paiements réellement encaissés', async () => {
    prismaMock.payment.findMany.mockResolvedValue([] as any);
    await service.monthlySummary('club-1', 2026, 6);
    const where = (prismaMock.payment.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] });
  });
});

/**
 * Les repères : le mois précédent et le même mois l'an dernier.
 *
 * ⚠️ « 91,75 € » ne veut rien dire tout seul — c'est beaucoup ou c'est peu selon le club, la
 * saison et le mois. Sans comparaison, la page affiche un chiffre que personne ne sait lire.
 *
 * ⚠️ Les deux fenêtres sont ramenées par UNE SEULE paire de requêtes (un `OR` de deux
 * intervalles), puis rangées en mémoire selon leur date. Une requête par fenêtre tomberait
 * dans le piège du mock Prisma unique, qui rend la même valeur quel que soit l'argument.
 */
describe('AccountingService — repères de comparaison', () => {
  let service: AccountingService;
  beforeEach(() => {
    service = new AccountingService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.user.findMany.mockResolvedValue([] as any);
    prismaMock.refund.findMany.mockResolvedValue([] as any);
  });

  const ligne = (amount: number, iso: string, method = 'CASH') => ({
    amount, method, createdAt: new Date(iso), status: 'CAPTURED',
    note: null, createdByUserId: null, noShow: false, memberPackageId: null, subscriptionId: null,
    tournamentRegistrationId: null, eventRegistrationId: null, reservation: null,
  });

  /**
   * ⚠️ DEUX `payment.findMany` sont émis (la période affichée, puis les deux fenêtres de
   * repère) et le mock Prisma rend la même valeur quel que soit l'argument : il faut donc
   * répondre au coup par coup (`...Once`), sinon les lignes des repères se comptent AUSSI dans
   * l'encaissé du mois — ce que la vraie base empêche par son `WHERE`.
   */
  const juin2026 = (reperes: any[] = []) => {
    prismaMock.payment.findMany
      .mockResolvedValueOnce([ligne(100, '2026-06-10T10:00:00Z')] as any)
      .mockResolvedValueOnce(reperes as any);
  };

  it('range chaque ligne dans la bonne fenêtre selon sa date', async () => {
    juin2026([
      ligne(80, '2026-05-12T10:00:00Z'), // mai 2026 — le mois précédent
      ligne(50, '2025-06-12T10:00:00Z'), // juin 2025 — le même mois l'an dernier
    ]);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.collected).toBe('100.00');
    expect(out.previous.collected).toBe('80.00');
    expect(out.lastYear.collected).toBe('50.00');
  });

  // ⚠️ Le mois en cours ne doit jamais fuir dans ses propres repères : sans le rangement par
  // date, la page se comparerait à elle-même et annoncerait « +0 % » tous les mois.
  it('le mois affiché ne se compte pas dans ses repères', async () => {
    juin2026();
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.previous.collected).toBe('0.00');
    expect(out.lastYear.collected).toBe('0.00');
  });

  it('janvier compare à décembre de l’année d’avant', async () => {
    prismaMock.payment.findMany
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([ligne(30, '2025-12-15T10:00:00Z')] as any);
    const out = await service.monthlySummary('club-1', 2026, 1);
    expect(out.previous.collected).toBe('30.00');
  });

  it('les remboursements d’une fenêtre de repère y sont déduits', async () => {
    juin2026([ligne(80, '2026-05-12T10:00:00Z')]);
    prismaMock.refund.findMany
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([
        { amount: 30, method: 'CASH', createdAt: new Date('2026-05-20T10:00:00Z') },
      ] as any);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.previous.collected).toBe('50.00');
    // Le remboursement de mai ne touche NI l'encaissé de juin, NI son total de remboursements.
    expect(out.collected).toBe('100.00');
    expect(out.refunded).toBe('0.00');
  });

  it('le prépayé n’entre pas dans les repères, comme il n’entre pas dans l’encaissé', async () => {
    juin2026([ligne(99, '2026-05-12T10:00:00Z', 'PACK_CREDIT')]);
    const out = await service.monthlySummary('club-1', 2026, 6);
    expect(out.previous.collected).toBe('0.00');
  });
});

/**
 * L'export comptable. Deux formats pour deux lecteurs : le JOURNAL (une ligne par écriture,
 * la pièce que le comptable garde) et le RÉCAP (une ligne par nature × taux, ce qu'il saisit).
 *
 * ⚠️ Dialecte EXCEL FR : `;`, CRLF, BOM. L'export comptable était le seul du back-office en
 * virgules sans BOM — donc le seul qu'Excel ouvrait en une colonne, sans accents.
 */
describe('AccountingService.exportCsv', () => {
  let service: AccountingService;
  const ligne = (o: Record<string, unknown>) => ({
    createdAt: new Date('2026-06-10T08:00:00Z'), receiptNo: 1, method: 'CASH', amount: 20,
    payerName: null, note: null, noShow: false, memberPackageId: null, subscriptionId: null,
    tournamentRegistrationId: null, eventRegistrationId: null, reservation: null, ...o,
  });

  beforeEach(() => {
    service = new AccountingService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris', vatEnabled: false } as any);
    prismaMock.refund.findMany.mockResolvedValue([] as any);
    prismaMock.clubVatRate.findMany.mockResolvedValue([] as any);
  });

  it('parle le dialecte d’Excel FR : point-virgule, CRLF et BOM', async () => {
    prismaMock.payment.findMany.mockResolvedValue([ligne({ payerName: 'Jean Dupont' })] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('\r\n');
    const lines = csv.replace(/^﻿/, '').split('\r\n');
    expect(lines[0].split(';')[0]).toBe('Date');
    expect(lines[0]).toContain('Montant TTC');
    expect(lines[1]).toContain('Jean Dupont');
  });

  // Une virgule décimale, sinon Excel FR lit du TEXTE et aucune somme ne fonctionne dans le
  // tableur du comptable.
  it('écrit les montants à la virgule', async () => {
    prismaMock.payment.findMany.mockResolvedValue([ligne({ amount: 13.5 })] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv).toContain('13,50');
    expect(csv).not.toContain('13.50');
  });

  it('nomme la nature de chaque écriture', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      ligne({ reservation: { type: 'COURT' } }),
      ligne({ memberPackageId: 'p1' }),
    ] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv).toContain('Location de terrain');
    expect(csv).toContain('Vente de carnet');
  });

  // ⚠️ LE test de l'export. Le prépayé n'y entre pas : la VENTE du carnet est déjà une
  // écriture, compter aussi sa consommation ferait déclarer deux fois la même recette.
  // Constaté en réel sur la base dev — l'export totalisait 261,50 € là où la page annonçait
  // 91,75 €, l'écart valant exactement le prépayé consommé.
  it('n’exporte QUE l’argent : une consommation prépayée n’est pas une recette', async () => {
    prismaMock.payment.findMany.mockResolvedValue([
      ligne({ amount: 20, method: 'CASH', reservation: { type: 'COURT' } }),
      ligne({ amount: 25, method: 'PACK_CREDIT', reservation: { type: 'COURT' } }),
      ligne({ amount: 15, method: 'SUBSCRIPTION', reservation: { type: 'COURT' } }),
    ] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30', 'recap');
    const total = csv.replace(/^﻿/, '').split('\r\n').find((l) => l.startsWith('TOTAL'))!;
    expect(total).toContain('20,00');
    expect(total).not.toContain('60,00');
    expect(total).toContain(';1;'); // une seule écriture retenue
  });

  it('sans nom saisi, le payeur est le joueur rattaché au paiement', async () => {
    const nom = (firstName: string) => ({ firstName, lastName: 'Blanc' });
    prismaMock.payment.findMany.mockResolvedValue([
      ligne({ subscriptionId: 's1', subscriptionSale: { user: nom('Abonné') } }),
      ligne({ memberPackageId: 'm1', memberPackage: { user: nom('Carnet') } }),
      ligne({ participant: { user: nom('Invité') }, reservation: { type: 'COURT', user: nom('Titulaire') } }),
    ] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv).toContain('Abonné Blanc');
    expect(csv).toContain('Carnet Blanc');
    expect(csv).toContain('Invité Blanc');
    expect(csv).not.toContain('Titulaire Blanc'); // la part est celle de qui l'a réglée
  });

  it('anti-injection : un payeur commençant par = est préfixé d’une apostrophe', async () => {
    prismaMock.payment.findMany.mockResolvedValue([ligne({ payerName: '=HYPERLINK("x")' })] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv).toContain("'=HYPERLINK");
  });

  it('un remboursement est une écriture NÉGATIVE, nommée', async () => {
    prismaMock.payment.findMany.mockResolvedValue([] as any);
    prismaMock.refund.findMany.mockResolvedValue([
      {
        createdAt: new Date('2026-06-12T08:00:00Z'), amount: 15, method: 'CASH', reason: 'Pluie',
        payment: {
          createdAt: new Date('2026-06-10T08:00:00Z'), receiptNo: 1, payerName: 'Jean Dupont',
          noShow: false, memberPackageId: null, subscriptionId: null,
          tournamentRegistrationId: null, eventRegistrationId: null, reservation: { type: 'COURT' },
        },
      },
    ] as any);
    const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
    expect(csv).toContain('Remboursement');
    expect(csv).toContain(';-15,00'); // un nombre, pas « '-15,00 » : sinon Excel ne le soustrait pas
    expect(csv).toContain('Location de terrain');
  });

  describe('avec la TVA', () => {
    beforeEach(() => {
      prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris', vatEnabled: true } as any);
      prismaMock.clubVatRate.findMany.mockResolvedValue([
        { nature: 'COURT', rate: 20, startsAt: new Date('2020-01-01T00:00:00Z') },
      ] as any);
    });

    it('DÉDUIT la taxe du montant encaissé, qui reste le TTC', async () => {
      prismaMock.payment.findMany.mockResolvedValue([ligne({ amount: 120, reservation: { type: 'COURT' } })] as any);
      const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
      expect(csv).toContain('100,00');  // HT
      expect(csv).toContain('20,00');   // TVA
      expect(csv).toContain('120,00');  // TTC = ce que la caisse a reçu
    });

    // ⚠️ Un trou s'ÉCRIT : une cellule vide passerait pour une exonération, alors que c'est
    // une ligne que le club doit corriger.
    it('dit « non renseigné » quand aucun taux ne couvre la nature', async () => {
      prismaMock.payment.findMany.mockResolvedValue([ligne({ memberPackageId: 'p1' })] as any);
      const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
      expect(csv).toContain('non renseigné');
    });

    it('un club non assujetti n’a aucun taux, même si des lignes existent en base', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris', vatEnabled: false } as any);
      prismaMock.payment.findMany.mockResolvedValue([ligne({ amount: 120, reservation: { type: 'COURT' } })] as any);
      const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30');
      expect(csv).toContain('non renseigné');
      expect(prismaMock.clubVatRate.findMany).not.toHaveBeenCalled();
    });
  });

  describe('format récapitulatif', () => {
    it('regroupe par nature et par taux, et porte son total', async () => {
      prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris', vatEnabled: true } as any);
      prismaMock.clubVatRate.findMany.mockResolvedValue([
        { nature: 'COURT', rate: 20, startsAt: new Date('2020-01-01T00:00:00Z') },
      ] as any);
      prismaMock.payment.findMany.mockResolvedValue([
        ligne({ amount: 120, reservation: { type: 'COURT' } }),
        ligne({ amount: 60, reservation: { type: 'COURT' } }),
        ligne({ amount: 50, memberPackageId: 'p1' }),
      ] as any);
      const csv = await service.exportCsv('club-1', '2026-06-01', '2026-06-30', 'recap');
      const lines = csv.replace(/^﻿/, '').split('\r\n');
      expect(lines[0]).toBe('Nature;Taux TVA;Écritures;Total HT;Total TVA;Total TTC');
      const terrain = lines.find((l) => l.startsWith('Location de terrain'))!;
      expect(terrain).toContain('180,00'); // 120 + 60 en TTC
      expect(terrain).toContain('2');      // deux écritures
      // ⚠️ Les montants ne sont PAS entre guillemets : la virgule n'est plus un séparateur
      // ici, c'est la virgule décimale. Les quoter mettait tout le fichier de chiffres en
      // guillemets, pour rien.
      expect(terrain).not.toContain('"');
      // ⚠️ Le total est ÉCRIT : le comptable doit retrouver l'encaissé sans additionner.
      const total = lines.find((l) => l.startsWith('TOTAL'))!;
      expect(total).toContain('230,00');
    });
  });
});

/**
 * Ce que le club doit ENCORE : les carnets et porte-monnaie vendus mais pas consommés, et le
 * revenu récurrent du mois prochain. Deux chiffres calculables depuis toujours, affichés nulle
 * part.
 *
 * ⚠️ Le chiffre comptable est l'ARGENT ENCAISSÉ D'AVANCE (produits constatés d'avance), pas la
 * valeur de prestation. Un porte-monnaie « 200 € pour 180 € » à moitié consommé, ce sont 90 €
 * encaissés d'avance, pas 100 € : les 20 € de remise n'ont jamais existé en caisse.
 */
/**
 * Régler les taux. ⚠️ Changer un taux, c'est AJOUTER une ligne — jamais modifier celle en
 * place, sinon on réécrit la TVA du passé et un export déjà remis au comptable change de valeur.
 */
describe('AccountingService.setVatRates', () => {
  let service: AccountingService;
  const now = new Date('2026-09-13T15:00:00Z');
  const creation = new Date('2024-03-01T00:00:00Z');

  beforeEach(() => {
    service = new AccountingService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris', createdAt: creation } as any);
    prismaMock.clubVatRate.findMany.mockResolvedValue([] as any);
    (prismaMock.clubVatRate.upsert as unknown as jest.Mock).mockResolvedValue({} as any);
  });

  // ⚠️ LE test de ce bloc. Un club qui active la TVA aujourd'hui doit voir son mois en cours
  // correctement taxé — vérifié en réel sur la base dev, où 61 lignes sur 62 sortaient
  // « non renseigné » quand le premier taux prenait effet au jour même.
  it('le PREMIER taux d’une nature rétroagit à la création du club', async () => {
    await service.setVatRates('club-1', [{ nature: 'COURT', rate: 20 }], now);
    const arg = (prismaMock.clubVatRate.upsert as unknown as jest.Mock).mock.calls[0][0];
    expect(arg.create.startsAt).toEqual(creation);
  });

  it('une MODIFICATION prend effet au jour même, pas rétroactivement', async () => {
    // `setVatRates` relit les taux en fin d'appel (`listVatRates`) : la ligne mockée doit être
    // complète, sinon c'est la relecture qui tombe, pas la règle qu'on teste.
    prismaMock.clubVatRate.findMany.mockResolvedValue([
      { nature: 'COURT', rate: 20, startsAt: creation },
    ] as any);
    await service.setVatRates('club-1', [{ nature: 'COURT', rate: 10 }], now);
    const arg = (prismaMock.clubVatRate.upsert as unknown as jest.Mock).mock.calls[0][0];
    // 13/09/2026 00:00 Europe/Paris = 12/09 22:00 UTC (UTC+2 en septembre).
    expect((arg.create.startsAt as Date).toISOString()).toBe('2026-09-12T22:00:00.000Z');
  });

  it('refuse une nature inconnue et un taux hors bornes, sans rien écrire', async () => {
    await expect(service.setVatRates('club-1', [{ nature: 'LICORNE', rate: 20 }], now))
      .rejects.toThrow('VALIDATION_ERROR');
    await expect(service.setVatRates('club-1', [{ nature: 'COURT', rate: 120 }], now))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.clubVatRate.upsert).not.toHaveBeenCalled();
  });

  it('club inconnu → CLUB_NOT_FOUND', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service.setVatRates('x', [], now)).rejects.toThrow('CLUB_NOT_FOUND');
  });
});

describe('AccountingService.outstandingCommitments', () => {
  let service: AccountingService;
  const now = new Date('2026-06-15T12:00:00Z');

  beforeEach(() => {
    service = new AccountingService();
    prismaMock.memberPackage.findMany.mockResolvedValue([] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([] as any);
    prismaMock.subscription.findMany.mockResolvedValue([] as any);
  });

  const pkg = (o: Record<string, unknown>) => ({
    id: 'p1', userId: 'u1', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 10,
    amountTotal: null, amountRemaining: null, expiresAt: null, ...o,
  });
  const paye = (id: string, amount: number, refunded = 0) =>
    ({ memberPackageId: id, _sum: { amount, refundedAmount: refunded } });

  it('un carnet à moitié consommé porte la moitié de ce qu’il a coûté', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([pkg({ creditsRemaining: 5 })] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 200)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.deferredCents).toBe(10000);
    expect(out.prepaid.entriesRemaining).toBe(5);
  });

  // ⚠️ LE test de ce bloc. Valoriser au crédit RESTANT (200 €) plutôt qu'à l'argent REÇU
  // (180 €) inventerait 20 € que la caisse n'a jamais vus.
  it('un porte-monnaie vendu avec remise vaut ce qu’il a été PAYÉ, pas ce qu’il crédite', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([
      pkg({ kind: 'WALLET', creditsTotal: null, creditsRemaining: null, amountTotal: 200, amountRemaining: 100 }),
    ] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 180)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.deferredCents).toBe(9000);         // 180 × 100/200
    expect(out.prepaid.walletRemainingCents).toBe(10000); // la prestation due reste 100 €
  });

  // ⚠️ Les deux familles ne s'additionnent PAS : l'une compte des entrées, l'autre des euros.
  // Seul l'argent encaissé d'avance se totalise.
  it('n’additionne jamais des entrées avec des euros', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([
      pkg({ id: 'p1', creditsRemaining: 4 }),
      pkg({ id: 'p2', kind: 'WALLET', creditsTotal: null, creditsRemaining: null, amountTotal: 50, amountRemaining: 50 }),
    ] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 100), paye('p2', 50)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.entriesRemaining).toBe(4);
    expect(out.prepaid.walletRemainingCents).toBe(5000);
    expect(out.prepaid.deferredCents).toBe(4000 + 5000);
  });

  it('un solde expiré ou épuisé n’est plus une dette', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([
      pkg({ id: 'p1', creditsRemaining: 0 }),
      pkg({ id: 'p2', kind: 'WALLET', creditsTotal: null, creditsRemaining: null, amountTotal: 50, amountRemaining: 0 }),
    ] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 100), paye('p2', 50)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.deferredCents).toBe(0);
    expect(out.prepaid.holders).toBe(0);
  });

  it('une vente remboursée ne laisse pas de dette', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([pkg({ creditsRemaining: 10 })] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 200, 200)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.deferredCents).toBe(0);
  });

  // Un solde offert (aucun paiement) est une dette de PRESTATION, pas d'argent : il compte
  // dans les entrées restantes, jamais dans l'encaissé d'avance.
  it('un solde offert ne doit aucun euro, mais bien des entrées', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([pkg({ creditsRemaining: 3 })] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.deferredCents).toBe(0);
    expect(out.prepaid.entriesRemaining).toBe(3);
  });

  it('un total à zéro ne produit pas NaN', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([pkg({ creditsTotal: 0, creditsRemaining: 2 })] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 100)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(Number.isFinite(out.prepaid.deferredCents)).toBe(true);
    expect(out.prepaid.deferredCents).toBe(0);
  });

  it('compte les porteurs, jamais les soldes', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([
      pkg({ id: 'p1', userId: 'u1', creditsRemaining: 2 }),
      pkg({ id: 'p2', userId: 'u1', creditsRemaining: 3 }),
      pkg({ id: 'p3', userId: 'u2', creditsRemaining: 1 }),
    ] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.holders).toBe(2);
  });

  it('signale ce qui expire dans les 30 jours', async () => {
    prismaMock.memberPackage.findMany.mockResolvedValue([
      pkg({ id: 'p1', creditsRemaining: 5, expiresAt: new Date('2026-06-20T00:00:00Z') }),
      pkg({ id: 'p2', creditsRemaining: 5, expiresAt: new Date('2026-12-01T00:00:00Z') }),
    ] as any);
    (prismaMock.payment.groupBy as unknown as jest.Mock).mockResolvedValue([paye('p1', 200), paye('p2', 200)] as any);
    const out = await service.outstandingCommitments('club-1', now);
    expect(out.prepaid.expiringSoon.count).toBe(1);
    expect(out.prepaid.expiringSoon.deferredCents).toBe(10000);
  });

  describe('revenu récurrent', () => {
    const sub = (o: Record<string, unknown>) => ({
      userId: 'u1', status: 'ACTIVE', expiresAt: new Date('2026-08-01T00:00:00Z'),
      periodPriceSnapshot: '49.00', periodMonths: 1, ...o,
    });

    it('ramène chaque abonnement au mois', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([
        sub({ userId: 'u1' }),
        sub({ userId: 'u2', periodPriceSnapshot: '600.00', periodMonths: 12 }),
      ] as any);
      const out = await service.outstandingCommitments('club-1', now);
      expect(out.recurring.monthlyCents).toBe(4900 + 5000);
      expect(out.recurring.activeCount).toBe(2);
    });

    // ⚠️ Une facture impayée n'est pas une recette — mais c'est un abonné à relancer, pas un
    // abonné perdu : il est compté à part, nommé.
    it('écarte un impayé du revenu, et le compte à part', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([
        sub({ userId: 'u1' }),
        sub({ userId: 'u2', status: 'PAST_DUE' }),
      ] as any);
      const out = await service.outstandingCommitments('club-1', now);
      expect(out.recurring.monthlyCents).toBe(4900);
      expect(out.recurring.activeCount).toBe(1);
      expect(out.recurring.pastDueCount).toBe(1);
    });

    it('un abonnement expiré ne rapporte plus rien', async () => {
      prismaMock.subscription.findMany.mockResolvedValue([
        sub({ expiresAt: new Date('2026-05-01T00:00:00Z') }),
      ] as any);
      const out = await service.outstandingCommitments('club-1', now);
      expect(out.recurring.monthlyCents).toBe(0);
    });
  });
});
