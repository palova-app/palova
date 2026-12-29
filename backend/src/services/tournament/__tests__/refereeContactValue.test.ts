import { normalizeContactValue } from '../refereeContactValue';

// Plus de miroir d'enum à garder : les canaux sont désormais trois colonnes indépendantes
// (`refereeContactMessaging` / `refereeContactPhone` / `refereeContactEmail`), pas une énumération.
// Ce module ne connaît plus que le FORMAT d'une coordonnée.

describe('normalizeContactValue', () => {
  it('rend null sur une saisie vide ou blanche — c’est-à-dire canal décoché', () => {
    expect(normalizeContactValue('PHONE', '')).toBeNull();
    expect(normalizeContactValue('PHONE', '   ')).toBeNull();
    expect(normalizeContactValue('PHONE', undefined)).toBeNull();
  });

  it('accepte un téléphone français, international ou pointé', () => {
    expect(normalizeContactValue('PHONE', ' 06 12 34 56 78 ')).toBe('06 12 34 56 78');
    expect(normalizeContactValue('PHONE', '+33 6 12 34 56 78')).toBe('+33 6 12 34 56 78');
    expect(normalizeContactValue('PHONE', '06.12.34.56.78')).toBe('06.12.34.56.78');
  });

  it('refuse un téléphone alphabétique ou trop court', () => {
    expect(() => normalizeContactValue('PHONE', 'appelez-moi')).toThrow('VALIDATION_ERROR');
    expect(() => normalizeContactValue('PHONE', '123')).toThrow('VALIDATION_ERROR');
  });

  // Le mélange des genres était le bug d'origine : un email saisi sous le canal téléphone.
  // Chaque canal ayant maintenant SA colonne, la confusion ne peut plus venir que d'une
  // saisie fautive — que la validation attrape ici.
  it('refuse un email là où on attend un téléphone, et l’inverse', () => {
    expect(() => normalizeContactValue('PHONE', 'arbitre@palova.fr')).toThrow('VALIDATION_ERROR');
    expect(() => normalizeContactValue('EMAIL', '06 12 34 56 78')).toThrow('VALIDATION_ERROR');
  });

  it('accepte un email plausible et refuse le reste', () => {
    expect(normalizeContactValue('EMAIL', ' Denis@Palova.fr ')).toBe('Denis@Palova.fr');
    expect(() => normalizeContactValue('EMAIL', 'denis')).toThrow('VALIDATION_ERROR');
    expect(() => normalizeContactValue('EMAIL', 'denis@palova')).toThrow('VALIDATION_ERROR');
    expect(() => normalizeContactValue('EMAIL', 'a b@palova.fr')).toThrow('VALIDATION_ERROR');
  });

  it('refuse au-delà de 120 caractères', () => {
    expect(() => normalizeContactValue('EMAIL', `${'a'.repeat(115)}@palova.fr`)).toThrow('VALIDATION_ERROR');
  });
});
