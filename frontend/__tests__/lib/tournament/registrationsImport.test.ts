import { readFileSync } from 'fs';
import { join } from 'path';
import {
  parseRegistrationsCsv, splitFullName, importedPlayerLabel, importedPairWeight,
  MAX_RANK_POINTS, NOT_TEXT_REASON,
} from '@/lib/tournament/registrationsImport';

/** La source d'un fichier du dépôt — idiome des tests miroirs (`scoreFormat`, `level`). */
const source = (...segments: string[]) => readFileSync(join(__dirname, '..', '..', '..', ...segments), 'utf8');
const PAIR_WEIGHT_SRC = ['..', 'backend/src/services/tournamentDraw/pairWeight.ts'];

/**
 * Garde du parseur du fichier d'inscriptions.
 *
 * ⚠️ Il est TOLÉRANT par décision : un juge-arbitre qui doit nettoyer le fichier du club avant
 * de l'importer ne l'importera pas, et ressaisira quarante binômes à la main — exactement ce
 * que cette fonctionnalité existe pour éviter. Chaque test ci-dessous correspond à une forme de
 * fichier réellement rencontrée.
 */

const rows = (csv: string) => parseRegistrationsCsv(csv).rows;
const errs = (csv: string) => parseRegistrationsCsv(csv).errors;

describe('splitFullName', () => {
  it('coupe au PREMIER espace, jamais au dernier', () => {
    /**
     * ⚠️ Une liste française s'écrit « Prénom Nom », et les noms composés sont bien plus
     * fréquents que les prénoms composés. Couper au dernier espace donnerait
     * « Jean De La » + « Croix ».
     */
    expect(splitFullName('Jean De La Croix')).toEqual({ firstName: 'Jean', lastName: 'De La Croix' });
    expect(splitFullName('Emil Norvilède')).toEqual({ firstName: 'Emil', lastName: 'Norvilède' });
  });

  it('accepte un nom seul et écrase les espaces en trop', () => {
    expect(splitFullName('  Zidane  ')).toEqual({ firstName: 'Zidane', lastName: '' });
    expect(splitFullName('Emil   Norvilède')).toEqual({ firstName: 'Emil', lastName: 'Norvilède' });
  });

  it('rend null sur du vide', () => {
    expect(splitFullName('   ')).toBeNull();
  });
});

describe('parseRegistrationsCsv — les formes de fichiers réelles', () => {
  it('lit la liste recopiée à la main : deux colonnes de noms complets', () => {
    const out = rows('Joueur 1;Joueur 2\nEmil Norvilède;Adam Bernard\nLea Martin;Zoe Petit\n');
    expect(out).toHaveLength(2);
    expect(importedPlayerLabel(out[0].captain)).toBe('Emil Norvilède');
    expect(importedPlayerLabel(out[0].partner)).toBe('Adam Bernard');
  });

  it('lit le tableur propre : une colonne par champ', () => {
    const out = rows(
      'Prénom capitaine;Nom capitaine;Prénom coéquipier;Nom coéquipier\n'
      + 'Emil;Norvilède;Adam;Bernard\n',
    );
    expect(out).toHaveLength(1);
    expect(out[0].captain).toMatchObject({ firstName: 'Emil', lastName: 'Norvilède' });
    expect(out[0].partner).toMatchObject({ firstName: 'Adam', lastName: 'Bernard' });
  });

  it('accepte la virgule, le point-virgule et la tabulation', () => {
    expect(rows('Joueur 1,Joueur 2\nA Un,B Deux\n')).toHaveLength(1);
    expect(rows('Joueur 1;Joueur 2\nA Un;B Deux\n')).toHaveLength(1);
    expect(rows('Joueur 1\tJoueur 2\nA Un\tB Deux\n')).toHaveLength(1);
  });

  it('avale le BOM d’Excel et les guillemets', () => {
    const out = rows('﻿"Joueur 1";"Joueur 2"\n"Emil Norvilède";"Adam Bernard"\n');
    expect(out).toHaveLength(1);
    expect(out[0].captain.firstName).toBe('Emil');
  });

  it('accepte les colonnes dans n’importe quel ordre, accentuées ou non', () => {
    const out = rows('Email joueur 2;JOUEUR 2;joueur 1;Classement joueur 1\n'
      + 'b@x.fr;B Deux;A Un;900\n');
    expect(out[0].captain).toMatchObject({ firstName: 'A', rankPoints: 900 });
    expect(out[0].partner).toMatchObject({ firstName: 'B', email: 'b@x.fr' });
  });

  it('saute les lignes vides SANS décaler la numérotation', () => {
    /**
     * ⚠️ Filtrer les lignes vides décalerait les numéros annoncés, et le club irait corriger
     * la mauvaise ligne dans son tableur — exactement ce qu'on lui demande de faire.
     */
    const e = errs('Joueur 1;Joueur 2\n\n\nEmil N;\n');
    expect(e).toEqual([{ line: 4, reason: 'Il manque un des deux joueurs du binôme.' }]);
  });
});

describe('parseRegistrationsCsv — ce qu’il exige, et ce qu’il n’exige pas', () => {
  it('n’exige NI email NI classement', () => {
    // Un J/A reçoit très souvent une liste sans adresses : le serveur sait créer un joueur
    // sans email, sur un domaine bloqué au transport.
    const out = rows('Joueur 1;Joueur 2\nA Un;B Deux\n');
    expect(out[0].captain).toMatchObject({ email: null, rankPoints: null });
  });

  it('refuse une ligne à un seul joueur', () => {
    expect(errs('Joueur 1;Joueur 2\nA Un;\n')).toHaveLength(1);
    expect(rows('Joueur 1;Joueur 2\nA Un;\n')).toHaveLength(0);
  });

  it('refuse le fichier dont il manque une colonne de joueur, et le DIT', () => {
    const p = parseRegistrationsCsv('Joueur 1;Email\nA Un;a@x.fr\n');
    expect(p.rows).toHaveLength(0);
    expect(p.errors[0].reason).toContain('Colonnes manquantes');
    // ⚠️ Le numéro pointe l'EN-TÊTE : c'est lui qu'il faut corriger, pas une ligne de données.
    expect(p.errors[0].line).toBe(1);
  });

  it('refuse un binôme fait du même joueur deux fois', () => {
    const e = errs('Joueur 1;Email joueur 1;Joueur 2;Email joueur 2\nA Un;a@x.fr;A Un;a@x.fr\n');
    expect(e[0].reason).toContain('deux fois');
  });

  it('refuse un joueur déjà pris dans un binôme précédent, en NOMMANT la ligne', () => {
    const e = errs(
      'Joueur 1;Email joueur 1;Joueur 2;Email joueur 2\n'
      + 'A Un;a@x.fr;B Deux;b@x.fr\n'
      + 'C Trois;c@x.fr;A Un;a@x.fr\n',
    );
    expect(e).toEqual([{ line: 3, reason: 'Joueur déjà inscrit ligne 2.' }]);
  });

  it('écarte une adresse illisible plutôt que de l’envoyer', () => {
    const out = rows('Joueur 1;Email joueur 1;Joueur 2\nA Un;pas-une-adresse;B Deux\n');
    expect(out[0].captain.email).toBeNull();
  });

  it('un classement illisible est une ABSENCE, jamais un zéro', () => {
    // ⚠️ Le plus petit poids passe devant : un zéro ferait d'un non classé la tête de série n°1.
    const out = rows('Joueur 1;Classement joueur 1;Joueur 2\nA Un;n/c;B Deux\n');
    expect(out[0].captain.rankPoints).toBeNull();
    expect(rows('Joueur 1;Classement joueur 1;Joueur 2\nA Un;0;B Deux\n')[0].captain.rankPoints).toBeNull();
  });

  it('ignore une colonne « Points » : des points ne sont pas des rangs', () => {
    expect(rows('Joueur 1;Points 1;Joueur 2\nA Un;1220;B Deux\n')[0].captain.rankPoints).toBeNull();
    expect(rows('Joueur 1;Rang 1;Joueur 2\nA Un;7982;B Deux\n')[0].captain.rankPoints).toBe(7982);
  });

  it('reconnaît un classeur Excel et dit quoi en faire', () => {
    /**
     * ⚠️ C'est l'erreur la plus probable du club, et elle ne LÈVE RIEN : un `.xlsx` est une
     * archive zip, que `file.text()` rend en charabia. Sans ce contrôle, le J/A lisait
     * « Aucun binôme lisible dans ce fichier » — le message le moins utile au moment précis
     * où il suffit de dire « Enregistrer sous… CSV ».
     */
    const xlsx = 'PK\u0003\u0004\u0014\u0000\u0000\u0000\b\u0000[Content_Types].xml';
    expect(parseRegistrationsCsv(xlsx).errors[0].reason).toBe(NOT_TEXT_REASON);
    // Un vieux .xls natif n'a pas la signature zip, mais il est plein d'octets nuls.
    expect(parseRegistrationsCsv('ÐÏ\u0011à\u0000\u0000\u0000xyz').errors[0].reason)
      .toBe(NOT_TEXT_REASON);
    // ⚠️ Garde non vacante : un vrai CSV accentué ne doit PAS tomber dans ce filet.
    expect(parseRegistrationsCsv('Joueur 1;Joueur 2\nMaël Roux;Timéo Fournier').rows).toHaveLength(1);
  });

  it('dit « fichier vide » plutôt que de rendre une liste vide sans un mot', () => {
    expect(parseRegistrationsCsv('').errors[0].reason).toBe('Fichier vide');
    expect(parseRegistrationsCsv('Joueur 1;Joueur 2\n').errors[0].reason)
      .toBe('Aucun binôme lisible dans ce fichier.');
  });
});

describe('la mécanique CSV est PARTAGÉE avec l’import des adhérents', () => {
  it('ne refabrique pas son propre découpeur', () => {
    /**
     * ⚠️ Deux découpeurs CSV finiraient par ne plus accepter les mêmes fichiers, et c'est le
     * club qui paierait la différence. `splitCsvLine`, `guessSeparator` et `normHeader` sont
     * importés de `membersImport`, jamais recopiés.
     */
    const src = source('lib/tournament/registrationsImport.ts');
    expect(src).toContain("from '../admin/membersImport'");
    expect(src).not.toMatch(/function splitCsvLine/);
    expect(src).not.toMatch(/function guessSeparator/);
  });

  it('n’annonce un poids de paire que si le SERVEUR en écrira un', () => {
    /**
     * ⚠️ Miroir de `pairWeight` : pas de somme dès qu'un classement manque. Traiter l'absent
     * comme un zéro annonçait « 300 pts » à une paire inscrite SANS poids — l'aperçu promettait
     * une tête de série qui n'aurait jamais été placée. Ce test LIT la source backend.
     */
    const player = (rankPoints: number | null) => ({
      firstName: 'A', lastName: 'B', email: null, rankPoints,
    });
    expect(importedPairWeight({ captain: player(300), partner: player(200) })).toBe(500);
    expect(importedPairWeight({ captain: player(300), partner: player(null) })).toBeNull();
    expect(importedPairWeight({ captain: player(null), partner: player(200) })).toBeNull();

    expect(source(...PAIR_WEIGHT_SRC))
      .toContain('if (captainPts !== null && partnerPts !== null) return captainPts + partnerPts;');
  });

  it('plafonne le classement exactement comme le serveur', () => {
    /**
     * ⚠️ Le serveur écarte un classement hors bornes (`MAX_RANK_POINTS`) et le traite comme une
     * absence. Une borne plus étroite ici écarterait en silence une valeur qu'il accepte ; une
     * borne plus large donnerait un aperçu qui ment. Ce test LIT la source backend.
     */
    const declared = source(...PAIR_WEIGHT_SRC).match(/MAX_RANK_POINTS\s*=\s*([\d_]+)/)?.[1];
    expect(declared).toBeDefined();
    expect(Number(declared!.replace(/_/g, ''))).toBe(MAX_RANK_POINTS);

    const head = 'Joueur 1;Classement 1;Joueur 2;Classement 2';
    const at = (pts: number) => parseRegistrationsCsv(
      `${head}\nAda B;${pts};Ines C;10`,
    ).rows[0]?.captain.rankPoints;
    expect(at(MAX_RANK_POINTS)).toBe(MAX_RANK_POINTS);
    expect(at(MAX_RANK_POINTS + 1)).toBeNull();
  });
});
