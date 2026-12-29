import { contactSpamSignals, isContactSpam, isDisposableEmail, parseElapsed } from '../contactSpam';
import { buildInquiryPayload } from '../support.service';

describe('contactSpam — signes de robot du formulaire public', () => {
  const human = { email: 'gerant@padel-riviera.fr', message: 'Bonjour, je gère un club de 6 terrains.', elapsedMs: 40000 };

  it('un vrai prospect : aucun signe', () => {
    expect(contactSpamSignals(human)).toEqual([]);
  });

  it('chrono absent ou trop court', () => {
    expect(contactSpamSignals({ ...human, elapsedMs: undefined })).toEqual(['envoyé sans afficher le formulaire']);
    expect(contactSpamSignals({ ...human, elapsedMs: 800 })).toEqual(['formulaire rempli en moins de 3 s']);
  });

  it('adresses jetables (liste + sous-domaines .my.id), sans toucher gmail/orange', () => {
    expect(isDisposableEmail('x@yopmail.com')).toBe(true);
    expect(isDisposableEmail('Jean.Exemple9239@LEMAIL.MY.ID')).toBe(true);
    expect(isDisposableEmail('x@autre.my.id')).toBe(true);
    expect(isDisposableEmail('club@gmail.com')).toBe(false);
    expect(isDisposableEmail('club@orange.fr')).toBe(false);
  });

  it('le spam du 2026-12-07 cumule deux signes → écarté', () => {
    const s = contactSpamSignals({
      email: 'jean.exemple9239@lemail.my.id', elapsedMs: 20000,
      message: 'Les détails sont ici : https://dropshare.online/fr/sw/palova',
    });
    expect(s).toEqual(['adresse e-mail jetable', 'lien dans le message']);
    expect(isContactSpam(s)).toBe(true);
  });

  it('un seul signe ne suffit jamais à écarter', () => {
    expect(isContactSpam(['lien dans le message'])).toBe(false);
  });

  it('parseElapsed : nombre entier en chaîne seulement', () => {
    expect(parseElapsed('4500')).toBe(4500);
    expect(parseElapsed(undefined)).toBeUndefined();
    expect(parseElapsed('abc')).toBeUndefined();
    expect(parseElapsed('-1')).toBeUndefined();
  });

  it('une demande marquée porte « robot ? » dans le titre et la liste des signes', () => {
    const p = buildInquiryPayload(
      { name: 'Camille', email: 'c@club.fr', message: 'Bonjour à vous', spamSignals: ['lien dans le message'] },
      '2026-12-07T00:00:00Z',
    );
    expect(p.title).toBe('[Prospect — robot ?] Camille');
    expect(p.body).toContain('Robot possible** : lien dans le message');
    expect(buildInquiryPayload({ name: 'Camille', email: 'c@club.fr', message: 'Bonjour à vous' }, 'x').title)
      .toBe('[Prospect] Camille');
  });
});
