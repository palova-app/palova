import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import '../../__mocks__/prisma';
import { placesPhrase, refActivite, typeActivite, reservationUrl } from '../notifications';

describe('placesPhrase', () => {
  it('partie complète (0 place)', () => {
    expect(placesPhrase(0)).toBe('La partie est désormais complète.');
  });
  it('singularise « 1 place »', () => {
    expect(placesPhrase(1)).toContain('1 place');
    expect(placesPhrase(1)).not.toContain('places');
  });
  it('pluralise « 2 places »', () => {
    expect(placesPhrase(2)).toContain('2 places');
  });
});

describe('refActivite', () => {
  it('tournoi / événement / cours', () => {
    expect(refActivite('tournament')).toBe('le tournoi');
    expect(refActivite('event')).toBe("l'événement");
    expect(refActivite('lesson')).toBe('le cours');
  });
});

describe('typeActivite', () => {
  it('tournoi / événement / cours', () => {
    expect(typeActivite('tournament')).toBe('tournoi');
    expect(typeActivite('event')).toBe('événement');
    expect(typeActivite('lesson')).toBe('cours');
  });
});

describe('reservationUrl', () => {
  it('partie ouverte (PUBLIC + padel) → la PAGE de la partie', () => {
    expect(reservationUrl('arena', 'r1', { visibility: 'PUBLIC', sportKey: 'padel' }))
      .toMatch(/\/parties\/r1$/);
  });

  it('ne renvoie JAMAIS la liste /parties', () => {
    for (const m of [
      { visibility: 'PUBLIC', sportKey: 'padel' },
      { visibility: 'PRIVATE', sportKey: 'padel' },
      { visibility: 'PUBLIC', sportKey: 'tennis' },
    ]) {
      expect(reservationUrl('arena', 'r1', m)).not.toMatch(/\/parties$/);
    }
  });

  it('résa privée → la réservation dans Mon agenda (jamais /parties/:id, qui la refuse)', () => {
    expect(reservationUrl('arena', 'r1', { visibility: 'PRIVATE', sportKey: 'padel' }))
      .toMatch(/\/me\/reservations\?resa=r1$/);
  });

  it('sport sans parties ouvertes → Mon agenda, même en PUBLIC', () => {
    expect(reservationUrl('arena', 'r1', { visibility: 'PUBLIC', sportKey: 'tennis' }))
      .toMatch(/\/me\/reservations\?resa=r1$/);
  });

  it('visibilité ou sport inconnus → Mon agenda (repli sûr, jamais un 404)', () => {
    expect(reservationUrl('arena', 'r1', {})).toMatch(/\/me\/reservations\?resa=r1$/);
  });

  it('pointe le sous-domaine du club', () => {
    expect(reservationUrl('arena', 'r1', { visibility: 'PUBLIC', sportKey: 'padel' })).toContain('arena');
  });
});

// ⚠️ GARDE DE SOURCE — modèle `scoreFormat.test.ts` : on LIT le fichier.
// Une notification parle d'un OBJET ; elle doit ouvrir cet objet, jamais la page de section
// qui le contient. Ces trois chemins-là ont chacun coûté un aller-retour : `/parties` ne
// montre que les parties ouvertes À VENIR (ni la privée, ni la passée, ni celle qu'on vient
// de quitter), et `/admin/lessons` comme `/me/abonnements` ne sont pas des pages — le second
// portait le lien de l'avis de reconduction, une mention légale (art. L215-1).
describe('liens de notification — pas de page de section, pas de route morte', () => {
  // Les notifications vivent dans email/notifications/ (un fichier par domaine) : on les lit toutes.
  const dir = join(__dirname, '..', 'notifications');
  const source = readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');

  it('aucune notification ne renvoie vers la LISTE /parties', () => {
    expect(source).not.toMatch(/clubAppUrl\([^)]*['"`]\/parties['"`]\s*\)/);
  });

  it('aucune notification ne renvoie vers une route inexistante', () => {
    for (const dead of ['/admin/lessons', '/me/abonnements']) {
      expect(source).not.toContain(`'${dead}'`);
    }
  });
});
