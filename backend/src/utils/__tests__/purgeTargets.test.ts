import { parsePurgeSlugs, parseSeedSlugs, parsePurgeDomains, parsePurgeAccounts, memberWhere, accountWhere } from '../purgeTargets';

// Ces helpers gardent le geste le plus destructeur du projet (suppression définitive de clubs
// et de comptes en PRODUCTION). Ils vivent sous `src/` — et pas à côté du script `prisma/` qui
// les utilise — parce qu'un module partagé entre prisma/ et son test doit rester entièrement
// sous src/, sinon `npm run build` casse (contrainte double rootDir tsc/jest).
describe('parsePurgeSlugs', () => {
  const DEFAUTS = ['demo', 'rive-gauche-padel'];

  it('sans --slugs, purge la liste de démo par défaut', () => {
    expect(parsePurgeSlugs(['--purger'], DEFAUTS)).toEqual(DEFAUTS);
  });

  it('avec --slugs, purge EXACTEMENT ce qui est demandé', () => {
    expect(parsePurgeSlugs(['--purger', '--slugs=rive-gauche-padel,padel-arena-paris'], DEFAUTS))
      .toEqual(['rive-gauche-padel', 'padel-arena-paris']);
  });

  // Une liste recopiée à la main dans un terminal SSH : espaces, casse, virgule en trop.
  it('normalise la liste (espaces, casse, doublons, virgules vides)', () => {
    expect(parsePurgeSlugs(['--slugs= Demo , demo,, RIVE-Gauche-Padel ,'], DEFAUTS))
      .toEqual(['demo', 'rive-gauche-padel']);
  });

  // ⚠️ `--slugs=` vide ne doit PAS retomber sur les défauts : on effacerait la démo entière en
  // croyant n'effacer rien. Une liste explicitement vide est une erreur, pas un défaut.
  it('refuse une liste explicitement vide plutôt que de retomber sur les défauts', () => {
    expect(() => parsePurgeSlugs(['--slugs='], DEFAUTS)).toThrow(/vide/i);
    expect(() => parsePurgeSlugs(['--slugs= , ,'], DEFAUTS)).toThrow(/vide/i);
  });

  // ⚠️ La purge, elle, DOIT pouvoir viser un club hors démo (le vieux club de test, par
  // exemple) : c'est ce qui la distingue de `parseSeedSlugs` juste en dessous.
  it('accepte un slug hors de la liste de démo', () => {
    expect(parsePurgeSlugs(['--slugs=padel-arena-paris'], DEFAUTS)).toEqual(['padel-arena-paris']);
  });
});

describe('parseSeedSlugs', () => {
  const CONNUS = ['demo', 'rive-gauche-padel', 'confluence-padel'];

  it('sans --slugs, sème les six clubs de l’écosystème', () => {
    expect(parseSeedSlugs([], CONNUS)).toEqual(CONNUS);
  });

  // ⚠️ LA raison d'être de l'option : la prod ne porte plus que le club vitrine (les cinq
  // comparses y ont été supprimés le 05/08). Un rejeu sans filtre les ressusciterait, et
  // `listedInDirectory` étant à `true`, ils repartiraient dans l'annuaire public.
  it('sème EXACTEMENT les clubs demandés', () => {
    expect(parseSeedSlugs(['--slugs=demo'], CONNUS)).toEqual(['demo']);
  });

  // ⚠️ Un slug inconnu ne peut PAS être ignoré : le peuplement ne sait créer que les clubs
  // codés en dur, donc une faute de frappe ne sèmerait rien tout en annonçant un succès.
  it('refuse un slug inconnu au lieu de le semer dans le vide', () => {
    expect(() => parseSeedSlugs(['--slugs=dmo'], CONNUS)).toThrow(/inconnu/i);
    expect(() => parseSeedSlugs(['--slugs=demo,padel-arena-paris'], CONNUS)).toThrow(/inconnu/i);
  });

  it('hérite de la normalisation et du refus de liste vide', () => {
    expect(parseSeedSlugs(['--slugs= Demo , DEMO '], CONNUS)).toEqual(['demo']);
    expect(() => parseSeedSlugs(['--slugs='], CONNUS)).toThrow(/vide/i);
  });
});

describe('parsePurgeDomains', () => {
  it('sans --domaines, s en tient au domaine de démo', () => {
    expect(parsePurgeDomains(['--purger'], 'demo.palova.fr')).toEqual(['demo.palova.fr']);
  });

  // Les clubs fantômes d'un seed plus ancien portent d'autres domaines (lyon.demo.fr…) : sans
  // cette option, purger leurs clubs laisserait 400 comptes orphelins derrière.
  it('AJOUTE les domaines demandés au domaine de démo, sans le remplacer', () => {
    expect(parsePurgeDomains(['--domaines=lyon.demo.fr, BORDEAUX.demo.fr'], 'demo.palova.fr'))
      .toEqual(['demo.palova.fr', 'lyon.demo.fr', 'bordeaux.demo.fr']);
  });

  it('refuse une liste explicitement vide', () => {
    expect(() => parsePurgeDomains(['--domaines='], 'demo.palova.fr')).toThrow(/vide/i);
  });

  // ⚠️ Un domaine de vraie boîte ne doit JAMAIS entrer dans un critère de purge : ce sont les
  // comptes d'Emil et de ses testeurs. La faute de frappe qui l'ajouterait est fatale.
  it('refuse un domaine de messagerie grand public', () => {
    expect(() => parsePurgeDomains(['--domaines=gmail.com'], 'demo.palova.fr')).toThrow(/messagerie/i);
    expect(() => parsePurgeDomains(['--domaines=lyon.demo.fr,proton.me'], 'demo.palova.fr')).toThrow(/messagerie/i);
  });
});

describe('parsePurgeAccounts', () => {
  it('sans --comptes, ne vise aucun compte nommé', () => {
    expect(parsePurgeAccounts(['--purger'])).toEqual([]);
  });

  it('normalise et dédoublonne les adresses', () => {
    expect(parsePurgeAccounts(['--comptes= Test@palova.fr ,test@palova.fr, owner@palova.fr']))
      .toEqual(['test@palova.fr', 'owner@palova.fr']);
  });
});

describe('memberWhere', () => {
  // ⚠️ LE garde-fou du 30/07 : un critère par domaine SEUL aurait effacé 42 comptes
  // `abodemo-*` préexistants, rattachés à un tout autre club. Les DEUX conditions doivent
  // rester présentes, ensemble, quoi qu'il arrive.
  it('exige TOUJOURS les deux conditions : club visé ET domaine de démo', () => {
    expect(memberWhere(['c1', 'c2'], ['demo.palova.fr'])).toEqual({
      clubId: { in: ['c1', 'c2'] },
      user: { OR: [{ email: { endsWith: '@demo.palova.fr' } }] },
    });
  });

  it('accepte plusieurs domaines sans jamais lâcher la condition de club', () => {
    const w = memberWhere(['c1'], ['demo.palova.fr', 'lyon.demo.fr']);
    expect(w.clubId).toEqual({ in: ['c1'] });
    expect(w.user.OR).toHaveLength(2);
    expect(w.user.OR[1]).toEqual({ email: { endsWith: '@lyon.demo.fr' } });
  });
});

describe('accountWhere', () => {
  // ⚠️ LA garde absolue : `super@palova.fr` est l'UNIQUE super-admin de la production. Le
  // supprimer fermerait /superadmin à tout jamais — sans lui, plus personne ne peut créer un
  // club, et la création en libre-service est fermée. Elle est dans le WHERE, pas dans une
  // vérification préalable : aucun appelant ne peut l'oublier.
  it('exclut TOUJOURS les super-admins, quoi qu on lui demande', () => {
    expect(accountWhere(['super@palova.fr', 'test@palova.fr'])).toEqual({
      email: { in: ['super@palova.fr', 'test@palova.fr'], mode: 'insensitive' },
      isSuperAdmin: false,
    });
  });

  it('vise les adresses à la casse près (une adresse se recopie en majuscules)', () => {
    expect(accountWhere(['test@palova.fr']).email.mode).toBe('insensitive');
  });
});
