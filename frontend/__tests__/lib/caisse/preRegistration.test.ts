import {
  preRegistrationStatusLabel, preRegistrationErrorLabel, openRequestFor, preRegistrationOffer, sellKeyFor,
} from '../../../lib/caisse/preRegistration';

describe('preRegistration', () => {
  it("libellés d'état lisibles par un joueur", () => {
    expect(preRegistrationStatusLabel('PENDING')).toBe('En attente du club');
    expect(preRegistrationStatusLabel('ACCEPTED')).toBe('Acceptée — à régler au club');
    expect(preRegistrationStatusLabel('PAID')).toBe('Réglée');
  });

  it("libellés d'erreur, jamais le code brut", () => {
    expect(preRegistrationErrorLabel(new Error('PRE_REGISTRATION_EXISTS'))).toBe('Vous avez déjà une demande en cours pour cette offre.');
    expect(preRegistrationErrorLabel(new Error('ALREADY_SUBSCRIBED'))).toBe('Vous avez déjà cette adhésion en cours.');
    expect(preRegistrationErrorLabel(new Error('XYZ'))).toBe('La demande n’a pas pu être envoyée. Réessayez.');
  });

  it("trouve la demande OUVERTE d'une offre", () => {
    const rows = [
      { id: 'a', status: 'REFUSED', plan: { id: 'p1' }, packageTemplate: null },
      { id: 'b', status: 'PENDING', plan: { id: 'p1' }, packageTemplate: null },
    ] as never;
    expect(openRequestFor(rows, 'plan', 'p1')?.id).toBe('b');
    expect(openRequestFor(rows, 'package', 'p1')).toBeNull();
  });

  it("nom, prix et clé de vente d'une demande", () => {
    const plan = { plan: { id: 'p1', name: 'Famille', periodPrice: '190', periodMonths: 12 }, packageTemplate: null };
    const pack = { plan: null, packageTemplate: { id: 't1', name: '5 tickets', price: '100' } };
    expect(preRegistrationOffer(plan)).toEqual({ name: 'Famille', price: '190' });
    expect(sellKeyFor(plan)).toBe('subscription:p1');
    expect(sellKeyFor(pack)).toBe('package:t1');
    expect(sellKeyFor({ plan: null, packageTemplate: null })).toBeNull();
  });
});
