import { isUnreadableEmail } from '../emailShape';

describe('isUnreadableEmail', () => {
  it('écarte ce qui ne peut pas être écrit', () => {
    for (const email of ['pas-une-adresse', '', '   ', '@club.fr', 'jean@', 'jean@localhost', 'a@b@c.fr']) {
      expect(isUnreadableEmail(email)).toBe(true);
    }
  });

  it('accepte une adresse professionnelle', () => {
    expect(isUnreadableEmail('contact@padel-altitude.fr')).toBe(false);
    expect(isUnreadableEmail('contact@club.local-padel.fr')).toBe(false);
    expect(isUnreadableEmail('info@club-exemple.com')).toBe(false);
  });

  // ⚠️ LA garde du renversement du 2026-09-05 : une boîte grand public n'est plus écartée.
  // C'est l'adresse que publient beaucoup de clubs — la refuser revenait à renoncer à eux.
  it('accepte une boîte grand public : gmail, orange, hotmail…', () => {
    for (const email of [
      'jean@gmail.com', 'club@orange.fr', 'padel@free.fr', 'asso@hotmail.fr',
      'contact@wanadoo.fr', 'bureau@outlook.com', 'tennis@laposte.net', 'info@yahoo.fr',
    ]) {
      expect(isUnreadableEmail(email)).toBe(false);
    }
  });

  it('tolère espaces et majuscules', () => {
    expect(isUnreadableEmail('  Jean@GMAIL.com ')).toBe(false);
    expect(isUnreadableEmail('  PAS-UNE-ADRESSE ')).toBe(true);
  });

  // Incident du 2026-12-07 : adresses de test restées en file, refusées par le serveur.
  it('écarte les domaines réservés, qui n’existeront jamais', () => {
    for (const email of [
      'verification-us-pecq-20261017@prospect.palova.invalid', 'a@club.test', 'a@club.example',
      'a@example.com', 'a@mail.example.org', 'a@machine.local', 'A@PROSPECT.PALOVA.INVALID',
    ]) {
      expect(isUnreadableEmail(email)).toBe(true);
    }
  });
});
