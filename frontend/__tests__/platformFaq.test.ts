import { PLATFORM_FAQ } from '../lib/platform/platformContent';

describe('PLATFORM_FAQ (FAQ des gérants, servie sur /faq)', () => {
  it('a des questions et des réponses non vides', () => {
    for (const e of PLATFORM_FAQ) {
      expect([e.question, e.question.trim().endsWith('?')]).toEqual([e.question, true]);
      expect(e.answer.trim().length).toBeGreaterThan(0);
      expect(e.category.trim().length).toBeGreaterThan(0);
    }
  });

  // Un gérant qui découvre Palova demande « c'est quoi, le niveau d'un joueur ? » avant
  // d'activer le réglage. La réponse doit MONTRER la grille, pas la décrire.
  it('explique le niveau des joueurs et renvoie à la grille /niveaux', () => {
    const entry = PLATFORM_FAQ.find((e) => e.answer.includes('/niveaux'));
    expect(entry).toBeDefined();
    expect(entry!.question).toMatch(/niveau/i);
  });
});
