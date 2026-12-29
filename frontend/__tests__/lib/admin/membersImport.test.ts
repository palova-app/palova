import { parseMembersCsv, parseImportedBirthDate, splitCsvLine } from '@/lib/admin/membersImport';

describe('splitCsvLine', () => {
  it('respecte les guillemets et le séparateur à l’intérieur', () => {
    expect(splitCsvLine('a;"b;c";d', ';')).toEqual(['a', 'b;c', 'd']);
  });
  it('""  = un guillemet littéral', () => {
    expect(splitCsvLine('a;"il dit ""ok""";b', ';')).toEqual(['a', 'il dit "ok"', 'b']);
  });
  it('cellule vide finale conservée', () => {
    expect(splitCsvLine('a;b;', ';')).toEqual(['a', 'b', '']);
  });
});

describe('parseImportedBirthDate', () => {
  it.each([
    ['14/03/1985', '1985-03-14'],
    ['1985-03-14', '1985-03-14'],
    ['14-03-1985', '1985-03-14'],
    ['4/3/1985', '1985-03-04'],
    ['14.03.1985', '1985-03-14'],
  ])('%s → %s', (raw, iso) => expect(parseImportedBirthDate(raw)).toBe(iso));

  // ⚠️ Sans le contrôle de date RÉELLE, `Date` décale le 31 février au 3 mars en silence.
  it('31/02/1985 est refusé, pas décalé au 3 mars', () => {
    expect(parseImportedBirthDate('31/02/1985')).toBeNull();
  });
  it.each(['', 'hier', '14/13/1985', '14/03/1820', '1985'])('%s → null', (raw) => {
    expect(parseImportedBirthDate(raw)).toBeNull();
  });
});

describe('parseMembersCsv', () => {
  it('lit un fichier Excel FR (BOM + point-virgule) et normalise', () => {
    const csv = '﻿Prénom;Nom;Email;Téléphone;N° Licence;Date de naissance\r\n'
      + 'Émil;Norvilède;Emil.N@Example.FR;06 11 22 33 44;1234567;14/03/1985\r\n';
    const { rows, errors } = parseMembersCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toEqual([{
      firstName: 'Émil', lastName: 'Norvilède', email: 'emil.n@example.fr',
      phone: '06 11 22 33 44', membershipNo: '1234567', birthDate: '1985-03-14',
    }]);
  });

  it('accepte la virgule et les colonnes dans un autre ordre', () => {
    const csv = 'Nom,Prenom,Mail\nDupont,Marie,m@d.fr\n';
    const { rows, errors } = parseMembersCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ firstName: 'Marie', lastName: 'Dupont', email: 'm@d.fr' });
  });

  it('accepte la tabulation (copier-coller depuis un tableur)', () => {
    const { rows } = parseMembersCsv('Prénom\tNom\tEmail\nLéa\tMartin\tl@m.fr\n');
    expect(rows[0]).toMatchObject({ firstName: 'Léa', lastName: 'Martin', email: 'l@m.fr' });
  });

  // ⚠️ LE cas qui décide de tout : l'école de tennis n'a pas d'adresses. Exiger l'email ferait
  // échouer l'import de la moitié du fichier d'un club.
  it('garde un licencié SANS email (email null, aucune erreur)', () => {
    const { rows, errors } = parseMembersCsv('Prénom;Nom;Email\nTom;Petit;\n');
    expect(errors).toEqual([]);
    expect(rows).toEqual([{ firstName: 'Tom', lastName: 'Petit', email: null, phone: null, membershipNo: null, birthDate: null }]);
  });

  it('écarte une ligne sans nom ou sans prénom, en la numérotant comme le tableur', () => {
    const csv = 'Prénom;Nom\nA;B\n;C\nD;\n';
    const { rows, errors } = parseMembersCsv(csv);
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([
      { line: 3, reason: 'Prénom ou nom manquant' },
      { line: 4, reason: 'Prénom ou nom manquant' },
    ]);
  });

  it('écarte une adresse illisible', () => {
    const { rows, errors } = parseMembersCsv('Prénom;Nom;Email\nA;B;pas-une-adresse\n');
    expect(rows).toHaveLength(0);
    expect(errors[0]).toMatchObject({ line: 2 });
  });

  // ⚠️ Sans ce contrôle, la 2ᵉ ligne se rattacherait au compte de la 1ʳᵉ et l'écraserait.
  it('écarte un doublon d’adresse DANS le fichier, en gardant la première', () => {
    const csv = 'Prénom;Nom;Email\nA;B;x@y.fr\nC;D;X@Y.FR\n';
    const { rows, errors } = parseMembersCsv(csv);
    expect(rows).toEqual([expect.objectContaining({ firstName: 'A', email: 'x@y.fr' })]);
    expect(errors[0]).toMatchObject({ line: 3 });
  });

  it('garde l’adhérent malgré une date illisible, mais le signale', () => {
    const { rows, errors } = parseMembersCsv('Prénom;Nom;Naissance\nA;B;32/13/1985\n');
    expect(rows[0]).toMatchObject({ firstName: 'A', birthDate: null });
    expect(errors[0].reason).toContain('ignorée');
  });

  it('refuse tout net un en-tête sans Prénom/Nom, sans deviner', () => {
    const { rows, errors } = parseMembersCsv('Identifiant;Adresse\n1;x@y.fr\n');
    expect(rows).toEqual([]);
    expect(errors).toEqual([{ line: 1, reason: 'Colonnes « Prénom » et « Nom » introuvables dans l’en-tête' }]);
  });

  it('fichier vide', () => {
    expect(parseMembersCsv('').rows).toEqual([]);
    expect(parseMembersCsv('   \n\n').errors[0].reason).toBe('Fichier vide');
  });

  it('ignore les lignes blanches au milieu et à la fin', () => {
    const { rows, errors } = parseMembersCsv('Prénom;Nom\nA;B\n\n\nC;D\n\n');
    expect(rows).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  // ⚠️ Les numéros annoncés au club doivent être ceux de SON tableur : filtrer les lignes vides
  // avant de numéroter faisait dériver le compte, et on l'envoyait corriger la mauvaise ligne.
  it('numérote comme le tableur même avec des lignes vides intercalées', () => {
    //  1: en-tête · 2: A;B · 3: vide · 4: ;C (fautive) · 5: vide · 6: D;E
    const { rows, errors } = parseMembersCsv('Prénom;Nom\nA;B\n\n;C\n\nD;E\n');
    expect(rows).toHaveLength(2);
    expect(errors).toEqual([{ line: 4, reason: 'Prénom ou nom manquant' }]);
  });
});
