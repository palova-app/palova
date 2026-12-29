import { drawLetterVariant, letterVariantFor } from '../letterVariant';

describe('letterVariantFor', () => {
  // ⚠️ LE point à ne jamais perdre : la relance doit reprendre la lettre du premier envoi. Deux
  // discours différents au même club, et les deux colonnes du test ne veulent plus rien dire.
  it('reprend la variante posée', () => {
    expect(letterVariantFor('SHORT')).toBe('SHORT');
    expect(letterVariantFor('LONG')).toBe('LONG');
  });

  // ⚠️ Rien de posé ⇒ la lettre éprouvée, JAMAIS un tirage : l'aperçu appelle cette fonction lui
  // aussi, et un tirage ici lui ferait montrer une lettre que l'envoi ne choisira pas. C'est
  // aussi le cas des 503 clubs écrits avant le 2026-09-19, qui ont tous reçu la longue.
  it('rien de posé : LONG, et le résultat ne varie jamais d’un appel à l’autre', () => {
    const dix = Array.from({ length: 10 }, () => letterVariantFor(null));
    expect(new Set(dix)).toEqual(new Set(['LONG']));
    expect(letterVariantFor(undefined)).toBe('LONG');
  });

  // Une valeur abîmée ne doit pas arrêter le démarchage : elle vaut « rien de posé ».
  it('traite une valeur illisible comme absente', () => {
    expect(letterVariantFor('COURTE')).toBe('LONG');
    expect(letterVariantFor('')).toBe('LONG');
    expect(letterVariantFor('short')).toBe('LONG');
  });
});

describe('drawLetterVariant', () => {
  // Test arrêté le 2026-12-04 : tout le monde reçoit la lettre HTML.
  it('donne toujours la lettre HTML', () => {
    const vus = new Set(Array.from({ length: 400 }, () => drawLetterVariant()));
    expect(vus).toEqual(new Set(['LONG']));
  });
});
