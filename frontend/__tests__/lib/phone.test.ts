import { formatPhoneFr, telHref } from '@/lib/phone';

describe('formatPhoneFr', () => {
  it('espace un numéro français par paires', () => {
    expect(formatPhoneFr('0639980004')).toBe('06 39 98 00 04');
    expect(formatPhoneFr('0123456789')).toBe('01 23 45 67 89');
  });

  it('est idempotent — un numéro déjà présentable ne bouge pas', () => {
    // ⚠️ Le club saisit ce qu'il veut : la moitié des fiches portent déjà des espaces, des
    // points ou des tirets. Reformater doit donner le même résultat, jamais un empilement.
    expect(formatPhoneFr('06 39 98 00 04')).toBe('06 39 98 00 04');
    expect(formatPhoneFr('06.39.98.00.04')).toBe('06 39 98 00 04');
    expect(formatPhoneFr('06-39-98-00-04')).toBe('06 39 98 00 04');
  });

  it('garde l’indicatif international lisible', () => {
    expect(formatPhoneFr('+33639980004')).toBe('+33 6 39 98 00 04');
    expect(formatPhoneFr('0033639980004')).toBe('+33 6 39 98 00 04');
  });

  it('rend TEL QUEL ce qu’il ne reconnaît pas', () => {
    // ⚠️ Le champ est du texte libre : un numéro étranger, un poste, une consigne. Mieux vaut
    // l'afficher tel que le club l'a écrit que le découper en paires qui ne veulent rien dire.
    expect(formatPhoneFr('+41 22 345 67 89')).toBe('+41 22 345 67 89');
    expect(formatPhoneFr('01 23 45 67 89 poste 3')).toBe('01 23 45 67 89 poste 3');
    expect(formatPhoneFr('nous écrire')).toBe('nous écrire');
  });

  it('ne rend rien sur du vide', () => {
    expect(formatPhoneFr('')).toBe('');
    expect(formatPhoneFr(null)).toBe('');
    expect(formatPhoneFr(undefined)).toBe('');
    expect(formatPhoneFr('   ')).toBe('');
  });
});

describe('telHref', () => {
  it('compacte le numéro — un lien tel: ne contient pas d’espaces', () => {
    expect(telHref('06 39 98 00 04')).toBe('tel:0639980004');
    expect(telHref('06.39.98.00.04')).toBe('tel:0639980004');
    expect(telHref('+33 6 39 98 00 04')).toBe('tel:+33639980004');
  });

  it('reste cliquable sur un numéro qu’il ne sait pas mettre en forme', () => {
    // ⚠️ Le lien est PLUS permissif que l'affichage : un club frontalier garde son bouton
    // d'appel même si Palova ne sait pas espacer un numéro suisse.
    expect(telHref('+41 22 345 67 89')).toBe('tel:+41223456789');
    expect(telHref('0565')).toBe('tel:0565');
  });

  it('rend null quand il n’y a pas de quoi appeler', () => {
    // ⚠️ `null`, pas une chaîne vide : l'appelant doit pouvoir ne PAS rendre le lien du tout,
    // plutôt qu'un `<a href="tel:">` qui n'appelle personne.
    expect(telHref('nous écrire')).toBeNull();
    expect(telHref('')).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});
