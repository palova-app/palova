import { humanError } from '../../lib/errors';

/**
 * ⚠️ « Failed to fetch » s'affichait tel quel au gérant sur « Ventes & journée » dès que le
 * réseau toussait (balayage du 2026-08-10). Un message technique en anglais dans un
 * back-office français ne dit rien de ce qu'il faut faire, et fait douter des chiffres
 * affichés au-dessus.
 */
describe('humanError', () => {
  it('traduit la panne réseau de fetch', () => {
    expect(humanError(new TypeError('Failed to fetch'))).toMatch(/connexion|réseau/i);
    // Les navigateurs ne s'accordent pas sur le libellé — Firefox et Safari ont le leur.
    expect(humanError(new TypeError('NetworkError when attempting to fetch resource.'))).toMatch(/connexion|réseau/i);
    expect(humanError(new TypeError('Load failed'))).toMatch(/connexion|réseau/i);
  });

  it('laisse passer un message métier déjà écrit en français', () => {
    expect(humanError(new Error('Montant invalide ou supérieur au remboursable.')))
      .toBe('Montant invalide ou supérieur au remboursable.');
  });

  it('traduit les codes serveur les plus courants', () => {
    expect(humanError(new Error('FORBIDDEN'))).toMatch(/droits|autorisé/i);
    expect(humanError(new Error('UNAUTHORIZED'))).toMatch(/session|reconnect/i);
  });

  it('ne montre JAMAIS un code brut : un code inconnu devient une phrase', () => {
    // Un `UPPER_SNAKE_CASE` non traduit est du jargon serveur — il ne doit pas fuir à l'écran.
    const out = humanError(new Error('WIDGET_FROBNICATION_FAILED'));
    expect(out).not.toContain('WIDGET_FROBNICATION_FAILED');
    expect(out).toMatch(/erreur/i);
  });

  it('tolère ce qui n’est pas une Error', () => {
    expect(humanError(null)).toMatch(/erreur/i);
    expect(humanError(undefined)).toMatch(/erreur/i);
    expect(humanError({})).toMatch(/erreur/i);
    expect(humanError(new Error('   '))).toMatch(/erreur/i);
    // Une chaîne jetée telle quelle est traitée comme un message : c'est bien une phrase.
    expect(humanError('boom')).toBe('boom');
  });

  it('accepte un dictionnaire de messages métier propre à la page', () => {
    expect(humanError(new Error('HAS_REGISTRATIONS'), { HAS_REGISTRATIONS: 'Ce tournoi a des inscrits.' }))
      .toBe('Ce tournoi a des inscrits.');
  });
});
